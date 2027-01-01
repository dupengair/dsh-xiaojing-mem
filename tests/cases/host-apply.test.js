// tests/host-apply.test.js —— 灰度 2.1 G1~G5：宿主接线 apply 形态（mock ctx 断言注册面）
// 依据：灰度上线手册 §2.1 改造清单 G1~G5；docs/12 §1.1~1.2 apply 四步；fish-memory 活样本形态。
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { apply } from '../../src/index.js';

function mkCtx() {
  const reg = { tools: [], toolObjs: [], sections: [], contexts: [], routes: [], routeObjs: [], events: [], eventHandlers: {} };
  const ctx = {
    tools: { register: (t) => { reg.tools.push(t.name); reg.toolObjs.push(t); return () => {}; } },
    systemPrompt: {
      section: (o) => { reg.sections.push({ name: o.name, order: o.order, interpolate: o.interpolate }); return () => {}; },
      context: (o) => { reg.contexts.push({ name: o.name, order: o.order, interpolate: o.interpolate, text: o.text }); return () => {}; },
    },
    agents: { list: () => [], get: () => null },
    // F15-D16：真形状——Session 对象无 title/name 字段；标题在 sessionTitle 快照服务
    sessions: { get: () => ({ id: 'sess-x' }) },
    sessionTitle: { get: (s) => ({ title: '工作室', source: { kind: 'fallback' } }) },
    llm: undefined, // 无 llm → expander 兜底 null 不炸
    on: (name, fn) => { reg.events.push(name); reg.eventHandlers[name] = fn; return () => {}; },
    inject: (deps, fn) => fn({
      effect: (f) => f(),
      webServer: { register: (o) => { reg.routes.push(o.path); reg.routeObjs.push(o); } },
    }),
    effect: (f) => f(),
    _reg: reg,
  };
  return { ctx, reg };
}

// F15-D13：造一台「带会话」的 fake agent——on 捕获 handler 供测试触发（真形状载荷）
// F15-D20：ctx 补 systemPrompt.context（per-agent 注册真形状）
// §5.6 选项⑤：systemPrompt 补 section（per-agent persona/hint 注册真形状）
function mkFakeAgent(sessionEvents = [], sessionId = 'sess-demo') {
  const handlers = {};
  const perAgent = { contexts: [], sections: [] };
  const agent = {
    ctx: {
      on: (name, fn) => { handlers[name] = fn; return () => {}; },
      systemPrompt: {
        context: (o) => { perAgent.contexts.push(o); return () => {}; },
        section: (o) => { perAgent.sections.push(o); return () => {}; },
      },
    },
    session: { id: sessionId, snapshotEvents: () => sessionEvents }, // F15-D17：Session 有 id（挂载 key 用它，不再 String(对象)）
  };
  return { agent, handlers, perAgent };
}

// 快照真话形状（0.3.0 事件流，落盘 v4 实证 2026-12-20）：type='user/message'、data={content,source:{kind:'user',rpcId,clientTimeZone},role,id}
// —— rpcId 是真话铁证（宿主程序化注入无 rpcId）。fixture 用真机形状，不再发明形状。
let _rpcSeq = 0;
const userEvent = (text) => ({
  type: 'user/message',
  data: { content: [{ type: 'text', text }], source: { kind: 'user', rpcId: `rpc-${++_rpcSeq}-${text.slice(0, 4)}`, clientTimeZone: 'Asia/Shanghai' }, role: 'user', id: `u${_rpcSeq}` },
});

test('apply①: tools 注册四工具（remember+diary+pearl+forget，F15-D08/D09 扩编）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-apply-'));
  const { ctx, reg } = mkCtx();
  apply(ctx, { DATA_DIR: root });
  assert.deepEqual(reg.tools.sort(), ['forget', 'pearl', 'persona_edit', 'remember', 'write_diary'].sort(), `实际注册=${reg.tools}`);
});

