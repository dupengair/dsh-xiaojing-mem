// §2.2 维测批（2026-12-27 小主定稿，docs/记录11 §2.2）—— metrics 纯函数 + 插件级召回观测闭环
// 覆盖：B1~B6 计算 / parseRecallLog·formatBlock 互逆 / renderReport / recallDebug 开关持久化 /
//       轮块聚合（debugObserve + debugFlushReply）/ 在线指标度量路由 / traces·diag 落 logs/
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlugin } from '../../src/index.js';
import { parseRecallLog, formatBlock, computeMetrics, renderReport } from '../../src/engine/metrics.js';

const rig = (over = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'xj-debug-'));
  const plugin = createPlugin({
    DATA_DIR: root,
    nowClock: () => new Date('2026-12-27T12:00:00'),
    tagSession: '维测',
    expander: async () => [],
    lexiconTexts: { freq: '深海 10\n暖灯 20\n水缸 15\n', dict: '深海\n暖灯\n水缸\n' },
    ...over,
  });
  return { root, plugin };
};

// ---------- 纯函数：轮块格式 ----------
describe('metrics.js 轮块格式', () => {
  test('formatBlock / parseRecallLog 严格互逆（轮块五要素物理同块）', () => {
    const b = {
      no: 3, at: '2026-12-27T12:00:00.000Z',
      query: '水缸的水温怎么样',
      injected: '【你记得的事】\n- 3 天前 水缸水温 26 度',
      hits: [{ id: 'm1', text: '水缸水温 26 度' }],
      reply: '水缸水温是 26 度哦',
    };
    const text = formatBlock(b);
    const [got] = parseRecallLog(text);
    assert.equal(got.no, b.no);
    assert.equal(got.at, b.at);
    assert.equal(got.query, b.query);
    assert.equal(got.injected, b.injected);
    assert.deepEqual(got.hits, b.hits);
    assert.equal(got.reply, b.reply);
  });

  test('parseRecallLog：多块解析、坏块跳过不抛', () => {
    const good = formatBlock({ no: 1, at: '2026-12-27T10:00:00.000Z', query: 'q1', injected: 'inj1', hits: [], reply: 'r1' });
    const text = `垃圾内容没有头\n\n${good}\nagain 坏块\n\n${formatBlock({ no: 2, at: '2026-12-27T11:00:00.000Z', query: 'q2', injected: '', hits: [{ id: 'm9', text: 'x' }], reply: 'r2' })}`;
    const blocks = parseRecallLog(text);
    assert.equal(blocks.length, 2);
    assert.equal(blocks[0].query, 'q1');
    assert.equal(blocks[1].hits[0].id, 'm9');
    assert.deepEqual(parseRecallLog(''), []);
    assert.deepEqual(parseRecallLog(null), []);
  });

  test('W6B5 块头劫持防御：query 含顶格块头行不产生假块、逐字还原（真机 #8 假阳性回归）', () => {
    const hijack = '======== 轮块 #8 @ 2026-12-27T05:39:31.659Z ========';
    const b = {
      no: 10, at: '2026-12-27T05:41:00.000Z',
      query: `小主贴的整段 log 原文：\n${hijack}\n[注入全文]\n被引用的旧内容`,
      injected: '【你记得的事】\n- 3 天前 水缸水温 26 度',
      hits: [{ id: 'm1', text: '水缸水温 26 度' }],
      reply: `回复里也可能引用：\n${hijack}`,
    };
    const [got] = parseRecallLog(formatBlock(b));
    // 只解析出一个块（无假 #8），且 query/reply 逐字还原
    assert.equal(got.no, 10);
    assert.equal(got.query, b.query);
    assert.equal(got.reply, b.reply);
    assert.equal(got.injected, b.injected);
    // 多块场景：劫持行在后的块里出现，不截断前块也不吞后块
    const text = `${formatBlock({ no: 9, at: '2026-12-27T05:40:00.000Z', query: 'q9', injected: 'i9', hits: [], reply: 'r9' })}\n${formatBlock(b)}`;
    const blocks = parseRecallLog(text);
    assert.equal(blocks.length, 2);
    assert.deepEqual(blocks.map((x) => x.no), [9, 10]);
    assert.equal(blocks[1].query, b.query);
  });

  test('W6B5-C1 空格开头行对称互逆（CR 必改项回归：缩进/markdown 引用行）', () => {
    const b = {
      no: 5, at: '2026-12-27T06:00:00.000Z',
      query: '= 顶格等号\n 空格开头\n  双空格缩进\n [顶格中括号带空格]\n普通行',
      injected: '【你记得的事】\n = 引用行\n普通',
      hits: [{ id: 'm1', text: 'x' }],
      reply: 'x\n =x\n=x\n ok', // 首尾行不带前导空格（段聚合 trim 会剥段首尾空白，C2 已知边界归尾批）
    };
    const [got] = parseRecallLog(formatBlock(b));
    assert.equal(got.query, b.query);
    assert.equal(got.injected, b.injected);
    assert.equal(got.reply, b.reply);
  });
});

