// F3 decay 用例（蓝图 1.7 对齐稿 11 条，行为级）
// 依据：docs/12 §9（三接口/半衰期/聚光灯/恒不衰减）+ 口径定案 C/D/E/F
// 口径 C：锚值=activationAnchor、起点=reinforcedAt；无强化记录回退 activation0/recordedAt
// 口径 D：emotion=null → E=null；口径 E：同日重复强化 → {收益:0, 重复:true}；口径 F：P=importance 直读
import test from 'node:test';
import assert from 'node:assert/strict';
import { current, strengthen, coldReport } from '../../src/engine/decay.js';

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.parse('2026-12-01T00:00:00.000Z');

// 造一条记忆：recordedAt=T0，可覆盖字段
const mem = (over = {}) => ({
  id: 'm-test',
  text: '小主喜欢岩贵的低声吟唱',
  importance: 0.5,
  activation0: 1,
  activationAnchor: 1,
  recordedAt: new Date(T0).toISOString(),
  emotion: 0.8,
  reinforcedAt: null,
  lastReinforcedDay: null,
  reinforceCount: 0,
  ...over,
});

test('1. current golden：新记 A=1、E=emotion、P=importance', () => {
  const r = current(mem(), T0);
  assert.equal(r.A, 1);
  assert.equal(r.E, 0.8);
  assert.equal(r.P, 0.5);
});

test('2. 半衰期公式：I=0.5→H=60 天后减半；I=0→H=30 天后减半', () => {
  const half = current(mem(), T0 + 60 * DAY).A;
  assert.ok(Math.abs(half - 0.5) < 1e-9, `H=60：60 天后 A=${half}≈0.5`);
  const q = current(mem({ importance: 0, activation0: 1 }), T0 + 30 * DAY).A;
  assert.ok(Math.abs(q - 0.5) < 1e-9, `H=30：30 天后 A=${q}≈0.5`);
});

test('3. importance=1 恒不衰减：任意久远 A 仍=锚点值', () => {
  const r = current(mem({ importance: 1, activationAnchor: 1 }), T0 + 365 * DAY);
  assert.equal(r.A, 1);
});

test('4. E 聚光灯 7 天：emotion=1 七天后 0.5；只影响 E 不碰 A', () => {
  const r = current(mem({ emotion: 1 }), T0 + 7 * DAY);
  assert.ok(Math.abs(r.E - 0.5) < 1e-9, `E(7d)=${r.E}≈0.5`);
  const sameA = current(mem({ emotion: 0.3 }), T0 + 7 * DAY).A;
  assert.equal(r.A, sameA, '换 emotion 值 A 不变（E 只影响情绪分不碰 A）');
});

test('5. A 起点口径：有强化记录从 reinforcedAt/锚值起算；无则回退 recordedAt/activation0', () => {
  // 30 天前记下，10 天前强化到锚值 0.5（无衰减期 I=0.5 → H=60）
  const m = mem({ activationAnchor: 0.5, reinforcedAt: new Date(T0 + 50 * DAY).toISOString() });
  const r = current(m, T0 + 60 * DAY); // 距强化 10 天
  const expect = 0.5 * Math.pow(2, -10 / 60);
  assert.ok(Math.abs(r.A - expect) < 1e-9, `从 reinforcedAt 起算：A=${r.A}≈${expect}`);
  // 无强化记录：从 recordedAt 起算、activation0 为基（用例 2 已覆盖，这里验字段回退组合）
  const r2 = current(mem({ activation0: 0.8 }), T0 + 60 * DAY).A;
  assert.ok(Math.abs(r2 - 0.4) < 1e-9, 'activation0=0.8 时 60 天后≈0.4');
});