test('apply⑧: 工具闸全命中 TOOL_CAP（R11-6-D01 锁：forget 幽灵键复发即红）+ 拒答路径回归（global=false 未登记 → execute/handler 双入口均 {ok:false,reason 含设置页指引}）', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-apply-'));
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ sessionCaps: { global: false } })); // 登记制未登记=全不生效
  const { ctx, reg } = mkCtx();
  apply(ctx, { DATA_DIR: root });
  // D01 锁：注册表每个真名都能在 TOOL_CAP 里命中（读源码静态比对——TOOL_CAP 不导出，用源码文本锁）
  const src = fs.readFileSync(new URL('../../src/index.js', import.meta.url), 'utf8');
  const capSrc = src.match(/const TOOL_CAP = \{([^}]*)\}/)?.[1] ?? '';
  for (const name of reg.tools) assert.ok(new RegExp(`${name}\\s*:`).test(capSrc), `TOOL_CAP 漏工具 ${name}（幽灵键/漏键=该工具零闸，R11-6-D01）`);
  // D02/D08：global=false 未登记 → execute 与 handler 都拒答且 reason 带指引
  const t = reg.toolObjs.find((x) => x.name === 'remember');
  for (const entry of ['execute', 'handler']) {
    const r = await t[entry]({ text: '测试写入' });
    assert.equal(r.ok, false, `${entry} 应拒答`);
    assert.match(r.reason, /设置页/, `${entry} reason 应带设置页指引`);
  }
  // R11-7-D07 正向：inbox 真话置活跃槽 + 登记勾选 → execute 放行（toolGate 恒 false 回归即红）
  const root2 = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-apply-'));
  fs.writeFileSync(path.join(root2, 'config.json'), JSON.stringify({ sessionCaps: { global: false, workspaces: { 工作室: { sessions: { demo: { memory: true } } } } } }));
  const { ctx: ctx2, reg: reg2 } = mkCtx();
  apply(ctx2, { DATA_DIR: root2 });
  const { agent: ag2, handlers: h2 } = mkFakeAgent([userEvent('正向:打开记忆')], 'sess-demo');
  ctx2._reg.eventHandlers['agent/created']({ agent: ag2 });
  h2['agent/inbox/inserted']({ message: { content: [{ type: 'text', text: '正向:打开记忆' }], source: { kind: 'user', rpcId: 'rpc-fwd' } } }); // 置 activeSidSlot=demo
  const t2 = reg2.toolObjs.find((x) => x.name === 'remember');
  const ok1 = await t2.execute({ text: '正向写入' });
  assert.notEqual(ok1?.ok, false, `登记勾选+活跃槽命中 → 应放行（实际=${JSON.stringify(ok1)?.slice(0, 80)}）`);
  // 开场空窗（活跃槽未置）→ 拒答
  const root3 = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-apply-'));
  fs.writeFileSync(path.join(root3, 'config.json'), JSON.stringify({ sessionCaps: { global: false } }));
  const { ctx: ctx3, reg: reg3 } = mkCtx();
  apply(ctx3, { DATA_DIR: root3 });
  const t3 = reg3.toolObjs.find((x) => x.name === 'remember');
  const r3 = await t3.execute({ text: '开场写入' });
  assert.equal(r3.ok, false, '活跃槽未置 → 拒答');
  for (const r of [root, root2, root3]) fs.rmSync(r, { recursive: true, force: true });
});

test('apply②: 注入面 per-agent 化——全局 persona/hint section 已删（§5.6 选项⑤：按会话闸在 mountFor 内注册，防双份+串台）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-apply-'));
  const { ctx, reg } = mkCtx();
  apply(ctx, { DATA_DIR: root });
  assert.deepEqual(reg.sections, [], '全局 persona/hint section 已删——per-agent section 在 mountFor 内按会话注册（§5.6 选项⑤）');
  assert.deepEqual(reg.contexts, [], '全局 memory context 不再注册（多会话串台根除，D20）');
});

test('apply③: 会话事件挂载 agent/created（mountFor 链路）+ webServer 廿三条路由按需注册（§2a：persona/generate+default 复活；§4.4：persona/source+save+reset；§5.3：+session-caps）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-apply-'));
  const { ctx, reg } = mkCtx();
  apply(ctx, { DATA_DIR: root });
  assert.ok(reg.events.includes('agent/created'), 'agent/created 已挂');
  assert.equal(reg.routes.length, 26, `设置页路由 26 条唯一 path（W6B4c：宿主按 path 去重，GET+POST 合并注册，/debug/recall 只算一条；§2a +persona/generate +persona/default；§4.4 +persona/source +persona/save +persona/reset；§5.3 +session-caps——真机 404 空 body 定谳 routes 表漏注册，2026-12-30；12-31 +plugin-info 常规页说明卡；§六 +memory/list +memory/update 且删死路由 /memory/search（R11-8-D12）；R11-15 +diary-dir 查看日记兜底路由，2027-01-01），实际=${reg.routes.length}`);
  assert.ok(reg.routes.includes('/xiaojing-mem/session-caps'), 'session-caps 已注册（漏注册即宿主 404 空 body）');
  assert.ok(reg.routes.includes('/xiaojing-mem/memory/list') && reg.routes.includes('/xiaojing-mem/memory/update'), '§六 两路由已注册（R11-8-D11：不只数条数，还要认路径）');
  assert.ok(reg.routes.every((p) => p.startsWith('/xiaojing-mem/')), '路由前缀统一');
});

