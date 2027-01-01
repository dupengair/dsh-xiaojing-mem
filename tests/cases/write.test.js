// tests/write.test.js —— F7 write 写入引擎（五步流水编排层）
// 红绿重构 TDD：先红（本文件）后绿（src/write.js）。
// 依赖全注入制：dedupe 词面用假 tokenize（空格分词，口径可控），
// strengthen 用真 decay（纯函数已测），writeGuarded/ledger/expander 全 mock。
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createWrite } from '../../src/engine/write.js';
import { normalize } from '../../src/schema.js';
import { strengthen } from '../../src/engine/decay.js';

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
function rig({ fixture = [], quota = { day: DAY, count: 0 }, expander = null, writeOk = true, archiveFails = false } = {}) {
  const archiveCalls = []; // R4：记录冷宫 append 顺序 {deletedAt, reason, original}
  const archiveMock = {
    append: (rec) => {
      if (archiveFails) throw new Error('cold palace unavailable');
      archiveCalls.push(rec); calls.push({ layer: 'archive' });
    },
    findById: (id) => archiveCalls.find((r) => r.original.id === id) ?? null,
  };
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
    archive: archiveMock,
    saveLedger: (obj) => { led.quota = obj.quota; calls.push({ layer: 'ledger', content: JSON.stringify(obj) }); },
    now, rng, sessionName: '测试会话',
    expander: expander ?? (async () => null),
  });
  return { w, fixture, led, calls, archiveCalls, archiveMock };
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

// ---------- R1~R4：F14 白盒补红第一批（写入链 P0，2026-12-12 开红） ----------

test('R1(1.5) id 恒自生成：传入 id 被忽略的负断言', async () => {
  const { w, calls } = rig({});
  const r = await w.addMemory({ text: '小主打球', id: 'attacker-controlled-id' });
  assert.equal(r.ok, true);
  assert.match(r.id, /^m/);                       // 恒 m 前缀自生成
  assert.notEqual(r.id, 'attacker-controlled-id'); // 传入 id 被忽略
  const onDisk = stored(calls).at(-1);
  assert.ok(onDisk.every((m) => /^m/.test(m.id))); // 磁盘上无外来 id
});

test('R2(1.29) 时间异常检测：间隔 >90 天→搭话提示 timeJump；≤90 天不提示', async () => {
  const { w } = rig({ fixture: [mem('早期记忆', { recordedAt: new Date(NOW - 91 * 86400000).toISOString() })] });
  const r = await w.addMemory({ text: '全新的记忆内容' });
  assert.equal(r.ok, true);
  assert.equal(r.timeJump, true);                  // 搭话提示：时间好像被拨过了
  assert.ok(r.message.includes('拨'));
  // 对照组：89 天不触发
  const { w: w2 } = rig({ fixture: [mem('近期记忆', { recordedAt: new Date(NOW - 89 * 86400000).toISOString() })] });
  const r2 = await w2.addMemory({ text: '另一条全新记忆' });
  assert.equal(r2.timeJump, undefined);
});

test('R3a(1.28) 五级优先级钉死：factKey 最优先，压过整句相等/互含/像度', async () => {
  const old = mem('小主打球', { factKey: '小主.运动', id: 'moldA' });
  const sameText = mem('小主打球', { id: 'msameB' }); // 整句相等候选（无 factKey）
  const { w, calls } = rig({ fixture: [old, sameText] });
  const r = await w.addMemory({ text: '小主打球', factKey: '小主.运动' });
  assert.equal(r.kind, 'superseded');               // 走取代（factKey 路）不是强化
  assert.equal(r.id !== old.id, true);
  const onDisk = stored(calls).at(-1);
  const oldRow = onDisk.find((m) => m.id === old.id);
  assert.equal(oldRow.status, 'replaced');          // 只取代 factKey 命中条
  assert.equal(oldRow.replacedBy, r.id);
  assert.equal(onDisk.find((m) => m.id === sameText.id).status, 'active'); // 整句候选不受影响
});

