// tests/write.test.js —— F7 write 写入引擎（五步流水编排层）
// 红绿重构 TDD：先红（本文件）后绿（src/write.js）。
// 依赖全注入制：dedupe 词面用假 tokenize（空格分词，口径可控），
// strengthen 用真 decay（纯函数已测），writeGuarded/ledger/expander 全 mock。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWrite } from '../src/engine/write.js';
import { normalize } from '../src/schema.js';
import { strengthen } from '../src/engine/decay.js';

// ---------- 测试脚手架 ----------

const NOW = Date.parse('2026-12-10T12:00:00.000Z');
const DAY = '2026-12-10';
let clock = NOW;
const now = () => clock;
const rng = () => 0.42;

// 造一条 17 字段完整条目（走真 normalize，再覆盖个别字段）
function mem(text, over = {}) {
  const base = normalize({ text }, { now: now(), sessionName: '测试会话', rng });
  return Object.assign(base, over);
}

// 空格…不对，中文没空格——单字切分（词像度=公共字/较少字侧，口径可控可手算）；
// 与 lexicon.tokenize 同形：输入文本，输出词集（疑点 S 只要求「同一种切词」，测试注入即可）
const fakeTokenize = (t) => new Set(String(t).split('').filter((c) => /\S/.test(c)));

// 组装一台 write：fixture 为「磁盘 L1」，calls 记录 writeGuarded 调用
function rig({ fixture = [], quota = { day: DAY, count: 0 }, expander = null, writeOk = true } = {}) {
  const calls = []; // {layer, content}
  const led = {
    diary: [], pearls: [], lint: { lastRunAt: null, lastReport: null },
    waterlineNotified: {}, missCheckNotified: null,
    persona: { generatedAt: null }, quota: { ...quota }, import: [],
  };
  const lexicon = { tokenize: fakeTokenize };
  const disk = [...fixture]; // 模拟磁盘：writeGuarded 成功后整体替换（getMemories 从这里重读）
  const w = createWrite({
    getMemories: () => disk,
    lexicon,
    decay: { strengthen },
    toL1File: (mems) => JSON.stringify(mems),
    writeGuarded: (layer, content) => {
      calls.push({ layer, content });
      if (!writeOk) return { ok: false, reason: 'frozen' };
      if (layer === 'l1') { disk.length = 0; disk.push(...JSON.parse(content)); }
      return { ok: true };
    },
    readLedger: () => led,
    saveLedger: (obj) => { led.quota = obj.quota; calls.push({ layer: 'ledger', content: JSON.stringify(obj) }); },
    now, rng, sessionName: '测试会话',
    expander: expander ?? (async () => null),
  });
  return { w, fixture, led, calls };
}

// 从 writeGuarded 内容里解析出 memories（rig 的 toL1File 是 JSON.stringify）
const stored = (calls, layer = 'l1') =>
  calls.filter(c => c.layer === layer).map(c => JSON.parse(c.content));

// ---------- 用例 ----------

test('1 快乐路径：新记忆五步走完，落盘+返回成功+配额+1+扩词被调', async () => {
  const exp = [];
  const { w, calls, led } = rig({ expander: async (m) => { exp.push(m); return null; } });
  const r = await w.addMemory({ text: '小主打球' });
  assert.equal(r.ok, true);
  assert.equal(r.kind, 'new');
  assert.match(r.id, /^m/);
  const l1Writes = stored(calls);
  assert.equal(l1Writes.length, 1);
  assert.ok(l1Writes[0].some(m => m.text === '小主打球'));
  assert.equal(led.quota.count, 1);
  assert.deepEqual(led.quota.day, DAY);
  assert.equal(exp.length, 1); // enrich 被调（唯一时机=新条）
});

test('2 整句相等：不新增、走强化、话术带次数，不扩词不占配额', async () => {
  const exp = [];
  const old = mem('小主打球', { reinforceCount: 1, activation: 0.5 });
  const { w, fixture, led, calls } = rig({ fixture: [old], expander: async () => { exp.push(1); return null; } });
  const r = await w.addMemory({ text: ' 小主打球 ' }); // norm 后整句相等
  assert.equal(r.kind, 'reinforced');
  assert.equal(r.ok, true);
  assert.equal(fixture.length, 1); // 不新增（原数组也不被原地改——纯函数）
  const saved = stored(calls)[0].find(m => m.id === old.id);
  assert.equal(saved.reinforceCount, 2); // 强化结果在落盘内容里
  assert.ok(r.message.includes('更牢'));
  assert.ok(r.message.includes('2')); // 第 2 次
  assert.equal(exp.length, 0); // 强化路不扩词
  assert.equal(led.quota.count, 0); // 不占配额
  assert.equal(stored(calls).length, 1); // 落盘走同一门
});

