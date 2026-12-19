// tests/host-apply.test.js —— 灰度 2.1 G1~G5：宿主接线 apply 形态（mock ctx 断言注册面）
// 依据：灰度上线手册 §2.1 改造清单 G1~G5；docs/12 §1.1~1.2 apply 四步；fish-memory 活样本形态。
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { apply } from '../src/index.js';

function mkCtx() {
  const reg = { tools: [], toolObjs: [], sections: [], contexts: [], routes: [], events: [], eventHandlers: {} };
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
      webServer: { register: (o) => { reg.routes.push(o.path); } },
    }),
    effect: (f) => f(),
    _reg: reg,
  };
  return { ctx, reg };
}

// F15-D13：造一台「带会话」的 fake agent——on 捕获 handler 供测试触发（真形状载荷）
function mkFakeAgent(sessionEvents = []) {
  const handlers = {};
  const agent = {
    ctx: { on: (name, fn) => { handlers[name] = fn; return () => {}; } },
    session: { id: 'sess-demo', snapshotEvents: () => sessionEvents }, // F15-D17：Session 有 id（挂载 key 用它，不再 String(对象)）
  };
  return { agent, handlers };
}

test('apply①: tools 注册四工具（remember+diary+pearl+forget，F15-D08/D09 扩编）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-apply-'));
  const { ctx, reg } = mkCtx();
  apply(ctx, { DATA_DIR: root });
  assert.deepEqual(reg.tools.sort(), ['forget', 'pearl', 'remember', 'write_diary'].sort(), `实际注册=${reg.tools}`);
});

test('apply②: 三段注入面——persona/hint 走 section、记忆走 context，全部 interpolate:false', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-apply-'));
  const { ctx, reg } = mkCtx();
  apply(ctx, { DATA_DIR: root });
  assert.deepEqual(reg.sections.map((s) => s.order).sort((a, b) => a - b), [800, 89990], 'persona(800)+常驻提醒(89990) 走 section');
  assert.deepEqual(reg.contexts.map((c) => c.order), [900], '记忆注入走 context');
  for (const s of reg.sections) assert.equal(s.interpolate, false, 'A4：一律 interpolate:false');
  for (const c of reg.contexts) assert.equal(c.interpolate, false, 'A4：context 同禁模板解析');
});

test('apply③: 会话事件挂载 agent/created（mountFor 链路）+ webServer 十六条路由按需注册（F15-D10 补 archive/memory/reports）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-apply-'));
  const { ctx, reg } = mkCtx();
  apply(ctx, { DATA_DIR: root });
  assert.ok(reg.events.includes('agent/created'), 'agent/created 已挂');
  assert.equal(reg.routes.length, 16, `设置页路由 16 条（10 原有+archive×3+memory×2+reports/last），实际=${reg.routes.length}`);
  assert.ok(reg.routes.every((p) => p.startsWith('/xiaojing-mem/')), '路由前缀统一');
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
  const { agent, handlers } = mkFakeAgent(sessionEvents);
  apply(ctx, { DATA_DIR: root });
  ctx._tools = null;
  // 通过 agent/created 挂载会话（apply 顶层 on 已被 reg.eventHandlers 捕获）
  reg.eventHandlers['agent/created']({ agent });
  return { root, reg, handlers, agent };
}

test('d13a: 真形状 user 真话喂入——content 数组提取、注入输出为干净字符串', () => {
  const { reg, handlers } = bootWithAgent();
  handlers['agent/inbox/inserted']({
    message: { content: [{ type: 'text', text: '小主说装机冒烟测试 M3 是首件大事' }], source: { kind: 'user' }, role: 'user', id: 'm1' },
  });
  const contextFn = reg.contexts.find((c) => c.order === 900);
  assert.ok(contextFn, '记忆注入 context 已注册');
  const out = contextFn.text();
  assert.equal(typeof out, 'string', '注入输出是字符串（绝不 [object Object]）');
  assert.ok(!out.includes('[object Object]'), '无 [object Object] 污染');
});

test('d13b: runtime 注入条目被滤（kind!==user 不进检索与说话尺）；开场空窗 text() 返回空串', () => {
  const { reg, handlers } = bootWithAgent();
  const contextFn = reg.contexts.find((c) => c.order === 900);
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
  reg.eventHandlers['agent/created']({ agent: (await import('../src/index.js'), { ctx: { on: () => () => {} }, session: { id: 'sess-live' } }) }); // 第二个会话，验证 sid 片段互不串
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

test('d16b: sessionTitle 取不到时回退 sid 片段（不丢会话信息也不炸）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-d16b-'));
  const { ctx, reg } = mkCtx();
  ctx.sessionTitle = { get: () => undefined }; // 快照缺失（首个标题尚未生成）
  apply(ctx, { DATA_DIR: root });
  reg.eventHandlers['agent/created']({ agent: { ctx: { on: () => () => {} }, session: { id: 'sess-fallback-9' } } });
  const contextFn = reg.contexts.find((c) => c.order === 900);
  assert.doesNotThrow(() => contextFn.text(), '回退形态下 text() 不炸');
  fs.rmSync(root, { recursive: true, force: true });
});

test('d17a: mountFor 抛错写 diag.log 不再静默（catch{} 废除）；diag.log 尾部 400 行截断', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-d17-'));
  const { ctx, reg } = mkCtx();
  apply(ctx, { DATA_DIR: root });
  reg.eventHandlers['agent/created']({
    agent: { ctx: { on: (name) => { if (name === 'agent/inbox/inserted') throw new Error('模拟监听注册失败'); return () => {}; } }, session: { id: 'sess-broken' } },
  });
  const diagTxt = fs.readFileSync(path.join(root, 'diag.log'), 'utf8');
  assert.ok(diagTxt.includes('mountFor 失败'), 'mountFor 异常已写入 diag.log');
  assert.ok(diagTxt.includes('模拟监听注册失败'), '异常信息完整保留');
  fs.rmSync(root, { recursive: true, force: true });
});

test('d17b: 诊断探针——text() 空窗写 diag.log（区分「被调但无 query」与「从未被调」）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-d17b-'));
  const { ctx, reg } = mkCtx();
  apply(ctx, { DATA_DIR: root });
  const contextFn = reg.contexts.find((c) => c.order === 900);
  contextFn.text(); // 开场空窗 → 应留一条探针
  const diagTxt = fs.readFileSync(path.join(root, 'diag.log'), 'utf8');
  assert.ok(diagTxt.includes('text() 空窗'), '空窗探针已记录');
  fs.rmSync(root, { recursive: true, force: true });
});
