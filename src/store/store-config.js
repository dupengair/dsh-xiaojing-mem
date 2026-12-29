// store/store-config.js —— config.json 格式转换（不入备份包；纯格式零 IO）
// 依据：docs/12 §5.5：{layers:{l0..l3 bool}, waterline:{soft1,soft2,hard}, quota}。
// 写方只有设置页（读多写少、写方单一），本文件只管格式与数值校验。

export const DEFAULT_CONFIG = {
  layers: { l0: true, l1: true, l2: true, l3: true },
  waterline: { soft1: 200, soft2: 400, hard: 500 },
  quota: 8,
  recallDebug: false, // §2.2 维测批（2026-12-27 小主定稿）：召回观测记录开关（logs/召回记录-<时间>.log）
  sessionCaps: { global: true, workspaces: {} }, // 记录11 §5.3（2026-12-29 小主定稿）：会话管理矩阵
};

// 记录11 §5.2/§5.3：能力注册表（心跳/情绪 V1 占位未上线，列头灰显）
export const SESSION_CAP_KEYS = ['persona', 'memory', 'heartbeat', 'emotion'];

/** 会话管理矩阵归一：保合法键、补缺省布尔、丢弃垃圾键（纯函数，§5.3 配置块格式唯一权威） */
export function normalizeSessionCaps(raw) {
  const r = raw ?? {};
  const out = { global: r.global ?? true, workspaces: {} };
  const ws = r.workspaces ?? {};
  for (const [wsName, node] of Object.entries(ws)) {
    const n = node ?? {};
    const caps = {};
    for (const k of SESSION_CAP_KEYS) caps[k] = n.caps?.[k] ?? true; // 工作区级默认全使能
    const sessions = {};
    for (const [sid, s] of Object.entries(n.sessions ?? {})) {
      const sc = {};
      for (const k of SESSION_CAP_KEYS) sc[k] = s?.[k] ?? caps[k]; // 会话级默认跟随工作区（§5.3 新会话语义）
      sessions[String(sid)] = { title: String(s?.title ?? ''), ...sc };
    }
    out.workspaces[String(wsName)] = { caps, sessions };
  }
  return out;
}

/** 挂载时登记会话（upsert 幂等；已存在则只刷新标题快照，不改用户勾选） */
export function upsertSession(sc, wsName, sid, title) {
  const next = normalizeSessionCaps(sc);
  const ws = next.workspaces[String(wsName)] ?? { caps: Object.fromEntries(SESSION_CAP_KEYS.map((k) => [k, true])), sessions: {} };
  const prev = ws.sessions[String(sid)];
  ws.sessions[String(sid)] = {
    title: String(title ?? prev?.title ?? ''),
    ...Object.fromEntries(SESSION_CAP_KEYS.map((k) => [k, prev?.[k] ?? ws.caps[k]])), // 新会话跟随工作区（§5.3）
  };
  next.workspaces[String(wsName)] = ws;
  return next;
}

/** 运行时唯一查询（§5.2.2 isEnabled）：总闸开=短路 true；关=读会话级，未登记按工作区值兜底 */
export function isCapEnabled(sc, cap, sid, wsName) {
  const m = normalizeSessionCaps(sc);
  if (m.global === true) return true;
  const ws = m.workspaces[String(wsName)];
  const s = ws?.sessions?.[String(sid)];
  if (s && s[cap] !== undefined) return s[cap] === true;
  return ws ? ws.caps[cap] === true : false; // 未登记会话兜底=工作区值；无工作区记录=false
}

function fail(cause) {
  const err = new Error(`config fromFile 失败：${cause}`);
  err.cause = { layer: 'config', op: 'fromFile', cause };
  throw err;
}

const isCount = (n) => typeof n === 'number' && Number.isInteger(n) && n >= 0;

/** config.json 文本 → 配置对象（缺键补默认；waterline 数值必须合法；layers 各键必须布尔且只认 l0~l3，R1.8 F-09） */
export function fromFile(text) {
  let raw;
  try {
    raw = text.trim().length === 0 ? {} : JSON.parse(text);
  } catch {
    fail('不是合法 JSON');
  }
  const w = raw.waterline ?? {};
  for (const key of ['soft1', 'soft2', 'hard']) {
    if (w[key] !== undefined && !isCount(w[key])) fail(`waterline.${key} 必须是非负整数`);
  }
  if (raw.quota !== undefined && !isCount(raw.quota)) fail('quota 必须是非负整数');
  if (raw.recallDebug !== undefined && typeof raw.recallDebug !== 'boolean') fail('recallDebug 必须是布尔');
  if (raw.sessionCaps !== undefined) {
    if (typeof raw.sessionCaps !== 'object' || raw.sessionCaps === null) fail('sessionCaps 必须是对象');
    if (raw.sessionCaps.global !== undefined && typeof raw.sessionCaps.global !== 'boolean') fail('sessionCaps.global 必须是布尔');
  }
  const L = raw.layers ?? {};
  for (const key of Object.keys(L)) {
    // Object.hasOwn 防原型链（二轮 CR F2-04："toString" 等继承键不许混过「只认 l0~l3」）
    if (!Object.hasOwn(DEFAULT_CONFIG.layers, key)) fail(`layers.${key} 不是合法层（只认 l0~l3）`);
    if (typeof L[key] !== 'boolean') fail(`layers.${key} 必须是布尔`);
  }
  return {
    layers: { ...DEFAULT_CONFIG.layers, ...(raw.layers ?? {}) },
    waterline: { ...DEFAULT_CONFIG.waterline, ...w },
    quota: raw.quota ?? DEFAULT_CONFIG.quota,
    recallDebug: raw.recallDebug ?? DEFAULT_CONFIG.recallDebug,
    sessionCaps: normalizeSessionCaps(raw.sessionCaps), // 记录11 §5.3：矩阵归一（垃圾键丢弃/缺省跟随工作区）
  };
}

/** 配置对象 → config.json 文本 */
export function toFile(configObj) {
  return JSON.stringify(configObj);
}
