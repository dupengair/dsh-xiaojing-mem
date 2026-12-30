// F11 壳组装 —— 装配冒烟（TDD 1.16 定案④：真 tmp 小端到端 + spy 断言接线，完整冒烟留 F14）
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, rmSync, readFileSync, writeFileSync, mkdirSync as fsMkdirSync } from 'node:fs';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlugin } from '../../src/index.js';
import { QUOTA_DEFAULT, WATERLINE_DEFAULT } from '../../src/store/store-config.js';
import * as L3 from '../../src/store/store-l3.js';

const rig = (over = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'xj-plugin-'));
  const expanderHits = [];
  const plugin = createPlugin({
    DATA_DIR: root,
    nowClock: () => new Date('2026-12-12T23:30:00'),
    tagSession: '日常对话',
    expander: async (m) => { expanderHits.push(m.id ?? m.text); return [`扩_${(m.text ?? '').slice(0, 2)}`]; },
    lexiconTexts: { freq: '虾皮 10\n水缸 20\n', dict: '虾皮\n水缸\n日记\n打球\n暖灯\n' },
    ...over,
  });
  return { root, plugin, expanderHits };
};

// ---- F14-A D-10 config.json 接线（2026-12-30 配置瘦身随批修订：quota 收回代码内默认，不再可配置）----
test('d10a: quota 为代码内默认（QUOTA_DEFAULT=8，不可经 config.json 配置——2026-12-30 小主配置立规）；软配额逻辑保持：写满照写+搭话提醒', async () => {
  const root = mkdtempSync(join(tmpdir(), 'xj-plugin-'));
  writeFileSync(join(root, 'config.json'), JSON.stringify({ quota: 3 })); // 残留旧键：应被静默忽略
  const plugin = createPlugin({
    DATA_DIR: root,
    nowClock: () => new Date('2026-12-12T23:30:00'),
    tagSession: '日常对话',
    expander: async () => [],
    lexiconTexts: { freq: '虾皮 10\n', dict: '虾皮\n' },
  });
  assert.equal(plugin.config.quota, undefined, 'quota 不再出现在 config 对象');
  const tool = plugin.tools.find((x) => x.name === 'remember');
  for (let i = 0; i < QUOTA_DEFAULT - 1; i++) {
    const r = await tool.handler({ text: '记忆 ' + i });
    assert.equal(r.ok, true);
    assert.ok(!r.message.includes('已满'), '未满额不搭话');
  }
  const rN = await tool.handler({ text: '第 N 条' });
  assert.equal(rN.ok, true); // V1 软配额（docs/10 §3.2）：满额照写不硬拦
  assert.ok(rN.message.includes(`已满 ${QUOTA_DEFAULT} 条`), '搭话文案带 QUOTA_DEFAULT 值');
  rmSync(root, { recursive: true, force: true });
});

test('d10b: 坏 config.json → fail-safe 回默认装配+configBootError 显式上报（2026-12-30 真机事故：旧 fail-fast 会锁死全插件）', () => {
  const root = mkdtempSync(join(tmpdir(), 'xj-plugin-'));
  writeFileSync(join(root, 'config.json'), '{ not json');
  const plugin = createPlugin({
    DATA_DIR: root, nowClock: () => new Date('2026-12-12T23:30:00'), tagSession: '日常对话',
    expander: async () => [], lexiconTexts: { freq: '', dict: '' },
  }); // 不抛：回默认继续挂载
  assert.deepEqual(Object.keys(plugin.config).sort(), ['recallDebug', 'sessionCaps'], 'config 对象只含两个过审配置键');
  assert.ok(plugin.configBootError !== '', 'configBootError 显式携带解析错误');
  plugin.dispose();
  rmSync(root, { recursive: true, force: true });
});