// ---------- 纯函数：computeMetrics B1~B6 ----------
describe('metrics.js computeMetrics', () => {
  const mem = (id, text, recordedAt = '2026-12-20T00:00:00.000Z') => ({ id, text, recordedAt, importance: 0.5 });
  const traces = [
    { at: '2026-12-27T12:00:00.000Z', query: '水缸', state: 'consumed', gate: { passed: true, score: 2 }, picked: ['m1'], rows: [{ id: 'm1', reason: 'picked' }, { id: 'm2', reason: 'weak' }] },
    { at: '2026-12-27T11:00:00.000Z', query: '闲聊', state: 'assembled', gate: { passed: false, score: 0.1 }, picked: [], rows: [] },
    { at: '2026-12-27T10:00:00.000Z', query: '暖灯', state: 'assembled', gate: { passed: true, score: 1 }, picked: ['m3'], rows: [{ id: 'm3', reason: 'picked' }] },
    { at: '2026-12-27T09:00:00.000Z', query: '坏trace', state: 'assembled', gate: { passed: true, score: 1 }, picked: null, rows: null }, // B2 缺失
  ];
  const blocks = [
    { no: 1, at: '2026-12-27T12:00:00.000Z', query: '水缸', injected: '【你记得的事】\n- 7 天前 水缸满', hits: [{ id: 'm1', text: '水缸满' }], reply: 'r' },
    { no: 2, at: '2026-12-27T11:00:00.000Z', query: '闲聊', injected: '', hits: [], reply: 'r' }, // 空注入轮不参与 B1
    { no: 3, at: '2026-12-27T10:00:00.000Z', query: '暖灯', injected: '【你记得的事】\n- 7 天前 不是这句', hits: [{ id: 'm3', text: '暖灯亮' }], reply: 'r' }, // trace 匹配但重构≠记录 → B1 mismatch
  ];
  const memById = (id) => ({ m1: mem('m1', '水缸满'), m3: mem('m3', '暖灯亮') })[id] ?? null;
  const render = (entries) => `【你记得的事】\n${entries.map((x) => `- 7 天前 ${x.m.text}`).join('\n')}`;

  test('B1 一致性：重构相等计数、缺库轮记 mismatch、空注入轮不参与', () => {
    // 块1：render(['m1']) === 注入全文 → 相等；块3：at=10:00 的 trace picked=null → entries=[]，重构≠记录 → mismatch
    const m = computeMetrics({ traces, blocks, memById, render });
    assert.equal(m.b1.total, 2);
    assert.equal(m.b1.match, 1);
    assert.ok(m.b1.mismatch.some((x) => x.no === 3));
  });

  test('B2/B3/B4：缺失计数、consumed 率、gate 拦截率', () => {
    const m = computeMetrics({ traces, blocks: [], memById, render });
    assert.deepEqual(m.b2, { total: 4, missing: 1 });
    assert.deepEqual(m.b3, { hitTraces: 2, consumed: 1, rate: 0.5 });
    assert.deepEqual(m.b4, { total: 4, blocked: 1, rate: 0.25 });
  });

  test('B5 落选分布 / B6 负载', () => {
    const m = computeMetrics({ traces, blocks, memById, render });
    assert.equal(m.b5.picked, 2);
    assert.equal(m.b5.weak, 1);
    assert.equal(m.b6.avgPicked, 1); // 两个命中轮各 1 条
    assert.equal(m.b6.injRounds, 2);
    assert.equal(m.b6.fullBudget, 0); // 短文本不打满
  });

  test('B6 预算打满判定（≥budget-50）与空样本 rate=null', () => {
    const long = 'x'.repeat(760);
    const m = computeMetrics({
      traces: [], blocks: [{ no: 1, at: 't', query: 'q', injected: long, hits: [], reply: 'r' }],
      memById: () => null, render: () => '',
    });
    assert.equal(m.b6.fullBudget, 1);
    assert.equal(m.b3.rate, null);
    assert.equal(m.b4.rate, null);
  });

  test('renderReport：含 B1~B6 标题与判据行，mismatch 明细带轮块号', () => {
    const m = computeMetrics({ traces, blocks, memById, render });
    m.generatedAt = '2026-12-27T12:00:00.000Z';
    const rpt = renderReport(m);
    for (const key of ['B1 注入一致性', 'B2 trace 完整性', 'B3 consumed 率', 'B4 gate 拦截率', 'B5 落选原因分布', 'B6 注入负载']) assert.ok(rpt.includes(key), key);
    assert.ok(rpt.includes('轮块 #3'));
    assert.ok(rpt.includes('先攒真机基线再定异常线'));
  });
});