test('3 互相包含：双双 >8 字且互相包含 → 强化', async () => {
  const old = mem('小主今天下午在公司楼下打了两局羽毛球', { reinforceCount: 0 });
  const { w, fixture } = rig({ fixture: [old] });
  const r = await w.addMemory({ text: '小主今天下午在公司楼下打了两局羽毛球很开心' });
  assert.equal(r.kind, 'reinforced');
  assert.equal(fixture.length, 1);
});

test('4 <3 词不比：单词撞车不误判重复（配额照占）', async () => {
  const old = mem('虾皮');
  const { w, fixture, led } = rig({ fixture: [old] });
  const r = await w.addMemory({ text: '虾皮' }); // 整句相等啊——但只有 1 个词
  // 整句相等判定优先于词数闸：同字面仍算强化；真正要防的是「词集<3 就 containment 误判」
  assert.equal(r.kind, 'reinforced');
  assert.equal(fixture.length, 1);
  // containment 路径：<3 词不做包含判定
  const old2 = mem('虾皮很好吃');
  const r2 = await rig({ fixture: [old2] }).w.addMemory({ text: '虾皮' });
  assert.equal(r2.kind, 'new'); // 1 词 vs 2 词：min<3，不比包含，正常新增
});

test('5 互含定案：互含+长比≥0.8 → 强化补充；互含但长比<0.8 → 新增（摘录不算同一件事）', async () => {
  // 5a 互含补充 → 强化（拍板：细节补充越记越牢，像度双闸只管「换了说法」的更新）
  const old = mem('小主喜欢蓝色的鲸鱼玩偶放在床头', { reinforceCount: 0 });
  const { w, fixture, calls } = rig({ fixture: [old] });
  const r = await w.addMemory({ text: '小主喜欢蓝色的鲸鱼玩偶放在床头的左边' });
  assert.equal(r.kind, 'reinforced');
  assert.equal(fixture.length, 1);
  const saved = stored(calls)[0].find(m => m.id === old.id);
  assert.equal(saved.reinforceCount, 1);
  // 5b 互含但长比<0.8 → 保守新增（长句里的短摘录不是同一件事）
  const old2 = mem('小主喜欢蓝色的鲸鱼玩偶放在床头旁边柜子上第二层抽屉里');
  const r2 = await rig({ fixture: [old2] }).w.addMemory({ text: '小主喜欢蓝色的鲸鱼玩偶' });
  assert.equal(r2.kind, 'new');
});

test('6 显式取代：factKey 同键 → 旧条标 replaced+双时间戳', async () => {
  const old = mem('小主身高一米七五', { factKey: '小主.身高' });
  const { w, fixture, calls, led } = rig({ fixture: [old] });
  const r = await w.addMemory({ text: '小主身高一米七六', factKey: '小主.身高' });
  assert.equal(r.kind, 'superseded');
  const oldSaved = stored(calls)[0].find(m => m.id === old.id);
  assert.equal(oldSaved.status, 'replaced');
  assert.equal(oldSaved.replacedBy, r.id);
  assert.equal(fixture.find(m => m.id === old.id).status, 'active'); // 原数组不被原地改
  const newM = stored(calls)[0].find(m => m.id === r.id);
  assert.equal(typeof newM.validFrom, 'string'); // 双时间戳：validFrom + recordedAt 都在
  assert.equal(typeof newM.recordedAt, 'string');
  assert.equal(led.quota.count, 1); // R2-F-11：取代路占配额（与普通新条同走 bookkeeping）
});

test('7 自动取代与显式取代同一天可并存：factKey 优先级先于词像度也不冲突', async () => {
  const old = mem('小主生日十一月四号', { factKey: '小主.生日' });
  const { w, calls } = rig({ fixture: [old] });
  const r = await w.addMemory({ text: '小主生日是十一月四号早上', factKey: '小主.生日' });
  assert.equal(r.kind, 'superseded');
  assert.equal(stored(calls)[0].filter(m => m.status === 'replaced').length, 1);
});