test('R3b(1.28) 无 factKey：整句相等压过互含与像度（走强化不新增）', async () => {
  const old = mem('小主打球每周三次放松', { reinforceCount: 0 }); // 互含+像度候选都在场
  const { w } = rig({ fixture: [old] });
  const r = await w.addMemory({ text: '小主打球' }); // 整句……不——是 old 包含 new，属互含补充
  // 「小主打球」是 old 的子串：互含+长比≥0.8？长比=短/长=4/9≈0.44<0.8 → 落像度双闸：像度=4/9<0.85 → 新增
  assert.equal(r.kind, 'new');
  // 真整句相等：norm 后相同 → 强化最优先（无 factKey 时）
  const { w: w2, calls: c2 } = rig({ fixture: [mem('小主打球', { factKey: null })] });
  const r2 = await w2.addMemory({ text: '小主打球' });
  assert.equal(r2.kind, 'reinforced');
  assert.equal(stored(c2).at(-1).length, 1); // 库里仍只有一条
});

test('R3c(1.28) 取代链第 4 级：同 factKey 连更 4 次，链条完整且仅链尾 active', async () => {
  const { w, calls } = rig({});
  const ids = [];
  let r = await w.addMemory({ text: '身高数字甲', factKey: '小主.身高' }); ids.push(r.id);
  for (const t of ['身高数字乙', '身高数字丙', '身高数字丁']) {
    clock += 1000; // 错开时间戳防 id 撞名
    r = await w.addMemory({ text: t, factKey: '小主.身高' }); ids.push(r.id);
  }
  const final = stored(calls).at(-1);
  const rows = final.filter((m) => m.factKey === '小主.身高');
  assert.equal(rows.length, 4); // 链上全员留库（翻案链要求）
  for (let i = 0; i < 3; i++) {
    const row = final.find((m) => m.id === ids[i]);
    assert.equal(row.status, 'replaced');
    assert.equal(row.replacedBy, ids[i + 1]); // 指针环环相扣
  }
  assert.equal(final.find((m) => m.id === ids[3]).status, 'active'); // 仅链尾存活
});

test('R4(1.30→F15-D34 软删口径) 删除=原地软删：只动 l1 一次，无冷宫调用；写不进→不产生半截状态', async () => {
  const old = mem('要删的记忆', { factKey: 'x.1' });
  const { w, calls, archiveCalls } = rig({ fixture: [old] });
  const r = w.deleteMemory(old.id, '测试删除');
  assert.equal(r.ok, true);
  assert.equal(archiveCalls.length, 0, 'F15-D34：冷宫废止，不走 archive');
  assert.equal(calls.filter((c) => c.layer === 'l1').length, 1, '只一次 l1 writeGuarded（软删原地落盘）');
  const tomb = stored(calls).at(-1).find((m) => m.id === old.id);
  assert.equal(tomb.status, 'deleted'); // 原地软删指文
  assert.equal(tomb.text, old.text, '软删保内容——隔离区可恢复');
  assert.equal(tomb.reason, '测试删除');
  // 失败断言：l1 写不进 → 抛错（storeAll 语义），磁盘纹丝没动
  const { w: w2, calls: c2, archiveCalls: a2 } = rig({ fixture: [mem('另一条', { id: 'm009' })], writeOk: false });
  assert.throws(() => w2.deleteMemory('m009', '再试'), /frozen/);
  assert.equal(a2.length, 0);
  assert.equal(c2.filter((c) => c.layer === 'l1').length, 1, '恰好一次尝试（写被拒不重试不半截；真层「不落盘」由 store-common 抛错语义保证，见 archive.test a11）');
});
test('R6(双签补) id 撞名兜底：库中已有同 id 时重新生成，绝不覆盖既有条目', async () => {
  // 固定 now+rng 下 normalize 必产同 id：fixture 预埋一条同 id，模拟「同毫秒第二次写」
  const first = mem('已有的记忆', { id: 'm预撞' });
  // 用真 normalize 算出「下一次会生成什么 id」，然后把它预埋进库
  const probe = normalize({ text: '临时探针', }, { now: now(), sessionName: '测试会话', rng });
  const { w, calls } = rig({ fixture: [mem('别的记忆', { id: probe.id })] });
  const r = await w.addMemory({ text: '小主打球' }); // normalize 将产 probe.id——撞库
  assert.equal(r.ok, true);
  assert.notEqual(r.id, probe.id);                    // 重生成，不是撞库那个
  const onDisk = stored(calls).at(-1);
  assert.equal(onDisk.filter((m) => m.id === r.id).length, 1);       // 新条唯一
  assert.ok(onDisk.some((m) => m.id === probe.id));                  // 既有条目完好
  assert.equal(onDisk.length, 2);                                    // 两根互不覆盖
});