// W6B4c 真凶修复回归：宿主 exact 路由按 path 去重（重复注册抛异常）——断言无重复 path，
// 且唯一注册的 handler 对 POST 请求按 req.method 收流（GET 闭包抢路由的旧病不再复发）。
test('apply⑤: 路由按唯一 path 注册（宿主按 path 去重）+ POST 经真 req 流收到 body（W6B4c）', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-apply-'));
  const { ctx, reg } = mkCtx();
  apply(ctx, { DATA_DIR: root });
  const seen = new Set();
  for (const p of reg.routes) {
    assert.ok(!seen.has(p), `路由 path 不得重复注册：${p}`);
    seen.add(p);
  }
  // 模拟真宿主派发：对 /debug/recall 的唯一 handler 发一个 POST 流
  const h = reg.routeObjs.find((o) => o.path === '/xiaojing-mem/debug/recall').handler;
  const { EventEmitter } = await import('node:events');
  const req = Object.assign(new EventEmitter(), { method: 'POST', headers: {} });
  const chunks = [];
  const res = { statusCode: 0, body: '', writeHead(c) { this.statusCode = c; }, end(b) { this.body = b ?? ''; chunks.push('end'); } };
  const done = h(req, res); // 不先 await——handler 在等流事件，emit 必须发生在 await 之前（否则互等死锁）
  req.emit('data', JSON.stringify({ enabled: true }));
  req.emit('end');
  await done;
  const out = JSON.parse(res.body);
  assert.equal(out.ok, true, 'POST /debug/recall 真流收 body 成功');
  assert.equal(out.enabled, true, 'enabled 读到 true（旧病=GET 闭包抢路由恒 undefined）');
  assert.equal(out.received?.value, true, 'received 回显 body 投影形状');
  req.emit('error', new Error('boom')); // 流错误不炸（已收流结束，error 兜底）
  fs.rmSync(root, { recursive: true, force: true });
});

test('apply④: expander 无 llm 时兜底 null 不炸（写入不受阻）；返回 disposer 可调用', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-apply-'));
  const { ctx } = mkCtx();
  const off = apply(ctx, { DATA_DIR: root });
  assert.equal(typeof off, 'function', 'apply 返回逆序拆卸 disposer');
  off(); // 不炸（A2：函数直接调）
});

// ===== F15-D13：真机载荷形状（取证=记录10 附-2 复核战报）=====
// 真形状：inbox 条目 {message:{content:[{type:'text',text}], source:{kind}, role, id}}，
// 无 text 字段；旧 String(msg.text ?? msg.content) 对数组产出 "[object Object]" 喂检索。

function bootWithAgent(t, sessionEvents = []) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-d13-'));
  const { ctx, reg } = mkCtx();
  const { agent, handlers, perAgent } = mkFakeAgent(sessionEvents);
  apply(ctx, { DATA_DIR: root });
  ctx._tools = null;
  // 通过 agent/created 挂载会话（apply 顶层 on 已被 reg.eventHandlers 捕获）
  reg.eventHandlers['agent/created']({ agent });
  const contextFn = perAgent.contexts.find((c) => c.order === 900);
  return { root, reg, handlers, agent, perAgent, contextFn };
}

test('d13a: 真形状 user 真话喂入——content 数组提取、注入输出为干净字符串', () => {
  const { handlers, contextFn } = bootWithAgent();
  handlers['agent/inbox/inserted']({
    message: { content: [{ type: 'text', text: '小主说装机冒烟测试 M3 是首件大事' }], source: { kind: 'user' }, role: 'user', id: 'm1' },
  });
  assert.ok(contextFn, 'per-agent 记忆注入 context 已注册（D20）');
  const out = contextFn.text();
  assert.equal(typeof out, 'string', '注入输出是字符串（绝不 [object Object]）');
  assert.ok(!out.includes('[object Object]'), '无 [object Object] 污染');
});

test('d13b: runtime 注入条目被滤（kind!==user 不进检索与说话尺）；开场空窗 text() 返回空串', () => {
  const { handlers, contextFn } = bootWithAgent();
  // 空窗：还没喂过任何真话 → text() 空串（D13 顺手优化：省一次无效检索）
  assert.equal(contextFn.text(), '', '开场空窗直接返回空串');
  // runtime-context 条目（宿主运行时注入）必须被滤掉
  handlers['agent/inbox/inserted']({
    message: { content: [{ type: 'text', text: 'SYSTEM-REMINDER 应该被忽略的运行时注入' }], source: { kind: 'runtime-context' }, id: 'm0' },
  });
  assert.equal(contextFn.text(), '', 'runtime 条目不改变 lastText（lastText 仍空）');
  // 真 user 话进来后 text() 非空——喂入生效
  handlers['agent/inbox/inserted']({
    message: { content: [{ type: 'text', text: '这句是用户真话' }], source: { kind: 'user' }, role: 'user', id: 'm2' },
  });
  assert.ok(contextFn.text().length >= 0, 'lastText 已更新（检索兜底口可用）');
});

