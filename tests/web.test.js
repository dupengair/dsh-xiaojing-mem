// tests/web.test.js —— F12 设置页后端路由（web.js 只做「读状态+转发动作」，不碰文件）
// 直调 handler 不起真端口；plugin=真 createPlugin 整机（rig 同 index.test）
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlugin } from '../src/index.js';
import { createWeb } from '../src/web.js';

const FIXED = () => new Date('2026-12-12T23:30:00');
function rig() {
  const root = mkdtempSync(join(tmpdir(), 'xj-web-'));
  const plugin = createPlugin({
    DATA_DIR: root, nowClock: FIXED, tagSession: '日常对话',
    expander: async () => null,
    lexiconTexts: { freq: '虾皮 10\n水缸 20\n', dict: '虾皮\n水缸\n日记\n打球\n暖灯\n' },
  });
  return { root, plugin, web: createWeb(plugin) };
}

test('w1: GET /state 透传 sessionState —— 漏写 → reminders 带日记纸条', () => {
  const { root, web } = rig();
  const r = web.handle('GET', '/state');
  assert.ok(r.reminders.some((x) => x.includes('日记')));
  rmSync(root, { recursive: true, force: true });
});
test('w2: GET /overview 四层条数+水位+freeze 状态', async () => {
  const { root, plugin, web } = rig();
  await plugin.tools[0].handler({ text: '小主周三打球后吃虾皮', importance: 0.6 });
  await plugin.tools[0].handler({ text: '小主爱喂虾皮', importance: 0.5 });
  const o = web.handle('GET', '/overview');
  assert.equal(o.layers.l1, 2);
  assert.ok('l0' in o.layers && 'l2' in o.layers && 'l3' in o.layers);
  assert.equal(o.waterline.level, 'ok'); // 2 条 <200
  assert.equal(o.freeze, null); // 无冻结
  rmSync(root, { recursive: true, force: true });
});
test('w3: overview 距上次 lint —— 从未跑过 → 从未巡检；跑过 → 天数', async () => {
  const { root, web, plugin } = rig();
  assert.equal(web.handle('GET', '/overview').daysSinceLint, '从未巡检');
  plugin.runLint({ trigger: 'manual' });
  const d = web.handle('GET', '/overview').daysSinceLint;
  assert.equal(d, 0); // nowClock 固定 → 同刻 0 天（向上取整）
  rmSync(root, { recursive: true, force: true });
});
test('w4: POST /lint 转发 runLint(manual) —— 报告落 reports/', async () => {
  const { root, web } = rig();
  const r = web.handle('POST', '/lint', {});
  assert.equal(r.ok, true);
  assert.ok(r.report.startsWith('reports/lint-'));
  rmSync(root, { recursive: true, force: true });
});
test('w5: POST /backup/export 转发 exportZip', async () => {
  const { root, plugin, web } = rig();
  await plugin.tools[0].handler({ text: '留一条', importance: 0.5 });
  const out = `${root}-export`;
  const r = await web.handle('POST', '/backup/export', { outDir: out });
  assert.equal(r.ok, true);
  assert.ok(existsSync(`${out}/manifest.json`));
  rmSync(out, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
});
test('w6: POST /backup/import 转发 importZip（replace l1 还原）', async () => {
  const { root, plugin, web } = rig();
  await plugin.tools[0].handler({ text: '导出我', importance: 0.5 });
  const out = `${root}-export`;
  assert.equal((await web.handle('POST', '/backup/export', { outDir: out })).ok, true);
  rmSync(root, { recursive: true, force: true });
  const r = await web.handle('POST', '/backup/import', { dir: out, layers: ['l1'], mode: 'replace' });
  assert.equal(r.ok, true);
  assert.equal(plugin.getMemories().length, 1);
  rmSync(out, { recursive: true, force: true });
});
test('w7: POST /legacy/import 转发 importLegacy —— 坏目录透传 ok:false', async () => {
  const { root, web } = rig();
  mkdirSync(`${root}-old`, { recursive: true });
  const r = await web.handle('POST', '/legacy/import', { dir: `${root}-old` });
  assert.equal(r.ok, false); // 无 ws_*.json → 透传引擎的拒绝
  rmSync(`${root}-old`, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
});
test('w8: POST /freeze/unfreeze 转发 unfreeze —— 状态解除', async () => {
  const { root, plugin, web } = rig();
  plugin.sc.freeze('l1', 'lint-体检发现损坏');
  assert.equal(web.handle('GET', '/overview').freeze.layer, 'l1');
  const r = web.handle('POST', '/freeze/unfreeze', { layer: 'l1' });
  assert.equal(r.ok, true);
  assert.equal(web.handle('GET', '/overview').freeze, null);
  rmSync(root, { recursive: true, force: true });
});
test('w9: GET /reports/:file 返回报告原文', () => {
  const { root, plugin, web } = rig();
  const lr = plugin.runLint({ trigger: 'manual' });
  const name = lr.report.replace('reports/', '');
  const r = web.handle('GET', `/reports/${name}`);
  assert.ok(String(r.content).includes('Lint 巡检报告'));
  rmSync(root, { recursive: true, force: true });
});
test('w10: POST /persona/generate 占位路由 —— V1.5 上线提示', () => {
  const { root, web } = rig();
  const r = web.handle('POST', '/persona/generate', {});
  assert.equal(r.ok, true);
  assert.ok(String(r.message).includes('V1.5'));
  rmSync(root, { recursive: true, force: true });
});

// ---- P1 批 架-4 web 准入检查（PF14 处置表 #3，2026-12-12 开红）----
test('w11: 准入 —— 无 Origin/Referer（DSH 本机直调）与 localhost 来源放行', () => {
  const { root, web } = rig();
  // 本机直调：headers 缺省 → 放行
  assert.equal(web.handle('GET', '/state').reminders !== undefined, true);
  // localhost 来源 → 放行
  const ok1 = web.handle('GET', '/state', {}, { origin: 'http://localhost:54386' });
  const ok2 = web.handle('GET', '/state', {}, { origin: 'http://127.0.0.1:54386' });
  assert.ok(ok1.reminders !== undefined && ok2.reminders !== undefined);
  rmSync(root, { recursive: true, force: true });
});
test('w12: 准入 —— 外来 Origin/Referer → 403 拒绝（不触达路由）', () => {
  const { root, web } = rig();
  const r1 = web.handle('GET', '/state', {}, { origin: 'http://evil.example.com' });
  assert.equal(r1.status, 403);
  const r2 = web.handle('POST', '/lint', {}, { referer: 'https://bad.site/xiaojing-mem' });
  assert.equal(r2.status, 403);
  rmSync(root, { recursive: true, force: true });
});

test('w13(F14-R1-D14): POST /backup/rollback —— 损坏层回滚到最近完好备份（上一版）', async () => {
  const { root, plugin, web: w } = rig();
  const tool = plugin.tools.find((x) => x.name === 'remember');
  await tool.handler({ text: '第一条记忆' });
  await tool.handler({ text: '第二条记忆' }); // loop 池自第二次写起留底（首写无旧版）
  writeFileSync(join(root, 'l1_memory', 'l1.json'), '{{{损坏}}}'); // 人为损坏
  const r = w.handle('POST', '/backup/rollback', { layer: 'l1' });
  assert.equal(r.ok, true, '回滚应成功');
  const back = plugin.sc.readGuarded('l1');
  assert.equal(back.body.length, 1, '回滚到最近完好备份=上一版（只含第一条）');
  assert.equal(back.body[0].text, '第一条记忆');
  rmSync(root, { recursive: true, force: true });
});
test('w14(F14-R1-D15): POST /legacy/inspect —— 零写入预检，返回 found 清单', () => {
  const { root, web: w } = rig();
  const dir = mkdtempSync(join(tmpdir(), 'xj-legacy-'));
  writeFileSync(join(dir, 'ws_a.json'), JSON.stringify({ memories: [{ text: '旧记忆A', at: '2026-01-01T00:00:00' }] }), 'utf8');
  const r = w.handle('POST', '/legacy/inspect', { dir });
  assert.equal(r.ok, true);
  assert.equal(r.found.length, 1);
  assert.equal(r.found[0].条数, 1);
  rmSync(root, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true });
});


test('w15 (F15-D07 续): overview L0 计数=真实人设卡在位——persona.source.md 放好即显示 1，不盯台账 generatedAt（生成器 V1.5 未做）', () => {
  const root = mkdtempSync(join(tmpdir(), 'w15-'));
  mkdirSync(join(root, 'l0_persona'), { recursive: true });
  writeFileSync(join(root, 'l0_persona/persona.source.md'), '<!-- 上半区 -->\n蓝发小尾巴鲸鱼娘\n<!-- 下半区 -->\n温柔 7', 'utf8');
  const plug = createPlugin({ DATA_DIR: root, nowClock: () => new Date('2026-12-15T20:00:00') });
  const o1 = plug.web.handle('GET', '/overview');
  assert.equal(o1.layers.l0, 1, '源文件在=人设在位，L0 显示 1');
});
