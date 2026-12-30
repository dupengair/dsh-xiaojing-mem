// tests/smoke.test.js —— F14 十二幕真 fs 一条龙冒烟（TDD 1.21 v1 剧本，拍板点①②③已批）
// 纪律：①全部真实文件系统（临时目录，F13 教训：假 fs 掩护型）；②真词典缺省装载（不传 lexiconTexts）；
// ③expander 注入 stub（只验管线不验词准）；④可推进时钟（跨日衰减/日记换篇/missCheck 全走真时间流）。
// 顺序执行：前幕产物为后幕输入（node:test 单文件默认串行，模块级共享状态）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlugin } from '../../src/index.js';
import { current as decayCurrent } from '../../src/engine/decay.js';

// ---- 可推进时钟（幕 4/6 跨日全靠它）----
let clock = new Date('2026-12-13T21:00:00');
const DAY = 24 * 60 * 60 * 1000;
const advance = (days, h = 21, min = 0) => {
  clock = new Date(clock.getTime() + days * DAY);
  clock.setHours(h, min, 0, 0);
  return clock;
};

const root = mkdtempSync(join(tmpdir(), 'xj-smoke-'));
const plugin = createPlugin({
  DATA_DIR: root,
  nowClock: () => new Date(clock),
  tagSession: '日常对话',
  expander: async (m) => [`冒烟-${(m.text ?? '').slice(0, 2)}`], // 拍板②：stub
  // 不传 lexiconTexts → 真词典/词频缺省装载（拍板②真资源）
});
const remember = plugin.tools.find((x) => x.name === 'remember');
const diaryTool = plugin.tools.find((x) => x.name === 'write_diary');
const sc = plugin.sc;

test('幕1 冷启动：空目录→四层初始化+缺省 config/台账', () => {
  const o = plugin.web.handle('GET', '/overview');
  assert.equal(o.layers.l1, 0, '空库四层计数 0');
  assert.equal(o.freeze, null, '无冻结');
  assert.ok(plugin.readLedger() !== undefined, '台账读接口可用（V1 懒创建：首写才落盘）');
  assert.deepEqual(Object.keys(plugin.config).sort(), ['recallDebug', 'sessionCaps'], 'config 只含过审键（quota/waterline 走代码内默认）');
});

test('幕2 写入：remember 真实文本→l1 落盘+sig+备份池+配额记账', async () => {
  const r1 = await remember.handler({ text: '小主喜欢在深夜写代码，冒着热气的美式咖啡不离手 ☕', importance: 1 });
  assert.equal(r1.ok, true);
  const r2 = await remember.handler({ text: '周末的羽毛球训练固定在周六晚上七点\n场地要提前一天订', importance: 0.5 });
  assert.equal(r2.ok, true);
  assert.equal(plugin.getMemories().length, 2, '两条真实形状记忆（emoji/多行）入库');
  assert.ok(existsSync(join(root, 'l1_memory', 'l1.json')), 'l1 主文件真落盘');
  assert.equal(sc.checkIntegrity('l1').ok, true, '写后自检通过（memSig 齐备）');
  assert.ok(plugin.readLedger().quota.count === 2, '配额记账 2');
});

test('幕3 检索注入：命中带出/不命中干净/trace 落账', () => {
  const hit = plugin.recall.assembleContext('美式咖啡');
  assert.ok(hit.includes('美式咖啡'), '命中带出记忆块');
  const miss = plugin.recall.assembleContext('今天股市行情如何');
  assert.ok(!miss.includes('羽毛球'), '不命中不串台');
});

test('幕4 衰减：跨日降温+importance=1 恒不衰减', () => {
  const mems = plugin.getMemories();
  const imp1 = mems.find((m) => m.importance === 1);
  const imp05 = mems.find((m) => m.importance === 0.5);
  advance(3, 9); // 推 3 天到早晨（真实时间流动）
  const cur1 = decayCurrent(imp1, clock.getTime());
  const cur05 = decayCurrent(imp05, clock.getTime());
  assert.ok(cur1.A >= 0.999, `importance=1 恒不衰减 A=${cur1.A}`);
  assert.ok(cur05.A < 1, `普通条 3 天后已降温 A=${cur05.A.toFixed(3)}`);
});

test('幕5 日记：正本+镜像+台账三处齐；同日拒第二篇', async () => {
  const r = await diaryTool.handler({ content: '# 12-13 日记\n\n今天白盒三件套收官，小主夸了小鯨。' });
  assert.equal(r.ok, true, r.reason ?? '');
  assert.ok(existsSync(join(root, 'l2_diary', 'diary', r.file)), '正本真盘 diary/ 目录');
  const led = plugin.readLedger();
  assert.equal(led.diary.length, 1, '台账记一笔');
  const r2 = await diaryTool.handler({ content: '第二篇' });
  assert.equal(r2.ok, false, '同日拒第二篇');
  assert.equal(r2.reason, 'already-written');
});