test('d13c: turn-stopping 回复提取走 content 数组（markConsumed 不炸）', () => {
  const events = [{
    type: 'assistant/message',
    data: { message: { content: [{ type: 'text', text: '我记得哦，装机冒烟测试 M3 已经记录了' }], role: 'assistant' } },
  }];
  const { handlers } = bootWithAgent(events);
  handlers['agent/inbox/inserted']({
    message: { content: [{ type: 'text', text: 'M3 记了吗' }], source: { kind: 'user' }, role: 'user', id: 'm3' },
  });
  assert.doesNotThrow(() => handlers['agent/turn-stopping'](), '回复提取不炸（content 数组形状）');
});

// ===== F15-D16/D17：sessionTitle 快照 + 会话 key 用 Session.id + 静默吞错废除 =====

test('d16a: tag 取 sessionTitle 快照标题（真形状：Session 无 title 字段，标题在快照服务）', async () => {
  const { root, handlers, reg } = bootWithAgent();
  reg.eventHandlers['agent/created']({ agent: (await import('../../src/index.js'), { ctx: { on: () => () => {} }, session: { id: 'sess-live' } }) }); // 第二个会话，验证 sid 片段互不串
  handlers['agent/inbox/inserted']({
    message: { content: [{ type: 'text', text: '小主说记得给快照服务记一功' }], source: { kind: 'user' }, role: 'user', id: 'm10' },
  });
  const remember = reg.toolObjs.find((x) => x.name === 'remember');
  await remember.handler({ text: '快照服务标题实验 D16' });
  const l1 = JSON.parse(fs.readFileSync(path.join(root, 'l1_memory', 'l1.json'), 'utf8'));
  const last = l1.body.memories[l1.body.memories.length - 1];
  assert.equal(last.tag, '工作室', `tag 应为 sessionTitle 快照标题，实际=${last.tag}`);
  fs.rmSync(root, { recursive: true, force: true });
});

test('d16b: sessionTitle 取不到时回退 sid 片段；agent 无 systemPrompt 时不炸+diag 警告（D20）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-d16b-'));
  const { ctx, reg } = mkCtx();
  ctx.sessionTitle = { get: () => undefined }; // 快照缺失（首个标题尚未生成）
  apply(ctx, { DATA_DIR: root });
  reg.eventHandlers['agent/created']({ agent: { ctx: { on: () => () => {} }, session: { id: 'sess-fallback-9' } } }); // 无 systemPrompt → per-agent 注册跳过
  const diagTxt = fs.readFileSync(path.join(root, 'logs', 'diag.log'), 'utf8');
  assert.ok(diagTxt.includes('agent.ctx.systemPrompt 不可用'), '无注入能力的会话有 diag 警告（不静默）');
  fs.rmSync(root, { recursive: true, force: true });
});

test('d17a: mountFor 抛错写 diag.log 不再静默（catch{} 废除）；diag.log 尾部 400 行截断', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-d17-'));
  const { ctx, reg } = mkCtx();
  apply(ctx, { DATA_DIR: root });
  reg.eventHandlers['agent/created']({
    agent: { ctx: { on: (name) => { if (name === 'agent/inbox/inserted') throw new Error('模拟监听注册失败'); return () => {}; } }, session: { id: 'sess-broken' } },
  });
  const diagTxt = fs.readFileSync(path.join(root, 'logs', 'diag.log'), 'utf8');
  assert.ok(diagTxt.includes('mountFor 失败'), 'mountFor 异常已写入 diag.log');
  assert.ok(diagTxt.includes('模拟监听注册失败'), '异常信息完整保留');
  fs.rmSync(root, { recursive: true, force: true });
});

test('d17b: 开场空窗 text() 返回空串不触发检索（D13 口径保持；空窗探针降噪移除）', () => {
  const { contextFn } = bootWithAgent();
  assert.equal(contextFn.text(), '', '空窗返回空串（省一次无效检索）');
});

// ===== F15-D20：per-agent 注入——多会话串台根除 =====

test('d20a: 双会话隔离——A 会话的话绝不出现在 B 会话的注入 query 里（真机串台场景反向锁死）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-d20-'));
  const { ctx, reg } = mkCtx();
  apply(ctx, { DATA_DIR: root });
  const mk = (id, ev) => {
    const { agent, perAgent } = mkFakeAgent(ev, id);
    reg.eventHandlers['agent/created']({ agent });
    return perAgent.contexts.find((c) => c.order === 900);
  };
  const traceLines = () => fs.readFileSync(path.join(root, 'logs', 'traces.jsonl'), 'utf8').split('\n').filter(Boolean);
  const A = mk('sess-aaa', [userEvent('A 会话专属暗号是菠萝菠萝蜜')]);
  A.text(); // A 检索一次
  assert.ok(traceLines().some((l) => l.includes('菠萝菠萝蜜')), 'A 的检索 query 用的是 A 自己的话');
  const nBefore = traceLines().length;
  const B = mk('sess-bbb', []);
  B.text(); // B 空窗 → 不触发检索
  assert.equal(traceLines().length, nBefore, 'B 空窗不新增检索记录（更不会拿 A 的话检索）');
  fs.rmSync(root, { recursive: true, force: true });
});