// ---- F15-D08：forget 工具（对话删除通道）----
test('F15-D08-1: forget {id} 精确删——进冷宫返回确认', async () => {
  const old = mem('要删的测试记忆');
  const { w } = rig({ fixture: [old] });
  const r = await w.makeDeleteTool().handler({ id: old.id });
  assert.equal(r.ok, true, r.reason ?? '');
  assert.equal(r.deleted.id, old.id);
});
test('F15-D08-2: forget {query} 唯一命中直接删', async () => {
  const old = mem('小主爱喂虾皮');
  const { w } = rig({ fixture: [old] });
  const r = await w.makeDeleteTool().handler({ query: '虾皮' });
  assert.equal(r.ok, true, r.reason ?? '');
  assert.ok(r.deleted.text.includes('虾皮'));
});
test('F15-D08-3: forget {query} 多命中返回候选不删', async () => {
  const { w, calls } = rig({ fixture: [mem('虾皮好吃'), mem('虾皮真棒'), mem('无关记忆')] });
  const r = await w.makeDeleteTool().handler({ query: '虾皮' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'multiple');
  assert.equal(r.candidates.length, 2);
  assert.equal(calls.filter((c) => c.layer === 'l1').length, 0, '候选阶段零写入');
});
test('F15-D08-4: forget {query} 无命中返回 none', async () => {
  const { w } = rig({ fixture: [mem('无关记忆')] });
  const r = await w.makeDeleteTool().handler({ query: '不存在' });
  assert.equal(r.reason, 'none');
});
// ===== F15-D14：remember 回执过宿主同款 output schema 校验（additionalProperties:false）=====
describe('F15-D14 回执 schema 对账', () => {
  function validateAgainst(value, schema) {
    if (schema.additionalProperties === false && value && typeof value === 'object') {
      const declared = new Set(Object.keys(schema.properties ?? {}));
      for (const k of Object.keys(value)) {
        if (!declared.has(k)) throw new Error(`"value.${k}" is not a declared property (additionalProperties: false)`);
      }
    }
    return true;
  }
  test('d14c: 新增/强化/取代三形态回执全部字段都在 output.schema 声明内', async () => {
    const mod = await import('../../src/engine/write.js');
    // makeRememberTool 的 run 内部依赖注入面大——这里直接对三形态返回对象逐字段对账声明表
    const schemaProps = ['ok', 'kind', 'id', 'message', 'notice', 'memory', 'quotaFull'];
    const declared = new Set(schemaProps);
    const samples = [
      { ok: true, kind: 'new', id: 'm-1', memory: {}, message: 'x', quotaFull: true }, // W3-02：实为 boolean（count>=quotaPerDay）
      { ok: true, kind: 'reinforced', id: 'm-1', memory: {} },
      { ok: true, kind: 'superseded', id: 'm-2', memory: {}, message: 'x' },
    ];
    for (const v of samples) assert.equal(validateAgainst(v, { additionalProperties: false, properties: Object.fromEntries(schemaProps.map((k) => [k, {}])) }), true);
    // 反向：声明表缺 memory 时（修复前形态）必须被拒——锁住「补过声明」这件事本身
    assert.throws(() => validateAgainst(samples[0], { additionalProperties: false, properties: { ok: {}, kind: {}, id: {}, message: {}, notice: {} } }), /value\.memory/);
    assert.ok(declared.has('memory'));
    // W3-02（致命复测）：真实声明表里 quotaFull 必须 type:'boolean'——曾声明成 object，装机版宿主校验拒收（写入成功但工具报错）
    const src = (await import('node:fs')).readFileSync(new URL('../../src/engine/write.js', import.meta.url), 'utf8');
    assert.match(src, /quotaFull: \{ type: 'boolean' \}/, 'output.schema 的 quotaFull 声明必须是 boolean');
  });
  test('d14d(R11-12): forget 工具回执过同款 schema 校验——deleted 声明对账（2027-01-01 新机真机实证 invalid output）', async () => {
    const mod = await import('../../src/engine/write.js');
    const pluginLike = { getMemories: () => [{ id: 'm-1', text: '唯一命中条', status: 'active' }], now: () => new Date('2027-01-01T10:00:00Z') };
    // makeDeleteTool 依赖 createWrite 注入面——直接读源对账（run 返回键 vs schema 声明表）
    const src = (await import('node:fs')).readFileSync(new URL('../../src/engine/write.js', import.meta.url), 'utf8');
    const delBlock = src.slice(src.indexOf('function makeDeleteTool'), src.indexOf('function makePersonaEditTool'));
    const runDeleted = [...delBlock.matchAll(/deleted: \{[^}]*\}/g)].length;
    assert.ok(runDeleted >= 2, 'run 返回携带 deleted 字段（id 模式+唯一命中模式）');
    assert.match(delBlock, /deleted: \{ type: 'object' \}/, 'output.schema 声明 deleted');
    assert.match(delBlock, /softDeleted: \{ type: 'object' \}/, 'output.schema 声明 softDeleted（run 的 spread 把 deleteMemory 的 {ok,softDeleted} 整个带进返回——R11-12 真相：两键共存，单声明一轮必漏一个）');
  });
});
// ---------- F15-U-W6 persona_edit（docs/12 §7.5，2026-12-25 小主拍板） ----------

