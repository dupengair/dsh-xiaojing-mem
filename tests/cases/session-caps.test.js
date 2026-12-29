import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CONFIG,
  normalizeSessionCaps,
  upsertSession,
  isCapEnabled,
  fromFile,
} from '../../src/store/store-config.js';

// ==================== 记录11 §5.3 会话管理矩阵（2026-12-29 小主定稿）====================

test('S1 DEFAULT_CONFIG 自带 sessionCaps：global=true、workspaces 空', () => {
  assert.equal(DEFAULT_CONFIG.sessionCaps.global, true);
  assert.deepEqual(DEFAULT_CONFIG.sessionCaps.workspaces, {});
});

test('S2 normalizeSessionCaps：undefined → 干净默认（全局生效、无工作区）', () => {
  const m = normalizeSessionCaps(undefined);
  assert.equal(m.global, true);
  assert.deepEqual(m.workspaces, {});
});

test('S3 normalizeSessionCaps：垃圾键丢弃、工作区 caps 缺省全 true、会话缺省全 true（fail-open，R11-5-5/7）', () => {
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
  assert.equal(ws.caps.heartbeat, true); // 未给的能力缺省 true
  assert.equal(ws.caps.emotion, true);
  assert.equal(ws.sessions.s1.memory, true); // 会话缺省全 true（fail-open：不跟随工作区）
  assert.equal(ws.sessions.s2.memory, true);
  assert.equal(ws.sessions.s2.persona, true); // 显式值保留
  // cc-P2-2：非布尔垃圾值归一为 true（`0`/`'false'` 不许穿透成 fail-closed）
  const junk = normalizeSessionCaps({ global: false, workspaces: { w: { sessions: { s1: { memory: 0, persona: 'false' } } } } });
  assert.equal(junk.workspaces.w.sessions.s1.memory, true);
  assert.equal(junk.workspaces.w.sessions.s1.persona, true);
});

test('S4 upsertSession：新会话登记默认全开（R11-5-5）；已存在只刷标题不动勾选；sid 空=拒绝（R11-5-8）', () => {
  const base = normalizeSessionCaps({
    global: false,
    workspaces: { 工作室: { caps: { memory: false }, sessions: { s1: { memory: true, title: '旧' } } } },
  });
  const after = upsertSession(base, '工作室', 's2', '新会话');
  assert.equal(after.workspaces['工作室'].sessions.s2.memory, true); // 新会话登记全开（不跟随工作区）
  const again = upsertSession(after, '工作室', 's1', '改名');
  assert.equal(again.workspaces['工作室'].sessions.s1.memory, true); // 勾选不被登记冲掉
  assert.equal(again.workspaces['工作室'].sessions.s1.title, '改名'); // 标题快照刷新
  assert.equal(again.workspaces['工作室'].sessions.s1.persona, true); // 未给过的能力按缺省全开补齐
  assert.throws(() => upsertSession(base, '工作室', '', '无 sid'), /拒绝登记/); // R11-5-8
  try { upsertSession(base, '工作室', '', 'x'); } catch (e) { assert.equal(e.cause?.cause, 'empty-sid'); } // cc-P2-5：cause 结构锚定
});

test('S5 isCapEnabled：全局生效开短路 true，不看任何配置', () => {
  const m = normalizeSessionCaps({
    global: true,
    workspaces: { w: { caps: { memory: false }, sessions: { s1: { memory: false } } } },
  });
  assert.equal(isCapEnabled(m, 'memory', 's1', 'w'), true);
});

test('S6 isCapEnabled：全局关=会话级优先，未登记/无记录一律 fail-open=true（R11-5-7）', () => {
  const m = normalizeSessionCaps({
    global: false,
    workspaces: { w: { caps: { memory: true }, sessions: { s1: { memory: false }, s2: {} } } },
  });
  assert.equal(isCapEnabled(m, 'memory', 's1', 'w'), false); // 会话级显式 false 生效
  assert.equal(isCapEnabled(m, 'memory', 's2', 'w'), true); // 登记过但未显式给=true
  assert.equal(isCapEnabled(m, 'memory', 's9', 'w'), true); // 未登记=fail-open
  assert.equal(isCapEnabled(m, 'memory', 's9', '不存在的工作区'), true); // 无记录=fail-open（装好就能用）
  // cc-P2-3：wsName 未命中时按 sid 跨工作区兜底——用户显式勾的 false 不被错位查询静默放行
  const cross = normalizeSessionCaps({ global: false, workspaces: { A: { sessions: { s1: { memory: false } } } } });
  assert.equal(isCapEnabled(cross, 'memory', 's1', 'B'), false); // 登记在 A 区、按 B 区查询→跨区找到显式 false
  // cc-P2-2：非布尔垃圾值（手改 config）不放行成 fail-closed——`!==false` 垃圾当 true
  const junk = normalizeSessionCaps({ global: false, workspaces: { w: { sessions: { s1: { memory: 0 } } } } });
  assert.equal(isCapEnabled(junk, 'memory', 's1', 'w'), true);
});

test('S7 fromFile：sessionCaps 缺失补默认、垃圾结构归一、global 非布尔拒收', () => {
  assert.deepEqual(fromFile('{}').sessionCaps, DEFAULT_CONFIG.sessionCaps);
  const m = fromFile(JSON.stringify({ sessionCaps: { global: false, evil: 1, workspaces: { w: { evil: 2 } } } })).sessionCaps;
  assert.equal(m.global, false);
  assert.equal(m.evil, undefined);
  assert.equal(m.workspaces.w.caps.persona, true);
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
    sessionCapsGet: () => ({ ok: true, sessionCaps: DEFAULT_CONFIG.sessionCaps, live: null }), // 2026-12-30 形状：caps+live 两件
    sessionCapsSave: (next) => {
      seen.push(next);
      return next ? { ok: true, sessionCaps: next } : { ok: false, reason: 'empty' };
    },
  };
  const web = createWeb(plugin);
  const got = await web.handle('GET', '/session-caps'); // live 批起 sessionCapsGet 返回 Promise（2026-12-30）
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