test('d10c: 无 config.json → 正常装配，config 只含过审键；quota/waterline 走代码内默认', () => {
  const { root, plugin } = rig();
  assert.deepEqual(Object.keys(plugin.config).sort(), ['recallDebug', 'sessionCaps']);
  assert.equal(QUOTA_DEFAULT, 8);
  assert.equal(WATERLINE_DEFAULT.soft1, 200);
  rmSync(root, { recursive: true, force: true });
});

// ---- 配置准入三规之三（2026-12-30 小主立）：缺失回填——读配置发现缺失即写默认值入文件 ----
test('d10d: 缺失回填——缺键/空文件装配后文件回填默认全键；坏 JSON 不回写（黄条报警等手修）', () => {
  // ① 文件存在但缺 recallDebug 键（小主真机场景：手删 sessionCaps 残留版）→ 回填
  const root1 = mkdtempSync(join(tmpdir(), 'xj-plugin-'));
  writeFileSync(join(root1, 'config.json'), '{"recallDebug": true}');
  const p1 = createPlugin({ DATA_DIR: root1, nowClock: () => new Date('2026-12-30T23:00:00'), tagSession: 't', expander: async () => [], lexiconTexts: { freq: '', dict: '' } });
  const back1 = JSON.parse(readFileSync(join(root1, 'config.json'), 'utf8'));
  assert.equal(back1.recallDebug, true, '已有值保留');
  assert.deepEqual(Object.keys(back1).sort(), ['recallDebug', 'sessionCaps'], '缺失的 sessionCaps 回填默认');
  assert.deepEqual(back1.sessionCaps, { global: true, workspaces: {} });
  p1.dispose();
  rmSync(root1, { recursive: true, force: true });
  // ② 空文件 → 回填全默认
  const root2 = mkdtempSync(join(tmpdir(), 'xj-plugin-'));
  writeFileSync(join(root2, 'config.json'), '');
  const p2 = createPlugin({ DATA_DIR: root2, nowClock: () => new Date('2026-12-30T23:00:00'), tagSession: 't', expander: async () => [], lexiconTexts: { freq: '', dict: '' } });
  const back2 = JSON.parse(readFileSync(join(root2, 'config.json'), 'utf8'));
  assert.deepEqual(Object.keys(back2).sort(), ['recallDebug', 'sessionCaps'], '空文件回填默认全键');
  p2.dispose();
  rmSync(root2, { recursive: true, force: true });
  // ③ 坏 JSON → 不回写（不动用户手编文件），黄条报警
  const root3 = mkdtempSync(join(tmpdir(), 'xj-plugin-'));
  writeFileSync(join(root3, 'config.json'), '{ not json');
  const p3 = createPlugin({ DATA_DIR: root3, nowClock: () => new Date('2026-12-30T23:00:00'), tagSession: 't', expander: async () => [], lexiconTexts: { freq: '', dict: '' } });
  assert.equal(readFileSync(join(root3, 'config.json'), 'utf8'), '{ not json', '坏 JSON 文件保持原样不被覆盖');
  assert.ok(p3.configBootError !== '', '黄条报警');
  p3.dispose();
  rmSync(root3, { recursive: true, force: true });
});

// ---- P1 批 L-13 dispose 空实现（PF14 处置表 #6，2026-12-12）----
test('d1: dispose() 可调用且不炸（V1 空占位，V2 资源清理挂点）', () => {
  const { root, plugin } = rig();
  assert.doesNotThrow(() => plugin.dispose());
  rmSync(root, { recursive: true, force: true });
});

test('plug 1: 装配不炸，工具面四件套（remember+write_diary+pearl+forget，F15-D08/D09），引擎句柄齐全', () => {
  const { root, plugin } = rig();
  const names = plugin.tools.map((t) => t.name).sort();
  assert.deepEqual(names.sort(), ['forget', 'pearl', 'persona_edit', 'remember', 'write_diary'].sort());
  for (const k of ['write', 'recall', 'distill', 'importer', 'exporter', 'onNewDayCheck', 'runLint']) assert.ok(plugin[k], k);
  rmSync(root, { recursive: true, force: true });
});