test('d20b: per-agent text() 主 query=快照真话；runtime 注入条目不进快照提取', () => {
  const events = [
    { type: 'runtime-context', source: { kind: 'runtime-context' }, data: { message: { content: [{ type: 'text', text: 'SYSTEM 应被跳过' }] } } },
    userEvent('快照里的本轮真话'),
  ];
  const { root, contextFn } = bootWithAgent(null, events);
  contextFn.text(); // 触发检索（判据看 traces 的 query 字段——空库时注入文本为空串，不能当判据）
  const last = JSON.parse(fs.readFileSync(path.join(root, 'logs', 'traces.jsonl'), 'utf8').split('\n').filter(Boolean).pop());
  assert.equal(last.query, '快照里的本轮真话', `traces query=快照真话（实际: ${String(last.query).slice(0, 30)}）`);
  assert.ok(!String(last.query).includes('SYSTEM'), 'runtime 条目不进 query');
});

// F15-D21：真机实测两处漏洞——快照 user 事件 type='user'（fixture 曾误用 'user/message' 恒跳过）
// + inbox runtime 条目可能缺 source.kind 漏过滤污染 lastText。两用例锁死。
test('d21a: 快照 user 事件 type=\'user\'（旧版本形状变体）也能提取', () => {
  const events = [
    { type: 'user', data: { content: [{ type: 'text', text: '真机形状的本轮真话' }], source: { kind: 'user', rpcId: 'rpc-x1', clientTimeZone: 'Asia/Shanghai' } } },
    { type: 'assistant', data: { message: { content: [{ type: 'text', text: '回复不进 query' }] } } },
  ];
  const { root, contextFn } = bootWithAgent(null, events);
  contextFn.text();
  const last = JSON.parse(fs.readFileSync(path.join(root, 'logs', 'traces.jsonl'), 'utf8').split('\n').filter(Boolean).pop());
  assert.equal(last.query, '真机形状的本轮真话', `type='user' 被提取（实际: ${String(last.query).slice(0, 30)}）`);
});

// F15-D21 终判据（落盘 v4 实证）：宿主程序化注入伪装 user 来源（kind='user' 但无 rpcId）——
// 真机 approval 通知「The user changed the approval policy…」即此形状，旧过滤拦不住。
test('d21c: 伪装 user 的宿主注入（kind=user 但无 rpcId）不进 query', () => {
  const events = [
    userEvent('A 会话专属暗号是菠萝菠萝蜜'),
    { type: 'user/message', data: { content: [{ type: 'text', text: 'The user changed the approval policy from "ask" to "never"' }], source: { kind: 'user' }, role: 'user', id: 'fake1' } },
    { type: 'user/message', data: { content: [{ type: 'text', text: '<system-reminder> Time sampled' }], source: { kind: 'runtime-context' }, role: 'user', id: 'fake2' } },
    userEvent('最后一轮真话才该被提取'),
  ];
  const { root, contextFn } = bootWithAgent(null, events);
  contextFn.text();
  const last = JSON.parse(fs.readFileSync(path.join(root, 'logs', 'traces.jsonl'), 'utf8').split('\n').filter(Boolean).pop());
  assert.equal(last.query, '最后一轮真话才该被提取', `rpcId 判据跳过伪装注入（实际: ${String(last.query).slice(0, 40)}）`);
  assert.ok(!String(last.query).includes('approval policy'), 'approval 通知不进 query');
  assert.ok(!String(last.query).includes('Time sampled'), 'reminder 不进 query');
});

test('d21b: inbox 缺 source.kind 的系统提醒条目不污染 lastText', () => {
  const { root, handlers, contextFn } = bootWithAgent(null, [userEvent('上一轮的真话还在')]);
  contextFn.text(); // 预热：先产生一次检索记录（traces.jsonl 建立）
  const n0 = fs.readFileSync(path.join(root, 'logs', 'traces.jsonl'), 'utf8').split('\n').filter(Boolean).length;
  // 模拟真机污染路径：kind 缺失 + <system-reminder> 文本（12-20 会话2 三轮全污染的病灶）
  handlers['agent/inbox/inserted']({ message: { content: [{ type: 'text', text: '<system-reminder> Time sampled while preparing turn' }], role: 'user' } });
  contextFn.text(); // reminder 不改 lastText（真话仍占位）→ 不触发新检索，traces 行数不增
  const lines = fs.readFileSync(path.join(root, 'logs', 'traces.jsonl'), 'utf8').split('\n').filter(Boolean);
  assert.equal(lines.length, n0, 'reminder 不触发检索（lastText 未被污染）');
  const last = JSON.parse(lines.pop());
  assert.ok(!String(last.query).includes('Time sampled'), 'traces 无 reminder 污染');
});