test('6. strengthen golden：A\'=X+0.2×(1-X)，刷五字段，收益=0.2×(1-X)', () => {
  const m = mem({ activationAnchor: 0.5, reinforcedAt: new Date(T0 + 50 * DAY).toISOString() });
  const now = T0 + 60 * DAY; // 现值 A=0.5×2^(-10/60)≈0.4425
  const X = current(m, now).A;
  const { memory, 收益, 重复 } = strengthen(m, now);
  assert.equal(重复, false);
  assert.ok(Math.abs(收益 - 0.2 * (1 - X)) < 1e-12, `收益=0.2×(1-X)`);
  const expect = X + 0.2 * (1 - X);
  assert.ok(Math.abs(memory.activationAnchor - expect) < 1e-12, '锚值=新 A\'');
  assert.ok(Math.abs(memory.activation0 - expect) < 1e-12, 'activation0 同步刷新');
  assert.equal(memory.reinforcedAt, new Date(now).toISOString());
  assert.equal(memory.lastReinforcedDay, '2027-01-30');
  assert.equal(memory.reinforceCount, 1);
});

test('7. 日粒度去重：同一天第二次强化 reinforceCount 不涨、收益 0、重复 true', () => {
  const m = mem();
  const day1 = strengthen(m, T0 + DAY);
  const day1again = strengthen(day1.memory, T0 + DAY + 3600 * 1000); // 同日另一时刻
  assert.equal(day1again.memory.reinforceCount, 1, '同日不重复记账');
  assert.equal(day1again.收益, 0);
  assert.equal(day1again.重复, true);
});

test('8. 纯函数不原地改：strengthen 传入对象保持原样', () => {
  const m = mem({ reinforceCount: 0 });
  const snapshot = { ...m };
  strengthen(m, T0 + DAY);
  assert.deepEqual(m, snapshot);
});

test('9. 只沉底不下架：久远+I=0 → A 趋近 0 但恒 >0，无删除副作用', () => {
  const r = current(mem({ importance: 0 }), T0 + 3650 * DAY);
  assert.ok(r.A > 0 && r.A < 0.001, `A=${r.A} 沉底但为正`);
  assert.equal(r.P, 0, '条目仍完整可排序，无下架标记');
});

test('10. coldReport(now) → []（V1 空实现立口）', () => {
  assert.deepEqual(coldReport(T0), []);
});

test('11. 时钟回拨：now 早于起点 → 不炸，负天数夹 0（A 不回血超锚值）', () => {
  const r = current(mem(), T0 - DAY);
  assert.ok(r.A <= 1 && r.A > 0, `回拨一天 A=${r.A} 被夹住`);
  assert.ok(Math.abs(r.A - 1) < 1e-9, '夹 0 后 A=锚值');
});

test('12. E 起点随强化重置（R1.8 F-05 定案）：强化后聚光灯重新点亮', () => {
  // 40 天前记下、emotion=1：无强化 → E 已衰减约 40/7 个半衰期，所剩无几
  const m0 = mem({ emotion: 1, emotionSource: 'self' });
  const at40 = T0 + 40 * DAY;
  const eCold = current(m0, at40).E;
  assert.ok(eCold < 0.1, `不强化 E=${eCold} 已近熄灭`);
  // 强化后（reinforcedAt=此刻起算）→ E=1×2^(-1/7) 重新点亮
  const m1 = strengthen(m0, at40).memory;
  const eLit = current(m1, at40 + DAY).E;
  const expect = Math.pow(2, -1 / 7);
  assert.ok(Math.abs(eLit - expect) < 1e-9, `强化次日 E=${eLit}≈${expect.toFixed(4)}（重新点亮）`);
  assert.ok(eLit > eCold, '强化确实把 E 抬回来了');
});

// ---- F14-R2 补红（PF14 清单 P1-4 / §1 2.5）：时钟向前跳变 ----
test('R2-P1-4 (2.5): 时钟向前跳变 365 天 → A 按半衰期衰减近零，不抬锚不恢复满血', () => {
  const m = mem();
  const r = current(m, T0 + 365 * DAY);
  assert.ok(r.A > 0, 'A 仍为正（数学不炸）: ' + r.A);
  assert.ok(r.A < 0.05, '一年后远小于锚值（按半衰期衰减，不因跳变恢复满血）: ' + r.A);
  assert.equal(m.activationAnchor, 1, 'current 纯读：锚点不被抬升');
});