test('plug 2: 词表来自注入文本（freqMap 生效）；lexicon 切词含词典词', () => {
  const { root, plugin } = rig();
  assert.equal(plugin.lexicon.commonRarity('虾皮'), 10 / 99); // 口径：0 最常用 99 最具体
  assert.ok([...plugin.lexicon.tokenize('今天喂了虾皮')].includes('虾皮'));
  rmSync(root, { recursive: true, force: true });
});

test('plug 3: 端到端 前半 —— remember 两条 → 检索命中 → 目录真落盘', async () => {
  const { root, plugin } = rig();
  const r1 = await plugin.tools[0].handler({ text: '小主喜欢在周三晚上打球，打完吃虾皮', importance: 0.6, emotion: 0.4 });
  assert.equal(r1.ok, true);
  await plugin.tools[0].handler({ text: '水缸的暖灯要一直留着', importance: 0.5 });
  assert.ok(existsSync(`${root}/l1_memory/l1.json`));
  const mems = plugin.getMemories();
  assert.equal(mems.length, 2);
  assert.ok(mems.every((m) => m.tag === '日常对话'));
  const out = plugin.recall.assembleContext('打球 吃虾皮');
  assert.ok(JSON.stringify(out).includes('打球')); // 检索管线真命中
  rmSync(root, { recursive: true, force: true });
});

test('plug 4: 端到端 后半 —— 晚安→日记→珍珠→lint→导出→清空→导入还原', async () => {
  const { root, plugin } = rig();
  await plugin.tools[0].handler({ text: '小主周三打球后吃虾皮', importance: 0.6 });
  // 晚安信号（词命中且本轮最后一句）
  assert.equal(plugin.distill.onGoodnightSignal('晚安', true), true); // isLast 必传（词命中且本轮最后一句）
  // 日记落盘（write_diary 工具）
  const dr = await plugin.tools[1].handler({ content: '# 日记\n今天是好一天' });
  assert.equal(dr.ok, true);
  assert.equal(dr.file, '2026-12-12T23_30_00-日记.md'); // 文件名在台账/返回值；l2 落盘=层主文件（store-common 布局）
  assert.ok(existsSync(`${root}/l2_diary/main.md`));
  // 珍珠（时序硬约束：日记已写才许捡）
  const pr = await plugin.distill.pearl({ contents: ['周三打球吃虾皮'] });
  assert.equal(pr.ok, true);
  // lint 巡检
  const lr = plugin.runLint({ trigger: 'manual' });
  assert.equal(lr.ok, true);
  assert.ok(existsSync(`${root}/reports/${lr.report.replace('reports/', '')}`));
  // 导出 → 清空 → 导入还原
  fs.mkdirSync(`${root}/l0_persona`, { recursive: true });
  fs.writeFileSync(`${root}/l0_persona/persona.source.md`, '<!-- 上半区 -->\nplug4 上半区旧版\n<!-- 下半区 -->\nplug4 下半区旧版'); // BK-D05：l0 有内容才进包（必须合法双半区——非法格式 countOf=-1 会被空层守卫跳过）
  fs.writeFileSync(`${root}/l0_persona/persona.source.sig`, 'plug4-fake-sig'); // sig 侧车同在（真实流程 writeGuarded 会写）
  const outDir = `${root}-export`;
  fsMkdirSync(outDir, { recursive: true }); // F15-U-W2③：导出目录须先存在
  const er = plugin.exporter.exportZip(outDir);
  assert.equal(er.ok, true);
  for (const f of ['l1.json.gz', 'manifest.json', 'persona.source.md.gz', 'persona.source.sig.gz']) assert.ok(existsSync(`${outDir}/${f}`), f); // F15-D15 包内名固定（ENTRY 表）；F15-D35（讨论B）：l0 主文件=persona.source.md.gz；F15-U-D06：sig 跟主文件基名=persona.source.sig.gz
  assert.equal(existsSync(`${outDir}/ledger.json.gz`), false, 'F15-D34：台账不进包（可重建缓存）');
  rmSync(root, { recursive: true, force: true });
  assert.equal(plugin.getMemories().length, 0);
  const ir = await plugin.exporter.importZip(outDir, { layers: ['l1', 'l0'], mode: 'replace' }); // importZip 异步；含 l0（BK-D05：l0 replace 通道回归）
  assert.equal(ir.ok, true);
  // F15-D27（复审②）：l0 覆盖必须写真身 persona.source.md（此前幻影 main.json 缺口）——内容断言钉死实效
  assert.equal(
    fs.readFileSync(`${root}/l0_persona/persona.source.md`, 'utf8'),
    '<!-- 上半区 -->\nplug4 上半区旧版\n<!-- 下半区 -->\nplug4 下半区旧版',
    'l0 replace 后 persona.source.md 恢复为导出时内容',
  );
  const mems = plugin.getMemories();
  assert.equal(mems.length, 2); // 原记忆 1 + 珍珠 1（珍珠走同一门也是记忆）
  assert.ok(mems.some((m) => m.text.includes('打球')));
  rmSync(outDir, { recursive: true, force: true });
});

