import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CONFIG,
  normalizeSessionCaps,
  upsertSession,
  isCapEnabled,
  normSid,
  fromFile,
} from '../../src/store/store-config.js';

// ==================== 记录11 §5.3 会话管理矩阵 ====================
// 2026-12-30 小主反转（§5.3.4）：登记制——global=false 时只有勾选的组合生效，未勾=不生效。

test('S1 DEFAULT_CONFIG 自带 sessionCaps：global=true、workspaces 空（首次安装默认打开、无勾选）', () => {
  assert.equal(DEFAULT_CONFIG.sessionCaps.global, true);
  assert.deepEqual(DEFAULT_CONFIG.sessionCaps.workspaces, {});
});

test('S2 normalizeSessionCaps：undefined → 干净默认（全局生效、无工作区）', () => {
  const m = normalizeSessionCaps(undefined);
  assert.equal(m.global, true);
  assert.deepEqual(m.workspaces, {});
});

test('S3 normalizeSessionCaps：垃圾键丢弃、ws.caps/会话缺省全 false（登记制：未勾=不生效）', () => {
  const m = normalizeSessionCaps({
    global: false,
    evil: 1,
    workspaces: {
      卧室: {
        caps: { persona: true, memory: false },
        evil: 'x',
        sessions: { s1: { title: 't' }, s2: { persona: true } },
      },
    },
  });
  assert.equal(m.evil, undefined);
  const ws = m.workspaces['卧室'];
  assert.equal(ws.caps.persona, true);
  assert.equal(ws.caps.memory, false);
  assert.equal(ws.caps.heartbeat, false); // 未给的能力缺省 false（登记制）
  assert.equal(ws.caps.emotion, false);
  assert.equal(ws.sessions.s1.memory, false); // 会话缺省 false（未勾=不生效）
  assert.equal(ws.sessions.s2.memory, false);
  assert.equal(ws.sessions.s2.persona, true); // 显式值保留
  // 垃圾值归一为缺省 false（不许穿透成生效）
  const junk = normalizeSessionCaps({ global: false, workspaces: { w: { sessions: { s1: { memory: 0, persona: 'false' } } } } });
  assert.equal(junk.workspaces.w.sessions.s1.memory, false);
  assert.equal(junk.workspaces.w.sessions.s1.persona, false);
});

test('S4 upsertSession：新会话登记默认全关（登记制）；已存在只刷标题不动勾选；sid 空=拒绝（R11-5-8）', () => {
  const base = normalizeSessionCaps({
    global: false,
    workspaces: { 工作室: { caps: { memory: false }, sessions: { s1: { memory: true, title: '旧' } } } },
  });
  const after = upsertSession(base, '工作室', 's2', '新会话');
  assert.equal(after.workspaces['工作室'].sessions.s2.memory, false); // 新登记缺省全关
  const again = upsertSession(after, '工作室', 's1', '改名');
  assert.equal(again.workspaces['工作室'].sessions.s1.memory, true); // 勾选不被登记冲掉
  assert.equal(again.workspaces['工作室'].sessions.s1.title, '改名'); // 标题快照刷新
  assert.equal(again.workspaces['工作室'].sessions.s1.persona, false); // 未给过的能力按登记制缺省 false 补齐
  assert.throws(() => upsertSession(base, '工作室', '', '无 sid'), /拒绝登记/); // R11-5-8
  try { upsertSession(base, '工作室', '', 'x'); } catch (e) { assert.equal(e.cause?.cause, 'empty-sid'); } // cc-P2-5：cause 结构锚定
  // R11-7-D03：upsertSession 带前缀 sid——不得绕过归一（重置既有勾选/产重复行）
  const withPrefix = upsertSession(base, '工作室', 'session-s1', '又改名');
  assert.equal(withPrefix.workspaces['工作室'].sessions.s1.memory, true, '带前缀 sid 登记命中既有裸键行（勾选不重置）');
  assert.equal(withPrefix.workspaces['工作室'].sessions['session-s1'], undefined, '不产带前缀重复行');
});

test('S5 isCapEnabled：全局生效开短路 true，不看任何配置', () => {
  const m = normalizeSessionCaps({
    global: true,
    workspaces: { w: { caps: { memory: false }, sessions: { s1: { memory: false } } } },
  });
  assert.equal(isCapEnabled(m, 'memory', 's1', 'w'), true);
});

