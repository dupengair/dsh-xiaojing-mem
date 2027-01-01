// tests/web.test.js —— F12 设置页后端路由（web.js 只做「读状态+转发动作」，不碰文件）
// 直调 handler 不起真端口；plugin=真 createPlugin 整机（rig 同 index.test）
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlugin } from '../../src/index.js';
import { createWeb } from '../../src/web.js';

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
test('w1b: overview persona 数据面（§4.5）——缺失=missing+路径在位；生成后=ok', () => {
  const { root, plugin, web } = rig();
  const o = web.handle('GET', '/overview');
  assert.equal(o.persona.state, 'missing', '净装=原始人格缺失');
  assert.ok(o.persona.srcPath.endsWith('l0_persona/persona.source.md'), '路径给到源文件');
  assert.equal(plugin.personaGenerate().ok, true);
  assert.equal(web.handle('GET', '/overview').persona.state, 'ok', '生成后状态翻 ok（提示消除时机）');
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
test('w3b: 巡检 17 分钟后同日查询 → 0；跨午夜 47 分钟 → 1（F15-U-W6② 日历日差，毫秒 ceil 盲区）', async () => {
  const { root, plugin } = rig();
  plugin.runLint({ trigger: 'manual' }); // FIXED=12-12 23:30 巡检
  assert.equal(createWeb(plugin, { now: () => new Date('2026-12-12T23:47:00') }).handle('GET', '/overview').daysSinceLint, 0); // 旧 ceil 算 1（真机 bug1 现场）
  assert.equal(createWeb(plugin, { now: () => new Date('2026-12-13T00:17:00') }).handle('GET', '/overview').daysSinceLint, 1); // 跨日历日才算 1 天
  rmSync(root, { recursive: true, force: true });
});
test('w4: POST /lint 转发 runLint(manual) —— 报告落 reports/', async () => {
  const { root, web } = rig();
  const r = web.handle('POST', '/lint', {});
  assert.equal(r.ok, true);
  assert.ok(r.report.startsWith('reports/lint-'));
  rmSync(root, { recursive: true, force: true });
});
test('w5: POST /backup/export 转发 exportZip（勾选层必须存在——U-D09 整单拒收语义）', async () => {
  const { root, plugin, web } = rig();
  await plugin.tools[0].handler({ text: '留一条', importance: 0.5 });
  const out = `${root}-export`;
  mkdirSync(out, { recursive: true }); // W2③：导出目录须先存在
  const r = await web.handle('POST', '/backup/export', { outDir: out, layers: ['l1'] });
  assert.equal(r.ok, true);
  assert.ok(existsSync(`${out}/manifest.json`));
  rmSync(out, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
});
test('w6: POST /backup/import 转发 importZip（replace l1 还原）', async () => {
  const { root, plugin, web } = rig();
  await plugin.tools[0].handler({ text: '导出我', importance: 0.5 });
  const out = `${root}-export`;
  mkdirSync(out, { recursive: true }); // W2③
  assert.equal((await web.handle('POST', '/backup/export', { outDir: out, layers: ['l1'] })).ok, true);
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
test('w8: POST /freeze/arm 武装待解冻 —— 真失配冻结不误解，下一次写入自动恢复（F15-U-D04）', async () => {
  const { root, plugin, web } = rig();
  await plugin.tools[0].handler({ text: '冻结我试试', importance: 0.5 });
  // 真失配：外部直改主文件（指纹对不上 → 判定说不清 → 冻结），checkIntegrity 不得误判 ok
  writeFileSync(join(root, 'l1_memory/l1.json'), '{"memories":[]}', 'utf8');
  plugin.getMemories(); // 触发 readLayer → unclear → freeze
  const o0 = web.handle('GET', '/overview');
  assert.equal(o0.freeze?.layer, 'l1');
  assert.equal(o0.freeze?.armed, false);
  // arm：武装待解冻——状态仍 frozen，但 armed 透出
  assert.equal(web.handle('POST', '/freeze/arm', { layer: 'l1' }).ok, true);
  const o1 = web.handle('GET', '/overview');
  assert.equal(o1.freeze?.layer, 'l1');
  assert.equal(o1.freeze?.armed, true);
  // 下一次写入自动恢复（armed 消费），写入成功
  const r = await plugin.tools[0].handler({ text: '解冻后的新记忆', importance: 0.5 });
  assert.equal(r?.ok ?? true, true);
  assert.equal(plugin.sc.status('l1').mode, 'normal');
  assert.equal(plugin.sc.status('l1').armed, false);
  rmSync(root, { recursive: true, force: true });
});
test('w10: overview 每次重查指纹刷新状态 —— sig 已删（未锚定）的冻结自动解除（F15-U-D04）', async () => {
  const { root, plugin, web } = rig();
  plugin.sc.freeze('l1', 'lint-体检发现损坏'); // 无真实失配（指纹其实对得上或未锚定）
  const o = web.handle('GET', '/overview');
  assert.equal(o.freeze, null, '重查指纹通过 → 冻结提示自动消失');
  assert.equal(plugin.sc.status('l1').mode, 'normal');
  rmSync(root, { recursive: true, force: true });
});
test('w11: 路由异常转用户可见消息不静默（F15-U-D08）——非法导出路径返回 reason', async () => {
  const { root, plugin, web } = rig();
  await plugin.tools[0].handler({ text: '留一条', importance: 0.5 });
  const bad = join(root, 'no-such-dir', 'deep');
  const r = await web.handle('POST', '/backup/export', { outDir: bad, layers: ['l1'] });
  assert.equal(r.ok, false);
  assert.match(r.reason, /路径不存在/);
  // F15-U-W2③：父目录存在、末级不存在 → 同样拒（不再自动建目录）
  const bad2 = join(root, 'xsfe');
  const r1 = await web.handle('POST', '/backup/export', { outDir: bad2, layers: ['l1'] });
  assert.equal(r1.ok, false);
  assert.match(r1.reason, /路径不存在/);
  assert.equal(existsSync(bad2), false, '不得自动创建目录');
  // 显式勾选不存在的层 → 整单拒收指名缺层（U-D09）——目录先真实建好（W2③ 后目录不存在走路径拒）
  const okDir = join(root, 'ok-dir');
  mkdirSync(okDir, { recursive: true });
  const r0 = await web.handle('POST', '/backup/export', { outDir: okDir, layers: ['l1', 'l2'] });
  assert.equal(r0.ok, false);
  assert.match(r0.reason, /l2 不存在/);
  // 默认目录（留空）豁免存在性检查（U-D07 小主拍板）
  const r2 = await web.handle('POST', '/backup/export', { outDir: '', layers: ['l1'] });
  assert.equal(r2.ok, true);
  rmSync(root, { recursive: true, force: true });
  rmSync(join(root, 'export'), { recursive: true, force: true });
});
test('w9: GET /reports/:file 返回报告原文', () => {
  const { root, plugin, web } = rig();
  const lr = plugin.runLint({ trigger: 'manual' });
  const name = lr.report.replace('reports/', '');
  const r = web.handle('GET', `/reports/${name}`);
  assert.ok(String(r.content).includes('Lint 巡检报告'));
  rmSync(root, { recursive: true, force: true });
});
// F15-D35：w10（/persona/generate 占位路由）废止——人设生成全自动，路由已删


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
  assert.equal(r.restoredPath.replace(/\\/g, '/'), join(root, 'l1_memory', 'l1.json').replace(/\\/g, '/'), 'W2⑤：回滚提示带真实主文件路径');
  // F3（R10）：realMainPath 的分叉在 l0——真身 persona.source.md ≠ pMain 缺省 main.json（回滚全链路 l0 无 loop 留底口，直测路径分叉）
  assert.equal(plugin.sc.realMainPath('l0').replace(/\\/g, '/'), join(root, 'l0_persona', 'persona.source.md').replace(/\\/g, '/'), 'l0 realMainPath=persona.source.md 真身');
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

test('w16 (2026-12-31 常规页插件说明卡): GET /plugin-info 回 {ok:true, version:"v<package.json 版本>"}——读不到不挡页面（version 空串）', () => {
  const root = mkdtempSync(join(tmpdir(), 'w16-'));
  const plug = createPlugin({ DATA_DIR: root, nowClock: () => new Date('2026-12-31T10:00:00') });
  const r = plug.web.handle('GET', '/plugin-info');
  assert.equal(r.ok, true, '端点恒 ok');
  assert.match(r.version, /^v\d+\.\d+\.\d+/u, `版本号=package.json 真值带 v 前缀，实际=${r.version}`);
});

// ===== §六 记忆编辑增强（2027-01-01 小主批复）：三维检索列表 + 单条修改 =====
test('w17(§六): POST /memory/list 三维过滤——关键词命中 text+related/时间范围含尾日/会话 tag 精确；active 优先+新鲜度=decay 同源', async () => {
  const { root, plugin, web } = rig();
  await plugin.tools[0].handler({ text: '小主周三打球后吃虾皮', importance: 0.6 });
  await plugin.tools[0].handler({ text: '小主爱喂虾皮', importance: 0.5 });
  await plugin.tools[0].handler({ text: '暖灯留一盏', importance: 0.4, recordedAt: '2026-12-01T10:00:00.000Z', validFrom: '2026-12-01T10:00:00.000Z' });
  const all = web.handle('POST', '/memory/list', {});
  assert.equal(all.total, 3, '空条件=全量');
  assert.ok(all.hits.every((h) => typeof h.fresh === 'number' && h.fresh > 0 && h.fresh <= 1), '新鲜度=decay.current().A 同源');
  const kw = web.handle('POST', '/memory/list', { q: '虾皮' });
  assert.equal(kw.total, 2, '关键词子串命中 text');
  // related 命中：手动给一条补检索词
  const id0 = kw.hits[0].id;
  plugin.updateMemory(id0, { related: ['咖啡因'] });
  assert.equal(web.handle('POST', '/memory/list', { q: '咖啡' }).total, 1, '关键词命中 related 检索词');
  const tm = web.handle('POST', '/memory/list', { from: '2026-12-01', to: '2026-12-01' });
  assert.equal(tm.total, 1, '时间范围含尾日（to 当日 24 点前）');
  assert.equal(tm.hits[0].text, '暖灯留一盏');
  const tg = web.handle('POST', '/memory/list', { tag: '日常对话' });
  assert.equal(tg.total, 3, 'tag 精确匹配（rig 全部打 日常对话）');
  assert.equal(web.handle('POST', '/memory/list', { tag: '不存在' }).total, 0, '无命中=0');
  const combo = web.handle('POST', '/memory/list', { q: '虾皮', tag: '不存在' });
  assert.equal(combo.total, 0, '三维可任意组合（AND 语义）');
  assert.equal(web.handle('POST', '/memory/list', { q: 'XIAPI' }).total, 0, '词面子串大小写敏感（中文库无影响，语义锁定）');
  const noTime = web.handle('POST', '/memory/list', {});
  assert.ok(noTime.hits.every((h) => h.fresh == null || Number.isFinite(h.fresh)), 'R11-8-D08：fresh 恒为 null 或有限数（坏时间 NaN 不透传）');
  rmSync(root, { recursive: true, force: true });
});
test('w18b(§六·R11-8 修复批): update 边界——importance 空串保持原值/text 折行消毒/related 上限 12/冻结拒写', async () => {
  const { root, plugin, web } = rig();
  await plugin.tools[0].handler({ text: '原始文本', importance: 0.7 });
  const id = plugin.getMemories()[0].id;
  const r1 = web.handle('POST', '/memory/update', { id, importance: '' });
  assert.equal(r1.ok, true);
  assert.equal(r1.memory.importance, 0.7, 'R11-8-D05：importance 空串=未提供→保持原值（不静默归零）');
  const r2 = web.handle('POST', '/memory/update', { id, text: '第一行\n第二行' });
  assert.equal(r2.memory.text, '第一行 第二行', 'R2-F-04 同口径：换行折叠空格');
  const words = Array.from({ length: 20 }, (_, i) => `词${i}`);
  const r3 = web.handle('POST', '/memory/update', { id, related: words });
  assert.equal(r3.memory.related.length, 12, 'related 上限 12');
  plugin.sc.arm('l1'); // 冻结待解冻——下一次写入自动恢复语义下 update 走 storeAll 仍要成功（armed=下次写入恢复，不是拒写）
  const r4 = web.handle('POST', '/memory/update', { id, text: '冻结后修改' });
  assert.equal(r4.ok, true, 'armed 态=写入即解冻恢复，update 正常（F15-U-D04 链路）');
  assert.equal(plugin.getMemories().find((m) => m.id === id).text, '冻结后修改');
  rmSync(root, { recursive: true, force: true });
});
test('w18(§六): POST /memory/update——改 text/importance/related 成功+夹取；非 active 拒；id 不存在拒；空 patch 拒', async () => {
  const { root, plugin, web } = rig();
  await plugin.tools[0].handler({ text: '小主爱喝美式', importance: 0.5 });
  const id = plugin.getMemories()[0].id;
  const r = web.handle('POST', '/memory/update', { id, text: '小主爱喝美式咖啡（不加糖）', importance: '1.7', related: ['咖啡', ' 咖啡 ', '', '美式', '咖啡因'] });
  assert.equal(r.ok, true);
  assert.equal(r.memory.text, '小主爱喝美式咖啡（不加糖）');
  assert.equal(r.memory.importance, 1, 'importance 字符串宽容+夹取 0~1');
  assert.deepEqual(r.memory.related, ['咖啡', '美式', '咖啡因'], 'related 清洗：trim/去空/去重');
  assert.equal(web.handle('POST', '/memory/update', { id: 'm不存在', text: 'x' }).ok, false, 'id 不存在拒');
  assert.equal(web.handle('POST', '/memory/update', { id }).ok, false, '空 patch 拒');
  plugin.deleteMemory(id, 'manual');
  assert.equal(web.handle('POST', '/memory/update', { id, text: 'x' }).ok, false, 'deleted 态拒改');
  rmSync(root, { recursive: true, force: true });
});