test('plug 5: missCheck 接线 —— 昨天（12-11）无日记 → 漏写提醒一次', () => {
  const { root, plugin } = rig();
  const r = plugin.onNewDayCheck();
  // nowClock=2026-12-12T23:30，昨天=12-11 无 diary
  assert.equal(r.漏写, true);
  assert.equal(plugin.readLedger().missCheckNotified, '2026-12-11');
  rmSync(root, { recursive: true, force: true });
});

test('plug 6: 后台扩词接线 —— 写入后 enrich 用注入 expander 回填 related', async () => {
  const { root, plugin, expanderHits } = rig();
  await plugin.tools[0].handler({ text: '小主爱喂虾皮', importance: 0.5 });
  await plugin.write.flushEnrich();
  const m = plugin.getMemories()[0];
  assert.equal(expanderHits.length, 1);
  assert.deepEqual(m.related, ['扩_小主']);
  rmSync(root, { recursive: true, force: true });
});

// ---- F11 收案：missCheck 触发接线（/state 状态组装；web.js F12 挂路由）----
test("plug 7: sessionState 接线 —— 漏写时 reminders 带补写提醒（壳只递纸条）", () => {
  const { root, plugin } = rig();
  const s1 = plugin.sessionState();
  assert.ok(s1.reminders.some((r) => r.includes("日记")), "昨天无日记 → 漏写提醒");
  const s2 = plugin.sessionState();
  assert.ok(!s2.reminders.some((r) => r.includes("日记")), "同一次漏写不催第二次（一次性标记）");
  rmSync(root, { recursive: true, force: true });
});
test("plug 8: sessionState —— 昨晚已写日记 → 无提醒（missCheck 只看昨天）", () => {
  const { root, plugin } = rig();
  plugin.saveLedger({ ...plugin.readLedger(), diary: [{ at: "2026-12-11T22:00:00", file: "a.md" }] }); // 昨天 12-11 有 diary
  const s = plugin.sessionState();
  assert.ok(!s.reminders.some((r) => r.includes("日记")));
  rmSync(root, { recursive: true, force: true });
});