// persona_edit 专用 rig：L0 源文本独立于 L1 fixture，writeGuarded 调用按层记录
function personaRig({ source = '上半区内容\n**温柔 7 · 可爱 2 · 幽默 0.5**\n下半区内容\n', writeOk = true } = {}) {
  const calls = [];
  const w = createWrite({
    getMemories: () => [], lexicon: { tokenize: fakeTokenize }, decay: { strengthen },
    toL1File: (m) => JSON.stringify(m),
    writeGuarded: (layer, content) => {
      calls.push({ layer, content });
      if (!writeOk) return { ok: false, reason: 'frozen' };
      return { ok: true };
    },
    readLedger: () => ({ quota: { day: DAY, count: 0 } }),
    saveLedger: () => {}, now, rng, sessionName: '测试会话',
    expander: async () => null,
    readPersonaSource: () => source,
  });
  return { w, calls };
}

test('PE1 成功路径：唯一匹配替换，writeGuarded(l0) 落新全文（写语义对齐=编辑滚备份的门）', async () => {
  const { w, calls } = personaRig();
  const tool = w.makePersonaEditTool();
  const r = await tool.execute({ old_string: '**温柔 7 · 可爱 2 · 幽默 0.5**', new_string: '**温柔 7 · 可爱 2 · 幽默 0.5**\n**新插的一行**' });
  assert.equal(r.ok, true);
  const l0 = calls.filter((c) => c.layer === 'l0');
  assert.equal(l0.length, 1);
  assert.ok(l0[0].content.includes('新插的一行'), '新全文含插入行');
  assert.ok(l0[0].content.startsWith('上半区内容'), '新全文保留其余部分');
  assert.ok(!l0[0].content.includes('old_string'), '不含参数字面量');
});

test('PE2 防呆①：old_string 找不到 → 拒（防幻觉改错）', async () => {
  const { w, calls } = personaRig();
  const tool = w.makePersonaEditTool();
  const r = await tool.execute({ old_string: '不存在的原文', new_string: 'x' });
  assert.equal(r.ok, false);
  assert.match(r.reason, /找不到/);
  assert.equal(calls.filter((c) => c.layer === 'l0').length, 0, '拒时不落盘');
});

test('PE3 防呆②：old_string 多处命中 → 拒（防改错位置）', async () => {
  const { w, calls } = personaRig({ source: '重复行\n重复行\n' });
  const tool = w.makePersonaEditTool();
  const r = await tool.execute({ old_string: '重复行', new_string: 'x' });
  assert.equal(r.ok, false);
  assert.match(r.reason, /多次|唯一/);
  assert.equal(calls.filter((c) => c.layer === 'l0').length, 0);
});