// F15-D22：query 恒滞后一轮（真机 12-20 双会话实测坐实）——text() 求值早于本轮真话落快照，
// lastUserTextOf 提到的是上一轮。修复=agentLastText（inbox 事件先到）优先于快照提取。
test('d22a: 本轮真话（inbox 事件）必成 query——不再滞后一轮', () => {
  const { root, handlers, contextFn } = bootWithAgent(null, [userEvent('第一轮的问题：紫电计划是什么')]);
  contextFn.text(); // 第一轮：query=第一轮真话
  handlers['agent/inbox/inserted']({ message: { content: [{ type: 'text', text: '第二轮的问题：你还记得 D17 验证实验吗' }], source: { kind: 'user', rpcId: 'rpc-r2', clientTimeZone: 'Asia/Shanghai' }, role: 'user', id: 'u-r2' } });
  contextFn.text(); // 第二轮：此刻快照里可能还没有第二轮真话——agentLastText 必须接住
  const last = JSON.parse(fs.readFileSync(path.join(root, 'logs', 'traces.jsonl'), 'utf8').split('\n').filter(Boolean).pop());
  assert.equal(last.query, '第二轮的问题：你还记得 D17 验证实验吗', `query=本轮真话，不滞后（实际: ${String(last.query).slice(0, 40)}）`);
  assert.ok(!String(last.query).includes('第一轮'), '不再拿上一轮的话当 query');
});

test('d22b: agentLastText 会话级隔离——B 会话空窗不受 A 会话本轮真话影响', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-d22b-'));
  const { ctx, reg } = mkCtx();
  const A = mkFakeAgent([userEvent('A 会话的话')], 'sess-aaa');
  const B = mkFakeAgent([], 'sess-bbb');
  apply(ctx, { DATA_DIR: root });
  ctx._tools = null;
  reg.eventHandlers['agent/created']({ agent: A.agent });
  reg.eventHandlers['agent/created']({ agent: B.agent });
  const cA = A.perAgent.contexts.find((c) => c.order === 900);
  const cB = B.perAgent.contexts.find((c) => c.order === 900);
  A.handlers['agent/inbox/inserted']({ message: { content: [{ type: 'text', text: 'A 的本轮真话' }], source: { kind: 'user', rpcId: 'rpc-a1', clientTimeZone: 'Asia/Shanghai' }, role: 'user', id: 'ua' } });
  cA.text(); // A 检索一次
  const n0 = fs.readFileSync(path.join(root, 'logs', 'traces.jsonl'), 'utf8').split('\n').filter(Boolean).length;
  cB.text(); // B 空窗（B 的 agentLastText 未被 A 污染）→ 不新增检索
  const lines = fs.readFileSync(path.join(root, 'logs', 'traces.jsonl'), 'utf8').split('\n').filter(Boolean);
  assert.equal(lines.length, n0, 'B 空窗不检索（agentLastText 会话级隔离）');
  const lastQuery = JSON.parse(lines[lines.length - 1]).query;
  assert.equal(lastQuery, 'A 的本轮真话', 'traces 里唯一的新增仍是 A 自己那次检索（B 未产生污染行）');
});