// ---- P1 批 S-04 说话尺回放补建（PF14 处置表 #5，2026-12-12 开红→绿）----
test('sp1: L3 有旁听历史 → 装配回放后 speechReady=true（≥20 句样本）', () => {
  const root = mkdtempSync(join(tmpdir(), 'xj-speech-'));
  fs.mkdirSync(join(root, 'l3_session'), { recursive: true });
  const paras = Array.from({ length: 25 }, (_, i) => ({ at: `2026-12-11T0${i % 10}:00:00.000Z`, session: 's1', role: i % 2 ? 'user' : 'assistant', text: `第${i}句旁听文本内容各异好呢` }));
  fs.writeFileSync(join(root, 'l3_session', 'l3.json'), L3.toFile(paras, { createdAt: '2026-12-11T00:00:00.000Z' }));
  const plugin = createPlugin({
    DATA_DIR: root, nowClock: () => new Date('2026-12-12T23:30:00'), tagSession: '日常对话',
    expander: async () => null,
    lexiconTexts: { freq: '虾皮 10\n', dict: '虾皮\n' },
  });
  assert.equal(plugin.lexicon.speechReady(), true);
  rmSync(root, { recursive: true, force: true });
});
test('sp2: 无 L3 历史 → 冷启动不炸且 speechReady=false（样本 0，gate 放行）', () => {
  const root = mkdtempSync(join(tmpdir(), 'xj-speech0-'));
  const plugin = createPlugin({
    DATA_DIR: root, nowClock: () => new Date('2026-12-12T23:30:00'), tagSession: '日常对话',
    expander: async () => null,
    lexiconTexts: { freq: '虾皮 10\n', dict: '虾皮\n' },
  });
  assert.equal(plugin.lexicon.speechReady(), false);
  rmSync(root, { recursive: true, force: true });
});
test('sp3: L3 损坏 → 装配不炸，说话尺留空样本', () => {
  const root = mkdtempSync(join(tmpdir(), 'xj-speechbad-'));
  fs.mkdirSync(join(root, 'l3_session'), { recursive: true });
  fs.writeFileSync(join(root, 'l3_session', 'l3.json'), '{{{坏文本');
  const plugin = createPlugin({
    DATA_DIR: root, nowClock: () => new Date('2026-12-12T23:30:00'), tagSession: '日常对话',
    expander: async () => null,
    lexiconTexts: { freq: '虾皮 10\n', dict: '虾皮\n' },
  });
  assert.equal(plugin.lexicon.speechReady(), false);
  rmSync(root, { recursive: true, force: true });
});
// ---- P1 批 架-1 engines.dsh 版本闸门（PF14 处置表 #2，元数据用例）----
test('meta1: package.json engines.dsh 闸门字段存在，且 README 有对应版本说明', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.engines && typeof pkg.engines.dsh === 'string' && pkg.engines.dsh.startsWith('>='), 'engines.dsh 字段应存在且为版本范围');
  const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
  assert.ok(readfileMdIncludes(readme), 'README 应含 engines.dsh 版本说明');
  function readfileMdIncludes(s) { return s.includes('engines.dsh'); }
});


// ---- F14 白盒补红第二批（装配/防护链 P0，R7~R9）----

test('R7(1.54) tagSession 参数面：自定义值落写入条与旁听行；缺省 default', async () => {
  const r2 = rig({ tagSession: '工作室' });
  const rr = await r2.plugin.addMemory({ text: '图纸讨论记录' });
  assert.equal(rr.ok, true);
  assert.equal(r2.plugin.getMemories().at(-1).tag, '工作室'); // 会话落点=tag 字段（schema ctx.sessionName）
  r2.plugin.observe({ role: 'assistant', text: '好的' });
  const raw = readFileSync(join(r2.root, 'l3_session', 'l3.json'), 'utf8');
  assert.ok(raw.includes('"工作室"'));
  rmSync(r2.root, { recursive: true, force: true });
  // 缺省面：tagSession 传空串 → 归一 'default'（F15-D12：空会话名无信息量，统一回落，
  // 防 undefined/空值混进记忆与回执；原断言 '' 为实现细节快照，语义升级见记录10 G1-1 问题二）
  const r3 = rig({ tagSession: '' });
  await r3.plugin.addMemory({ text: '另一条记忆' });
  assert.equal(r3.plugin.getMemories().at(-1).tag, 'default');
  rmSync(r3.root, { recursive: true, force: true });
});