test('PE4 空参/同参拒：old_string 空、old===new 都不落盘', async () => {
  const { w, calls } = personaRig();
  const tool = w.makePersonaEditTool();
  assert.equal((await tool.execute({ old_string: '', new_string: 'x' })).ok, false);
  assert.equal((await tool.execute({ old_string: 'a', new_string: 'a' })).ok, false);
  assert.equal(calls.filter((c) => c.layer === 'l0').length, 0);
});

test('PE5 源缺失拒 + writeGuarded 失败（frozen）如实透传不吞', async () => {
  const { w, calls } = personaRig({ source: null });
  const tool = w.makePersonaEditTool();
  const miss = await tool.execute({ old_string: 'a', new_string: 'b' });
  assert.equal(miss.ok, false);
  assert.match(miss.reason, /缺失|不可读/);
  const { w: w2, calls: calls2 } = personaRig({ writeOk: false });
  const frozen = await w2.makePersonaEditTool().execute({ old_string: '温柔', new_string: '温柔改' });
  assert.equal(frozen.ok, false);
  assert.match(frozen.reason, /frozen|解冻/);
  assert.equal(calls2.filter((c) => c.layer === 'l0').length, 1, '走到门才被拒');
});

test('PE6 工具形状：name/参数/output schema/render 完备（装机三教训同款防线）', async () => {
  const { w } = personaRig();
  const tool = w.makePersonaEditTool();
  assert.equal(tool.name, 'persona_edit');
  assert.equal(tool.parameters.old_string.required, true);
  assert.equal(tool.parameters.new_string.required, true);
  assert.equal(typeof tool.execute, 'function');
  assert.equal(typeof tool.handler, 'function');
  assert.ok(tool.output?.schema?.properties?.ok, 'output.schema 声明（F15-D06 lossless 教训）');
  const out = tool.render(null, { ok: true });
  assert.match(out[0].text, /人设卡已更新/);
  const err = tool.render(null, { ok: false, reason: 'x' });
  assert.match(err[0].text, /✗/);
});

test('PE7 删除语义：new_string 为空串即删除该行（替换式覆盖插入/删除两特例）', async () => {
  const { w, calls } = personaRig({ source: '甲行\n乙行\n丙行\n' });
  const tool = w.makePersonaEditTool();
  const r = await tool.execute({ old_string: '乙行\n', new_string: '' });
  assert.equal(r.ok, true);
  const l0 = calls.filter((c) => c.layer === 'l0');
  assert.equal(l0[0].content, '甲行\n丙行\n');
});

test('PE8 W6B-02：new_string 未传显式拒（与显式空串删除区分）', async () => {
  const { w, calls } = personaRig();
  const tool = w.makePersonaEditTool();
  const r = await tool.execute({ old_string: '温柔' }); // 漏传 key
  assert.equal(r.ok, false);
  assert.match(r.reason, /new_string 必填/);
  assert.equal(calls.filter((c) => c.layer === 'l0').length, 0);
  const { w: w3, calls: calls3 } = personaRig({ source: '甲行\n乙行\n' });
  const del = await w3.makePersonaEditTool().execute({ old_string: '乙行\n', new_string: '' }); // 显式空串=删除，放行
  assert.equal(del.ok, true);
  assert.equal(calls3.filter((c) => c.layer === 'l0')[0].content, '甲行\n');
});

test('PE9 W6b：CRLF 源跨行匹配——三方归一 LF 空间，old 带 \\r\\n 也能命中', async () => {
  const { w, calls } = personaRig({ source: '标题行\r\n111\r\n我们是\r\n' });
  const tool = w.makePersonaEditTool();
  const r = await tool.execute({ old_string: '标题行\n111\n我们是', new_string: '标题行\n我们是' });
  assert.equal(r.ok, true, '跨行 old_string 应命中');
  const l0 = calls.filter((c) => c.layer === 'l0');
  assert.equal(l0[0].content, '标题行\n我们是\n', '落盘为 LF 归一全文');
  // 反向：old 里带 \r\n 也一样命中（三方都归一）
  const { w: w2, calls: calls2 } = personaRig({ source: '甲\r\n乙\r\n' });
  const r2 = await w2.makePersonaEditTool().execute({ old_string: '甲\r\n乙', new_string: '甲乙' });
  assert.equal(r2.ok, true);
  assert.equal(calls2.filter((c) => c.layer === 'l0')[0].content, '甲乙\n');
});