test('S6 isCapEnabled：全局关=登记制——勾选才生效，未登记/未勾一律 false（2026-12-30 反转）', () => {
  const m = normalizeSessionCaps({
    global: false,
    workspaces: { w: { caps: { memory: true }, sessions: { s1: { memory: false }, s2: { memory: true } } } },
  });
  assert.equal(isCapEnabled(m, 'memory', 's1', 'w'), false); // 登记了但没勾 → 不生效
  assert.equal(isCapEnabled(m, 'memory', 's2', 'w'), true); // 勾选 → 生效
  assert.equal(isCapEnabled(m, 'memory', 's9', 'w'), false); // 未登记=不生效（登记制）
  assert.equal(isCapEnabled(m, 'memory', 's9', '不存在的工作区'), false);
  // wsName 未命中时按 sid 跨工作区兜底——C3-25：键序无关是实质（direct false + 他区 true → true）
  const cross = normalizeSessionCaps({ global: false, workspaces: { A: { sessions: { s1: { memory: true } } } } });
  assert.equal(isCapEnabled(cross, 'memory', 's1', 'B'), true); // 登记在 A 区、按 B 区查询→跨区找到勾选
  const order = normalizeSessionCaps({
    global: false,
    workspaces: { A: { sessions: { s1: { memory: false } } }, B: { sessions: { s1: { memory: true } } } },
  });
  assert.equal(isCapEnabled(order, 'memory', 's1', 'A'), true); // direct false + 他区 true → any-true 命中（C3-01 键序无关回归锁）
  // R11-7-D02：双形态撞键=any-true 合并（服务端与 client C3-18/19 同语义）——session-abc+abc 并存 true 不丢
  const dup = normalizeSessionCaps({
    global: false,
    workspaces: { w: { sessions: { 'session-s9': { memory: true, persona: false }, s9: { memory: false, persona: true, title: '旧名' } } } },
  });
  assert.equal(dup.workspaces.w.sessions.s9.memory, true, '撞键合并 any-true：memory 保留 true');
  assert.equal(dup.workspaces.w.sessions.s9.persona, true, '撞键合并 any-true：persona 保留 true');
  assert.equal(dup.workspaces.w.sessions.s9.title, '旧名', '撞键 title 保留旧值（新行 title 空时不覆盖）');
  assert.equal(dup.workspaces.w.sessions['session-s9'], undefined, '合并后只留裸键行');
  // R11-7 附注：normSid 幂等性边界——单层剥前缀，session-session-abc 会变成 session-abc（现实 id 不双前缀，记录已知边界）
  assert.equal(normSid(normSid('session-abc')), 'abc', '常规双调用幂等');
  assert.equal(normSid('session-session-abc'), 'session-abc', '单层剥：双前缀已知边界（注释在档）');
  // §5.5 归档禁用（2026-12-30 小主令）：归档 sid 恒 false——登记行勾了 true 也不放行，global=true 也禁
  assert.equal(isCapEnabled(order, 'memory', 's1', 'A', new Set(['s1'])), false);
  assert.equal(isCapEnabled({ global: true }, 'memory', 's1', 'A', new Set(['s1'])), false);
  assert.equal(isCapEnabled(order, 'memory', 's1', 'A', new Set(['别的'])), true); // 非归档不受影响
  // C4-03：archived 收数组（registry.archivedSessionIds 实证形态）——传数组不得 fail-open
  assert.equal(isCapEnabled(order, 'memory', 's1', 'A', ['s1']), false);
  assert.equal(isCapEnabled({ global: true }, 'memory', 's1', 'A', ['s1']), false);
  // 垃圾值归一为 false（不许穿透成生效）
  const junk = normalizeSessionCaps({ global: false, workspaces: { w: { sessions: { s1: { memory: 0 } } } } });
  assert.equal(isCapEnabled(junk, 'memory', 's1', 'w'), false);
});

test('S7 fromFile：sessionCaps 缺失补默认、垃圾结构归一、global 非布尔拒收', () => {
  assert.deepEqual(fromFile('{}').sessionCaps, DEFAULT_CONFIG.sessionCaps);
  const m = fromFile(JSON.stringify({ sessionCaps: { global: false, evil: 1, workspaces: { w: { evil: 2 } } } })).sessionCaps;
  assert.equal(m.global, false);
  assert.equal(m.evil, undefined);
  assert.equal(m.workspaces.w.caps.persona, false); // 登记制缺省 false
  assert.throws(() => fromFile(JSON.stringify({ sessionCaps: { global: 'yes' } })), /global 必须是布尔/);
  assert.throws(() => fromFile(JSON.stringify({ sessionCaps: 3 })), /sessionCaps 必须是对象/);
});

test('S8 保存往返：save→get 同形（normalize 幂等）', () => {
  const raw = { global: false, workspaces: { w: { caps: { memory: true }, sessions: { s1: { title: 't', persona: false } } } } };
  const once = normalizeSessionCaps(raw);
  assert.deepEqual(normalizeSessionCaps(once), once); // 归一幂等
});