test('R8(1.57) 报告读口防穿越：reportIo 拒绝路径样输入，只放行 reports/ 下文件名', () => {
  const { root, plugin } = rig();
  const up = plugin.reportIo.read(join('reports', '..', '..', 'package.json'));
  assert.equal(up, null, '穿越读必须拿不到库外文件');
  assert.equal(plugin.reportIo.read(root), null, '绝对路径不收');
  assert.equal(plugin.reportIo.read(''), null);
  fs.mkdirSync(join(root, 'reports'), { recursive: true });
  writeFileSync(join(root, 'reports', 'lint-x.md'), '# 报告内容');
  assert.equal(plugin.reportIo.read(join('reports', 'lint-x.md')), '# 报告内容');
  rmSync(root, { recursive: true, force: true });
});

test('R9(1.59) 报告存在性禁用态：无报告 lastReportExists=false，有报告 true', async () => {
  const { root, plugin } = rig();
  const st0 = plugin.web.handle('GET', '/overview');
  const body0 = JSON.parse(JSON.stringify(st0));
  assert.equal(body0.lastReportExists, false);
  const lr = plugin.runLint({ trigger: '手动' });
  assert.equal(lr.ok, true);
  const st1 = plugin.web.handle('GET', '/overview');
  const body1 = JSON.parse(JSON.stringify(st1));
  assert.equal(body1.lastReportExists, true);
  assert.ok(body1.lastReport);
  rmSync(root, { recursive: true, force: true });
});
// ---- F15-D12 tagSession 双形态（apply 传函数的真实路径）----
test('d12a: tagSession 传函数（apply 真实形态）→ tag 落字符串 + 回执无损 JSON', async () => {
  const { plugin } = rig({ tagSession: () => '装机工作室' });
  const tool = plugin.tools.find((x) => x.name === 'remember');
  const r = await tool.handler({ text: '函数形态写入测试', importance: 0.5 });
  assert.equal(r.ok, true, '写入应成功');
  const mems = plugin.getMemories();
  const m = mems[mems.length - 1];
  assert.equal(typeof m.tag, 'string', 'tag 必须是字符串（F15-D12）');
  assert.equal(m.tag, '装机工作室');
  // 无损 JSON：JSON 往返后键集合不变（函数/undefined 值会被 stringify 静默丢弃 → 键数变少即失败）
  const out = r.memory ?? r;
  const round = JSON.parse(JSON.stringify(out));
  assert.equal(Object.keys(round).length, Object.keys(out).length, '回执含不可无损序列化的键');
});
test('d12b: tagSession 函数返回空串 → 归一 default（schema 兜底）', async () => {
  const { plugin } = rig({ tagSession: () => '' });
  const tool = plugin.tools.find((x) => x.name === 'remember');
  await tool.handler({ text: '空 tag 测试', importance: 0.5 });
  const mems = plugin.getMemories();
  assert.equal(mems[mems.length - 1].tag, 'default');
});
// ===== F15-D15：文件名诚实化——插件不含迁移代码（2026-12-19 小主定：旧名由小主手动改）=====
describe('F15-D15 插件只认新名', () => {
  test('d15a: 旧布局盘（l1/l3 的 main.md）启动 → 插件不触碰旧名文件（不改名、不读取、不改写），按空库起步', async () => {
    const root = fs.mkdtempSync(join(tmpdir(), 'd15a-'));
    // 造旧布局：main.md 装 JSON 内容
    fs.mkdirSync(join(root, 'l1'), { recursive: true });
    fs.mkdirSync(join(root, 'l2'), { recursive: true });
    fs.mkdirSync(join(root, 'l3'), { recursive: true });
    const L1m = await import('../../src/store/store-l1.js');
    const oldL1 = L1m.toFile([{ id: 'm-old', text: 'D15 改名前的老记忆', validFrom: '2026-12-01T00:00:00.000Z', recordedAt: '2026-12-01T00:00:00.000Z', tag: 't', importance: 0.5, emotion: null, emotionSource: 'self', status: 'active', related: [], reinforceCount: 0 }]);
    fs.writeFileSync(join(root, 'l1', 'main.md'), oldL1);
    fs.writeFileSync(join(root, 'l3', 'main.md'), '# 旧旁听占位');
    fs.writeFileSync(join(root, 'l2', 'main.md'), '# 旧日记镜像');
    const plugin = createPlugin({ DATA_DIR: root });
    // 旧名文件原样：位置不变、字节不变
    assert.ok(existsSync(join(root, 'l1', 'main.md')) && existsSync(join(root, 'l3', 'main.md')), '插件不改名');
    assert.equal(fs.readFileSync(join(root, 'l1', 'main.md'), 'utf8'), oldL1, '插件不改写旧名文件');
    assert.equal(existsSync(join(root, 'l1', 'l1.json')), false, '插件不替小主改名，也不凭空建新名主文件');
    // 插件只认新名：旧名文件里的记忆读不到（=空库）——改名必须由小主先做（TDD 1.23 定案①）
    assert.equal(plugin.getMemories().length, 0);
    assert.equal(existsSync(join(root, 'l2', 'main.md')), true, 'l2 日记镜像本就叫 main.md，不动');
    rmSync(root, { recursive: true, force: true });
  });
  test('d15a-幂等: 新布局二次启动不折腾（不凭空造旧名）', async () => {
    const root = fs.mkdtempSync(join(tmpdir(), 'd15b-'));
    fs.mkdirSync(join(root, 'l1'), { recursive: true });
    fs.writeFileSync(join(root, 'l1', 'l1.json'), '{"version":1,"policy":{},"purgeEpoch":0,"body":{"memories":[]}}');
    createPlugin({ DATA_DIR: root });
    assert.ok(existsSync(join(root, 'l1', 'l1.json')));
    assert.ok(!existsSync(join(root, 'l1', 'main.md')), '不存在旧名时不凭空造旧名');
    rmSync(root, { recursive: true, force: true });
  });
});