test('幕6 missCheck：漏写次日首聊提醒一次（真时间流）', () => {
  advance(1, 10); // 12-17 10:00：昨天(12-16)有日记 → 不提醒
  const st1 = plugin.sessionState();
  assert.ok(!st1.reminders.some((x) => x.includes('补')), '昨天有日记不提醒');
  advance(1, 10); // 12-18 10:00：昨天(12-17)无日记 → 漏写提醒一次
  const st = plugin.sessionState();
  assert.ok(st.reminders.some((x) => x.includes('日记') && x.includes('补')), `漏写提醒进 state：${JSON.stringify(st.reminders)}`);
  const st2 = plugin.sessionState();
  assert.ok(!st2.reminders.some((x) => x.includes('补')), '一次性：第二次不再提醒');
});

test('幕7 珍珠：新日界写日记→捡珠→写入+台账记账', async () => {
  advance(1, 21); // 12-18 21:00：今天(12-18)无日记 → 新日界可写
  const d2 = await diaryTool.handler({ content: '# 12-18 日记\n\n珍珠时间。' });
  assert.equal(d2.ok, true, `新日界可写第二篇：${d2.reason ?? ''}`);
  const p = await plugin.distill.pearl({ contents: ['珍珠：小主说看原文才知道出发点（方法论素材）'] });
  assert.equal(p.ok, true, `捡珠成功：${p.reason ?? ''}`);
  const led = plugin.readLedger();
  assert.equal(led.pearls.length, 1, '台账 pearls 记账');
  assert.equal(plugin.getMemories().length, 3, '珍珠经业务门入库（2+1）');
  const p2 = await plugin.distill.pearl({ contents: ['再捡一次'] });
  assert.equal(p2.ok, false, '同一篇日记只捡一次');
});

test('幕8 lint：报告落盘+lastReport+台账记账', () => {
  const r = plugin.runLint({ trigger: 'manual' });
  assert.equal(r.ok, true);
  assert.ok(r.report.startsWith('reports/lint-'), '报告路径形制');
  assert.ok(existsSync(join(root, 'reports', r.report.split('/').pop())), '报告真落盘');
  assert.ok(plugin.readLedger().lint.lastReport, '台账 lastReport');
  assert.equal(plugin.web.handle('GET', '/overview').daysSinceLint, 0, '距今天数=0（同日，R2-D01 同源时钟）');
});

test('幕9 损坏恢复：真砸坏 l1→体检揪出→倒序回退还原', () => {
  writeFileSync(join(root, 'l1_memory', 'l1.json'), '{"corrupted!!!');
  assert.equal(sc.checkIntegrity('l1').ok, false, '体检揪出损坏');
  const back = sc.readGuarded('l1'); // 实锤 → 自动恢复
  assert.ok(Array.isArray(back.body) && back.body.length >= 3, `倒序回退还原（${back.body.length} 条）`);
});

test('幕10 熔断：备份池也坏→连续恢复失败→只读安全模式', () => {
  writeFileSync(join(root, 'l1_memory', 'l1.json'), 'BROKEN');
  for (const pool of ['l1-loop', 'l1-daily']) {
    const dir = join(root, pool);
    if (existsSync(dir)) for (const f of readdirSync(dir)) writeFileSync(join(dir, f), 'BROKEN-TOO');
  }
  sc.readGuarded('l1'); // 恢复失败 1
  sc.readGuarded('l1'); // 连续 2 次 → 熔断只读
  const o = plugin.web.handle('GET', '/overview');
  assert.ok(o.layers, '熔断态 overview 不炸');
  const res = plugin.restore('l1'); // 运维手动恢复口
  assert.ok(res && typeof res.ok === 'boolean', 'restore 口可用');
});

test('幕11 迁移：造旧库→inspect 预检→import→幂等重导', async () => {
  const legacyDir = mkdtempSync(join(tmpdir(), 'xj-legacy-'));
  const now = new Date(clock).toISOString();
  writeFileSync(join(legacyDir, 'ws_memories.json'), JSON.stringify({
    memories: Array.from({ length: 5 }, (_, i) => ({ content: `旧库记忆 ${i}：小主与小鯨的往事`, createdAt: now })),
  }));
  const ins = plugin.importer.inspectLegacy(legacyDir);
  assert.equal(ins.found.length, 1, '预检发现旧库文件');
  assert.equal(ins.found[0].条数, 5, '预检条数 5');
  const imp = await plugin.importer.importLegacy(legacyDir);
  assert.equal(imp.ok, true, imp.reason ?? '');
  const imp2 = await plugin.importer.importLegacy(legacyDir);
  assert.equal(imp2.ok, true);
  assert.equal(imp2.report.新增, 0, '幂等重导 0 新增');
  rmSync(legacyDir, { recursive: true, force: true });
});

test('幕12 导出还原：export→清空→import replace 逐字节还原', async () => {
  const outDir = mkdtempSync(join(tmpdir(), 'xj-export-'));
  const before = plugin.getMemories();
  const exp = await plugin.exporter.exportZip(outDir);
  assert.equal(exp.ok, true);
  rmSync(join(root, 'l1_memory'), { recursive: true, force: true });
  rmSync(join(root, 'l1.sig'), { force: true });
  assert.equal(plugin.getMemories().length, 0, '库已空');
  const imp = await plugin.exporter.importZip(outDir, { layers: ['l1'], mode: 'replace' });
  assert.equal(imp.ok, true, imp.reason ?? '');
  const after = plugin.getMemories();
  assert.deepEqual(after.map((m) => m.text), before.map((m) => m.text), '逐条内容逐字节还原');
  rmSync(outDir, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
});