// ---- web.js 路由往返 ----
test('S9 web /session-caps GET/POST 往返（假插件）', async () => {
  const { createWeb } = await import('../../src/web.js');
  const seen = [];
  const plugin = {
    nowClock: () => new Date(),
    sessionCapsGet: async () => ({ ok: true, sessionCaps: DEFAULT_CONFIG.sessionCaps, live: { available: false, workspaces: [], ungrouped: [] } }),
    sessionCapsSave: (next) => {
      seen.push(next);
      return next ? { ok: true, sessionCaps: next } : { ok: false, reason: 'empty' };
    },
  };
  const web = createWeb(plugin);
  const got = await web.handle('GET', '/session-caps'); // sessionCapsGet 为 async（live 实况清单）
  assert.equal(got.ok, true);
  assert.equal(got.sessionCaps.global, true);
  const caps = { global: false, workspaces: {} };
  const put = web.handle('POST', '/session-caps', { sessionCaps: caps });
  assert.equal(put.ok, true);
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0], caps); // body.sessionCaps 原样透传给插件（归一在插件侧）
  const bad = web.handle('POST', '/session-caps', {});
  assert.equal(bad.ok, false); // 缺 sessionCaps → 插件拒 → 400 带 ok:false
  assert.equal(bad.status, 400);
});

// R11-6-D09：normSid 双形态归一 + D04 四组合对称 + memo 失效路径回归锁
test('S10 normSid 双形态：session-xxx/裸 xxx × 归档名单/登记行 全组合命中（R11-6-D04）', () => {
  // 登记行键归一为裸 sid
  const m = normalizeSessionCaps({ global: false, workspaces: { w: { sessions: { 'session-abc': { memory: true } } } } });
  assert.ok(m.workspaces.w.sessions.abc, '登记行键归一为裸 sid');
  assert.equal(m.workspaces.w.sessions['session-abc'], undefined);
  const noPrefix = normalizeSessionCaps({ global: false, workspaces: { w: { sessions: { abc: { memory: true } } } } });
  // 四组合：sid 传原形/裸 × 归档名单带前缀/不带前缀——arch 归一后单探全对称
  assert.equal(isCapEnabled(noPrefix, 'memory', 'session-abc', 'w'), true, 'sid 带前缀查裸键登记→命中');
  assert.equal(isCapEnabled(noPrefix, 'memory', 'abc', 'w'), true);
  assert.equal(isCapEnabled(noPrefix, 'memory', 'session-abc', 'w', ['session-abc']), false, '名单带前缀禁');
  assert.equal(isCapEnabled(noPrefix, 'memory', 'session-abc', 'w', ['abc']), false, '名单裸禁');
  assert.equal(isCapEnabled(noPrefix, 'memory', 'abc', 'w', ['session-abc']), false, 'sid 裸 × 名单带前缀禁');
  assert.equal(isCapEnabled(noPrefix, 'memory', 'abc', 'w', ['abc']), false);
});

test('S11 isCapEnabled memo 失效：同 sid 判定翻转（save 换 sc 引用立即生效）', () => {
  const m1 = normalizeSessionCaps({ global: true, workspaces: {} });
  const a1 = ['other'];
  const r1 = isCapEnabled(m1, 'memory', 's1', '', a1);
  const m2 = normalizeSessionCaps({ global: false, workspaces: {} });
  const r2 = isCapEnabled(m2, 'memory', 's1', '', a1); // 换新引用 → 不得命中旧 memo（必须 false）
  assert.equal(r1, true);
  assert.equal(r2, false, 'memo 不得跨 sc 引用复活旧值');
  assert.equal(isCapEnabled(m2, 'memory', 's1', '', ['s1']), false); // 归档数组新引用→禁
  // R11-7-D08：五键全同、仅 archived 从 [] 翻 ['s1'] → 必须翻 false（锁归档闸的 memo 失效路径——
  // 旧缺陷：忽略 archived 的 memo 也能通过本测试）
  const m3 = normalizeSessionCaps({ global: true, workspaces: {} });
  const none = [];
  assert.equal(isCapEnabled(m3, 'memory', 's1', '', none), true, '未归档→生效');
  assert.equal(isCapEnabled(m3, 'memory', 's1', '', ['s1']), false, '仅 archived 变化也要翻 false（memo 按 archived 引用失效）');
  assert.equal(isCapEnabled(m3, 'memory', 's1', '', none), true, '翻回未归档→恢复生效（双向失效）');
});
