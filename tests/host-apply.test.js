// tests/host-apply.test.js —— 灰度 2.1 G1~G5：宿主接线 apply 形态（mock ctx 断言注册面）
// 依据：灰度上线手册 §2.1 改造清单 G1~G5；docs/12 §1.1~1.2 apply 四步；fish-memory 活样本形态。
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { apply } from '../src/index.js';

function mkCtx() {
  const reg = { tools: [], sections: [], contexts: [], routes: [], events: [] };
  const ctx = {
    tools: { register: (t) => { reg.tools.push(t.name); return () => {}; } },
    systemPrompt: {
      section: (o) => { reg.sections.push({ name: o.name, order: o.order, interpolate: o.interpolate }); return () => {}; },
      context: (o) => { reg.contexts.push({ name: o.name, order: o.order, interpolate: o.interpolate }); return () => {}; },
    },
    agents: { list: () => [], get: () => null },
    sessions: { get: () => ({ title: '工作室' }) },
    llm: undefined, // 无 llm → expander 兜底 null 不炸
    on: (name, fn) => { reg.events.push(name); return () => {}; },
    inject: (deps, fn) => fn({
      effect: (f) => f(),
      webServer: { register: (o) => { reg.routes.push(o.path); } },
    }),
    effect: (f) => f(),
    _reg: reg,
  };
  return { ctx, reg };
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