// ===== F15-D15：检索记录 = traces.jsonl（一行一条；旧 traces.json 不再读取）=====
// 口径：traces 是取证诊断日志，读入时坏行跳过（不拖垮检索）——与 L3「坏行宁可炸」的证据层口径不同。
test('d15f: 检索记录落 traces.jsonl 一行一条；旧 traces.json（单行数组）不再被读取；读入坏行跳过、好行保序', async () => {
  const { root, plugin } = rig();
  writeFileSync(`${root}/traces.json`, JSON.stringify([{ query: '旧文件名时代的记录', state: 'assembled' }])); // 旧名文件：插件不认
  const remember = plugin.tools.find((x) => x.name === 'remember');
  await remember.handler({ text: '小主喜欢在周三晚上打球，打完吃虾皮', importance: 0.6 });
  plugin.recall.assembleContext('打球 吃虾皮');
  assert.equal(existsSync(`${root}/logs/traces.jsonl`), true, '检索记录落在新名 traces.jsonl');
  const lines = () => readFileSync(`${root}/logs/traces.jsonl`, 'utf8').split('\n').filter((l) => l.length > 0);
  assert.equal(lines().length, 1, '只有本轮一条（旧 traces.json 里的记录不进新文件）');
  assert.equal(JSON.parse(lines()[0]).query, '打球 吃虾皮');
  // 坏行容错：手工塞一行坏 JSON + 一行好记录 → 再检索 → 读入跳过坏行、好行保序、新记录追加在末尾
  fs.appendFileSync(`${root}/logs/traces.jsonl`, '\n{坏行\n' + JSON.stringify({ query: '手工插入的好记录', state: 'assembled' }) + '\n');
  plugin.recall.assembleContext('暖灯');
  const rows = lines().map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((r) => r.query), ['打球 吃虾皮', '手工插入的好记录', '暖灯']);
  assert.equal(existsSync(`${root}/traces.json`), true, '旧名文件原样留在盘上（删不删由小主决定，插件不碰）');
  rmSync(root, { recursive: true, force: true });
});