// ---------- 插件级：recallDebug 开关与持久化 ----------
describe('recallDebug 开关', () => {
  test('缺省 false；setRecallDebug(true) 即时生效且写回 config.json（重启后仍开）', async () => {
    const { root, plugin } = rig();
    assert.equal(plugin.recallDebug, false);
    const r = plugin.setRecallDebug(true);
    assert.deepEqual(r, { ok: true, recallDebug: true });
    assert.equal(plugin.recallDebug, true);
    const cfg = JSON.parse(readFileSync(join(root, 'config.json'), 'utf8'));
    assert.equal(cfg.recallDebug, true);
    // 重启=重装配：读回 config.json 仍开
    const again = createPlugin({
      DATA_DIR: root, nowClock: () => new Date('2026-12-27T12:00:00'), tagSession: '维测',
      expander: async () => [], lexiconTexts: { freq: '', dict: '' },
    });
    assert.equal(again.recallDebug, true);
    // 关闭也写回
    assert.equal(again.setRecallDebug(false).ok, true);
    assert.equal(JSON.parse(readFileSync(join(root, 'config.json'), 'utf8')).recallDebug, false);
    rmSync(root, { recursive: true, force: true });
  });

  test('config.json 预置 recallDebug:true → 装配期即开启', () => {
    const root = mkdtempSync(join(tmpdir(), 'xj-debug-'));
    writeFileSync(join(root, 'config.json'), JSON.stringify({ recallDebug: true }));
    const plugin = createPlugin({
      DATA_DIR: root, nowClock: () => new Date('2026-12-27T12:00:00'), tagSession: '维测',
      expander: async () => [], lexiconTexts: { freq: '', dict: '' },
    });
    assert.equal(plugin.recallDebug, true);
    rmSync(root, { recursive: true, force: true });
  });

  test('坏 recallDebug 值 → fail-safe 回默认+configBootError 上报（2026-12-30 真机事故修订：不再装配期抛错）', () => {
    const root = mkdtempSync(join(tmpdir(), 'xj-debug-'));
    writeFileSync(join(root, 'config.json'), JSON.stringify({ recallDebug: 'yes' }));
    const plugin = createPlugin({
      DATA_DIR: root, nowClock: () => new Date('2026-12-27T12:00:00'), tagSession: '维测',
      expander: async () => [], lexiconTexts: { freq: '', dict: '' },
    });
    assert.equal(plugin.recallDebug, false, '回默认 recallDebug');
    assert.ok(plugin.configBootError !== '', 'configBootError 显式携带校验错误');
    plugin.dispose();
    rmSync(root, { recursive: true, force: true });
  });
});