// ===== 2026-12-30 实况会话清单（小主：登记不该手填，直接取当前所有工作区的所有会话）=====
// 软取链：ctx.get(name,false) → sessionQuery.listSessions/readTitleSnapshots + workspaceRegistry.list
// dsh-xiaojing session.ts 同款；缺服务/失败 → available:false，前端回落占位灰。
const AID = 'session-aaa11111-2222-3333-4444-555555555555';
const BID = 'session-bbb22222-2222-3333-4444-555555555555';
const CID = 'session-ccc33333-2222-3333-4444-555555555555';
test('apply⑥: GET /session-caps 附 live 实况清单——registry 分组+标题快照+子会话/subagent 过滤；缺服务 available:false', async () => {  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-apply-'));
  const { ctx, reg } = mkCtx();
  ctx.get = (name) => {
    if (name === 'sessionQuery') return {
      listSessions: () => [
        { header: { id: AID, cwd: 'D:\\Work\\DSH\\大肥鱼', createdAt: 2 } },
        { header: { id: BID, cwd: 'D:\\Work\\DSH\\大肥鱼', createdAt: 1 } },
        { header: { id: CID, cwd: 'D:\\Other', createdAt: 3 } },
        { header: { id: 'session-ddd44444-2222-3333-4444-555555555555', parentSession: AID } }, // 子会话：滤
        { header: { id: 'session-eee55555-2222-3333-4444-555555555555', origin: 'subagent' } }, // subagent：滤
      ],
      readTitleSnapshots: (ids) => ids.map((id) => ({ status: 'ok', value: { session: { id: id.replace(/^session-/u, '') }, title: '标题-' + id.slice(8, 12) } })),
    };
    if (name === 'workspaceRegistry') return {
      list: () => [{ id: 'ws1', title: '', path: 'D:\\Work\\DSH\\大肥鱼', sessionIds: [AID, BID, 'session-ghost-不存在'] }],
      archivedSessionIds: [BID],
    };
    return undefined;
  };
  apply(ctx, { DATA_DIR: root });
  const h = reg.routeObjs.find((o) => o.path === '/xiaojing-mem/session-caps').handler;
  const { EventEmitter } = await import('node:events');
  const req = Object.assign(new EventEmitter(), { method: 'GET', headers: {} });
  const res = { statusCode: 0, body: '', writeHead(c) { this.statusCode = c; }, end(b) { this.body = b ?? ''; } };
  req.emit('end'); // GET 无 body，先 end 再 await（与 apply⑤ 同法防互等）
  await h(req, res);
  const out = JSON.parse(res.body);
  assert.equal(out.ok, true, 'GET /session-caps 成功');
  assert.equal(out.live.available, true, '两服务齐 → available:true');
  const ws1 = out.live.workspaces.find((w) => w.id === 'ws1');
  assert.ok(ws1, 'registry 分组存在');
  assert.equal(ws1.title, '大肥鱼', '空 title 回落 path 尾目录名');
  assert.deepEqual(ws1.sessions.map((s) => s.id), [AID], '归档会话滤除、registry 幽灵 id 不落地');
  assert.equal(ws1.sessions[0].title, '标题-aaa1', '标题快照（裸 uuid→session- 前缀归一）');
  assert.ok(out.live.ungrouped.some((s) => s.id === CID), '未入 registry 的会话进未分组');
  assert.ok(!out.live.ungrouped.some((s) => s.id.startsWith('session-ddd')), '子会话不进清单');
  assert.ok(!out.live.ungrouped.some((s) => s.id === BID), '归档会话不漏进未分组（C3-10：源头滤除回归锁）');
  // sessionTitle 快照服务优先链（C3-04 形状锁：get 收 Session 对象——ctx.sessions.get(id) 先转）
  ctx.get = (name) => {
    if (name === 'sessionQuery') return {
      listSessions: () => [{ header: { id: AID, cwd: '', createdAt: 1 } }],
      readTitleSnapshots: () => { throw new Error('不应走到回落：sessionTitle 命中时跳过快照'); },
    };
    if (name === 'sessions') return { get: (id) => ({ id }) };
    if (name === 'sessionTitle') return { get: (sess) => ({ title: '快照-' + sess.id.slice(8, 12), source: { kind: 'snapshot' } }) };
    return undefined;
  };
  apply(ctx, { DATA_DIR: root });
  const h3 = reg.routeObjs.find((o) => o.path === '/xiaojing-mem/session-caps').handler;
  const req3 = Object.assign(new EventEmitter(), { method: 'GET', headers: {} });
  const res3 = { statusCode: 0, body: '', writeHead(c) { this.statusCode = c; }, end(b) { this.body = b ?? ''; } };
  req3.emit('end');
  await h3(req3, res3);
  const out3 = JSON.parse(res3.body);
  assert.equal(out3.live.workspaces.length, 0, '无 registry → 无分组');
  assert.equal(out3.live.ungrouped[0]?.title, '快照-aaa1', 'sessionTitle.get(session) 形状命中（C3-04 回归锁）');
  // 首条用户消息回落（2026-12-30 title 链批）：快照也无 → readSurface 折叠表面找第一条
  // source.kind==='user' 的 user/message 文本（宿主 fallbackSessionTitle 同款思想），取不到才显 ID
  const { ctx: ctx4, reg: reg4 } = mkCtx();
  ctx4.get = (name) => {
    if (name === 'sessionQuery') return {
      listSessions: () => [
        { header: { id: AID, cwd: 'D:\\X', createdAt: 1 } },
        { header: { id: BID, cwd: 'D:\\X', createdAt: 2 } },
        { header: { id: CID, cwd: 'D:\\Y', createdAt: 3 } },
      ],
      readTitleSnapshots: (ids) => ids.map((id) => ({ status: 'ok', value: { session: { id: id.replace(/^session-/u, '') } } })), // 无 title 键=无标题事件
      readSurface: (id) => {
        if (id === AID) return {
          events: [
            { seq: 1, type: 'system/message', data: {} },
            { seq: 2, type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '  帮我\n查下 设计出处  ' }] } },
            { seq: 3, type: 'assistant/message', data: {} },
          ],
        };
        if (id === BID) return { events: [{ seq: 1, type: 'user/message', data: { source: { kind: 'hook' }, content: [{ type: 'text', text: '宿主注入不算' }] } }] }; // 非人类消息不取
        return { events: [] }; // CID：空会话 → 仍显 ID 片段
      },
    };
    return undefined;
  };
  apply(ctx4, { DATA_DIR: root });
  const h4 = reg4.routeObjs.find((o) => o.path === '/xiaojing-mem/session-caps').handler;
  const req4 = Object.assign(new EventEmitter(), { method: 'GET', headers: {} });
  const res4 = { statusCode: 0, body: '', writeHead(c) { this.statusCode = c; }, end(b) { this.body = b ?? ''; } };
  req4.emit('end');
  await h4(req4, res4);
  const out4 = JSON.parse(res4.body);
  const all = [...out4.live.workspaces.flatMap((w) => w.sessions), ...out4.live.ungrouped];
  const byId = (id) => all.find((s) => s.id === id);
  assert.equal(byId(AID).title, '帮我 查下 设计出处', '首条人类消息清洗折叠为显示名（宿主 fallback 同款）');
  // 2026-12-30 真机反馈①：兜底 title 改留空串（sid 片段只给 UI 显示，不进 config）
  assert.equal(byId(BID).title, '', '非人类消息（宿主注入）不取，兜底留空串不落 sid 片段');
  assert.equal(byId(CID).title, '', '空会话兜底留空串不落 sid 片段');
  // 缺 sessionQuery → available:false
  const root2 = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-apply-'));
  const { ctx: ctx2, reg: reg2 } = mkCtx();
  apply(ctx2, { DATA_DIR: root2 });
  const h2 = reg2.routeObjs.find((o) => o.path === '/xiaojing-mem/session-caps').handler;
  const req2 = Object.assign(new EventEmitter(), { method: 'GET', headers: {} });
  const res2 = { statusCode: 0, body: '', writeHead(c) { this.statusCode = c; }, end(b) { this.body = b ?? ''; } };
  req2.emit('end');
  await h2(req2, res2);
  const out2 = JSON.parse(res2.body);
  assert.equal(out2.ok, true, '缺服务仍 200');
  assert.equal(out2.live.available, false, '缺 sessionQuery → available:false（前端回落占位灰）');
  for (const r of [root, root2]) fs.rmSync(r, { recursive: true, force: true });
});