test('8 replaced 隐身：不参与查重扫描，也不当强化基准', async () => {
  const dead = mem('小主打球', { status: 'replaced', replacedBy: 'mxxx' });
  const { w, calls } = rig({ fixture: [dead] });
  const r = await w.addMemory({ text: '小主打球' });
  assert.equal(r.kind, 'new'); // 不走强化（基准只扫 active）
  assert.equal(stored(calls)[0].filter(m => m.status === 'active').length, 1);
});

test('9 store 步走 writeGuarded 同一门：层名 l1，失败向上抛不吞错', async () => {
  const { w, calls } = rig({ writeOk: false });
  await assert.rejects(
    () => w.addMemory({ text: '小主打球' }),
    (e) => e.cause && e.cause.layer === 'write' && e.cause.op === 'store' && e.cause.cause === 'frozen',
  );
  assert.equal(calls[0].layer, 'l1');
  // 台账不该记这笔失败写入
  assert.ok(!calls.some(c => c.layer === 'ledger'));
});

test('10 enrich 唯一时机：新条写完扩词回填 related，强化路不扩词', async () => {
  const { w, calls } = rig({ expander: async () => ['羽毛球', '运动'] });
  const r = await w.addMemory({ text: '小主打球' });
  await w.flushEnrich(); // 等后台回填落地
  const last = stored(calls).at(-1);
  const m = last.find(x => x.id === r.id);
  assert.deepEqual(m.related, ['羽毛球', '运动']);
  // 强化路：expander 不触发（用例 2 已断）；这里断 enrich 失败静默不炸主流程
  const { w: w2 } = rig({ expander: async () => { throw new Error('模型打盹'); } });
  const r2 = await w2.addMemory({ text: '小主游泳' });
  await w2.flushEnrich();
  assert.equal(r2.ok, true); // 扩词失败不影响写入结果
});

test('11 配额：新条 +1；当日满 8 → quotaFull 软提醒照写；强化不占配额', async () => {
  // 11a 记到第 8 条
  const fixture = Array.from({ length: 7 }, (_, i) => mem(`备用样板记忆甲乙丙丁戊己庚辛编号${i}`));
  const { w, led } = rig({ fixture, quota: { day: DAY, count: 7 } });
  const r = await w.addMemory({ text: '崭新的第八条记忆' });
  assert.equal(led.quota.count, 8);
  assert.equal(r.quotaFull, true);
  assert.ok(r.message.includes('份额'));
  assert.equal(r.ok, true); // 软提醒：照写
  // 11b 强化路不占
  const { w: w3, led: led3 } = rig({ fixture: [mem('小主打球')], quota: { day: DAY, count: 8 } });
  const r3 = await w3.addMemory({ text: '小主打球' });
  assert.equal(r3.kind, 'reinforced');
  assert.equal(led3.quota.count, 8);
  assert.equal(r3.quotaFull, undefined);
});

test('12 双口同流水：makeRememberTool 带 §7.4 自评表 description；handler 与 addMemory 走同路', async () => {
  const { w, calls } = rig({});
  const tool = w.makeRememberTool();
  assert.equal(tool.name, 'remember');
  assert.ok(tool.description.includes('emotion')); // 自评三档表在描述里
  assert.ok(tool.description.includes('0.8')); // 高档锚点值
  // R2-F-09：三档断言补全（0.5 档 / null 默认档 / factKey 说明）
  assert.ok(tool.description.includes('0.5'));
  assert.ok(tool.description.includes('null'));
  assert.ok(tool.description.includes('factKey'));
  const r = await tool.handler({ text: '小主打球' });
  assert.equal(r.ok, true);
  assert.equal(stored(calls).length, 1);
  // 裸口也能走（内部调用，无 description 参与）
  const { w: w2 } = rig({});
  const r2 = await w2.addMemory({ text: '小主打球' });
  assert.equal(r2.ok, true);
});

test('13 纯函数不原地改：传入 memories 数组不被修改；错误带 {layer,op,cause}', async () => {
  const old = mem('小主打球', { factKey: '小主.爱好' });
  const snapshot = JSON.stringify(old);
  const { w } = rig({ fixture: [old] });
  await w.addMemory({ text: '小主打球改打游泳了', factKey: '小主.爱好' });
  assert.equal(JSON.stringify(old), snapshot); // 原数组元素未被原地改
  // normalize 错误透传 schema 的 {layer,op,field} 风格
  await assert.rejects(() => rig({}).w.addMemory({ text: '' }));
});