// ---------- 插件级：轮块聚合闭环 ----------
describe('召回观测轮块（debugObserve + debugFlushReply）', () => {
  const seedAndObserve = async ({ debug }) => {
    const { root, plugin } = rig();
    if (debug) plugin.setRecallDebug(true);
    const tool = plugin.tools.find((t) => t.name === 'remember');
    await tool.handler({ text: '水缸的水温是 26 度' }); // 库里放一条「水缸」记忆
    // query=记忆原话 → 整句包含顶 0.85（不依赖说话尺样本），picked 非空
    const injected = plugin.recall.assembleContext('水缸的水温是 26 度');
    plugin.debugObserve({ query: '水缸的水温是 26 度', injected }); // 同 query 观测 → hits 从 trace 对上
    plugin.debugFlushReply({ reply: '水缸水温 26 度，一切正常' });
    return { root, plugin };
  };

  test('开启时：轮块落 logs/召回记录-<日期>.log，五要素齐', async () => {
    const { root } = await seedAndObserve({ debug: true });
    const file = join(root, 'logs', '召回记录-2026-12-27.log');
    assert.ok(existsSync(file), '轮块文件落 logs/ 且带日期');
    const [b] = parseRecallLog(readFileSync(file, 'utf8'));
    assert.equal(b.query, '水缸的水温是 26 度');
    assert.ok(b.injected.includes('水缸'));
    assert.equal(b.hits.length, 1);
    assert.ok(b.hits[0].text.includes('水缸'));
    assert.equal(b.reply, '水缸水温 26 度，一切正常');
    rmSync(root, { recursive: true, force: true });
  });

  test('关闭时：debugObserve 不记、debugFlushReply 不写', async () => {
    const { root } = await seedAndObserve({ debug: false });
    assert.equal(existsSync(join(root, 'logs', '召回记录-2026-12-27.log')), false);
    rmSync(root, { recursive: true, force: true });
  });

  test('空 reply（工具轮）保留待配对轮，下轮真 reply 才结算', async () => {
    const { root, plugin } = rig();
    plugin.setRecallDebug(true);
    plugin.debugObserve({ query: 'q1', injected: 'inj1' });
    plugin.debugFlushReply({ reply: '' }); // 工具轮
    assert.equal(existsSync(join(root, 'logs', '召回记录-2026-12-27.log')), false, '空 reply 不结算');
    plugin.debugFlushReply({ reply: '真回复' });
    const [b] = parseRecallLog(readFileSync(join(root, 'logs', '召回记录-2026-12-27.log'), 'utf8'));
    assert.equal(b.reply, '真回复');
    rmSync(root, { recursive: true, force: true });
  });

  test('W6B2-01（P1）：轮块 at 与 trace.at 同源（递增假时钟下 B1 配对仍成立）', async () => {
    let tick = 0;
    const { root, plugin } = rig({ nowClock: () => new Date(Date.UTC(2026, 11, 27, 12, 0, 0, tick++ * 7)) });
    plugin.setRecallDebug(true);
    const tool = plugin.tools.find((t) => t.name === 'remember');
    await tool.handler({ text: '水缸的水温是 26 度' });
    const injected = plugin.recall.assembleContext('水缸的水温是 26 度');
    plugin.debugObserve({ query: '水缸的水温是 26 度', injected }); // assembleContext 与 observe 各自取时钟 → 毫秒必不同
    plugin.debugFlushReply({ reply: '水缸水温 26 度' });
    const blocks = parseRecallLog(readFileSync(join(root, 'logs', '召回记录-2026-12-27.log'), 'utf8'));
    const trs = readFileSync(join(root, 'logs', 'traces.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const tr = trs.reverse().find((t) => t.query === '水缸的水温是 26 度');
    assert.equal(blocks[0].at, tr.at, '轮块 at 必须等于同轮 trace 的 at（B1 全等配对的前提）');
    const report = plugin.debugMetrics();
    assert.ok(report.ok);
    const md = readFileSync(join(root, 'logs', report.report), 'utf8');
    assert.ok(md.includes('一致'), `B1 应能配对上（不再恒零样本）：\n${md}`);
    rmSync(root, { recursive: true, force: true });
  });

  test('W6B2-02（P2）：双会话并发 pending 分槽互不覆盖', async () => {
    const { root, plugin } = rig();
    plugin.setRecallDebug(true);
    plugin.debugObserve({ query: '会话A的提问', injected: 'injA', session: 'sidA' });
    plugin.debugObserve({ query: '会话B的提问', injected: 'injB', session: 'sidB' }); // 单槽实现此处会覆盖 A
    plugin.debugFlushReply({ reply: 'A的回复', session: 'sidA' });
    plugin.debugFlushReply({ reply: 'B的回复', session: 'sidB' });
    const blocks = parseRecallLog(readFileSync(join(root, 'logs', '召回记录-2026-12-27.log'), 'utf8'));
    assert.equal(blocks.length, 2);
    const a = blocks.find((b) => b.query === '会话A的提问');
    const b = blocks.find((b) => b.query === '会话B的提问');
    assert.ok(a && b, '两块都在');
    assert.equal(a.reply, 'A的回复', 'A 的 reply 不被 B 覆盖');
    assert.equal(b.reply, 'B的回复');
    rmSync(root, { recursive: true, force: true });
  });
});

// ---------- 插件级：traces/diag 落 logs/ + 在线指标度量 ----------
describe('logs/ 集中与 debugMetrics', () => {
  test('traces.jsonl 落 logs/（根级不再产生）；markConsumed 修复后 state 可到 consumed', async () => {
    const { root, plugin } = rig();
    const tool = plugin.tools.find((t) => t.name === 'remember');
    await tool.handler({ text: '深海幽光的灯很暖' });
    plugin.recall.assembleContext('深海幽光的灯'); // 落一条 trace
    assert.ok(existsSync(join(root, 'logs', 'traces.jsonl')), 'traces 在 logs/ 下');
    assert.equal(existsSync(join(root, 'traces.jsonl')), false, '根级不再有光杆 traces.jsonl');
    // 回温：query=原话 + reply 重合 → consumed（宿主调用侧修复的回归）
    plugin.recall.markConsumed('深海幽光的灯', '对，深海幽光的灯一直亮着');
    const last = JSON.parse(readFileSync(join(root, 'logs', 'traces.jsonl'), 'utf8').split('\n').filter(Boolean).pop());
    assert.equal(last.state, 'consumed');
    rmSync(root, { recursive: true, force: true });
  });

  test('diag.log 落 logs/（根级不再产生）', () => {
    const { root, plugin } = rig();
    plugin.diag('维测自检');
    assert.ok(existsSync(join(root, 'logs', 'diag.log')));
    assert.equal(existsSync(join(root, 'diag.log')), false);
    rmSync(root, { recursive: true, force: true });
  });

  test('debugMetrics：出快照报表 logs/召回指标-<时间>.md，含轮数统计', async () => {
    const { root, plugin } = rig();
    plugin.setRecallDebug(true);
    plugin.debugObserve({ query: '水缸', injected: '【你记得的事】\n- 今天 水缸满' });
    plugin.debugFlushReply({ reply: '水缸满着' });
    const r = plugin.debugMetrics();
    assert.equal(r.ok, true);
    assert.equal(r.rounds, 1);
    const rptPath = join(root, 'logs', r.report);
    assert.ok(existsSync(rptPath), '报表落 logs/');
    const rpt = readFileSync(rptPath, 'utf8');
    assert.ok(rpt.includes('B1 注入一致性'));
    assert.ok(rpt.includes('B6 注入负载'));
    rmSync(root, { recursive: true, force: true });
  });

  test('web 路由：GET/POST /debug/recall 与 POST /debug/metrics（headers 校验同款）', () => {
    const { root, plugin } = rig();
    const get = (m, p, b = {}) => plugin.web.handle(m, p, b, {});
    assert.equal(get('GET', '/debug/recall').enabled, false);
    assert.equal(get('POST', '/debug/recall', { enabled: true }).enabled, true);
    assert.equal(plugin.recallDebug, true); // 状态真切换
    // W6B4b 诊断回显：POST 响应带 received（body 投影形状），真机排障用（此后状态已切回 false）
    assert.deepEqual(get('POST', '/debug/recall', { enabled: false }).received, { hasEnabled: true, type: 'boolean', value: false });
    const mr = get('POST', '/debug/metrics');
    assert.equal(mr.ok, true);
    assert.ok(String(mr.report).startsWith('召回指标-'));
    assert.throws(() => get('GET', '/debug/none'), /未知道路由/);
    rmSync(root, { recursive: true, force: true });
  });
});