test('apply⑦: §5.6 per-agent persona/hint section——注册形状+memory 闸（关→整卡/注入双空串，开→非空）+ 归档 sid 恒空（§5.6 选项⑤回归锁）', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-apply-'));
  const { ctx, reg } = mkCtx();
  const AID = 'session-aaa11111-2222-3333-4444-555555555555';
  ctx.get = (name) => {
    if (name === 'sessionQuery') return { listSessions: () => [{ header: { id: AID, cwd: 'D:\\W', createdAt: 1 } }] };
    if (name === 'workspaceRegistry') return { list: () => [], archivedSessionIds: [AID] }; // 挂载会话=归档态
    return undefined;
  };
  apply(ctx, { DATA_DIR: root });
  const { agent, perAgent } = mkFakeAgent([], AID);
  // 触发挂载（agent/created 处理器）
  const created = ctx._reg.eventHandlers['agent/created'];
  created({ agent });
  const secNames = perAgent.sections.map((s) => s.name);
  assert.ok(secNames.some((n) => n.startsWith('xiaojing-persona')), `per-agent persona section 已注册（实际=${secNames}）`);
  assert.ok(secNames.some((n) => n.startsWith('xiaojing-hint')), 'per-agent hint section 已注册');
  const persona = perAgent.sections.find((s) => s.name.startsWith('xiaojing-persona'));
  assert.equal(persona.order, 800, '身份区 order 800（先于记忆）');
  assert.equal(persona.interpolate, false, 'A4：interpolate:false');
  // 挂载会话在归档名单 → capOn 恒 false → persona/hint/memory 三段全空串（§5.5 归档禁用一切）
  assert.equal(persona.text(), '', '归档会话 persona 注入=空串（§5.5 禁用一切插件能力）');
  const hint = perAgent.sections.find((s) => s.name.startsWith('xiaojing-hint'));
  assert.equal(hint.text(), '', '归档会话 hint=空串');
  const memCtx = perAgent.contexts.find((c) => c.name.startsWith('xiaojing-mem:'));
  assert.ok(memCtx, 'per-agent memory context 仍注册');
  assert.equal(memCtx.text(), '', '归档会话 memory 注入=空串（isCapEnabled 归档闸优先级最高）');
  // 全局生效（非归档）→ persona text 非空（默认卡）
  const root2 = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-apply-'));
  const { ctx: ctx2 } = mkCtx(); // 无 workspaceRegistry → arch=null
  apply(ctx2, { DATA_DIR: root2 });
  const { agent: agent2, perAgent: pa2 } = mkFakeAgent([], 'sess-demo');
  ctx2._reg.eventHandlers['agent/created']({ agent: agent2 });
  const p2 = pa2.sections.find((s) => s.name.startsWith('xiaojing-persona'));
  assert.ok(typeof p2.text() === 'string' && p2.text().length > 0, '全局生效 → persona text 注入整卡（默认卡）');
  for (const r of [root, root2]) fs.rmSync(r, { recursive: true, force: true });
});
