// store/store-config.js —— config.json 格式转换（不入备份包；纯格式零 IO）
// 2026-12-30 小主立规修订：任何配置项必须评审通过达成一致才允许落配置文件——
// config.json 只留经评审的产品操作键（recallDebug §2.2 / sessionCaps §5.3）；
// waterline/quota/layers 收回代码内默认（V1 无任何 UI/文档入口，落盘只制造困惑），旧文件残留键读时静默忽略、下次写盘自然清除。

// 代码内默认（非配置项，不许进 config.json）
export const QUOTA_DEFAULT = 8; // 单条记忆写入字数上限基数（write 引擎拦超长）
export const WATERLINE_DEFAULT = { soft1: 200, soft2: 400, hard: 500, sediment: 3000 }; // lint 巡检水位线

export const DEFAULT_CONFIG = {
  recallDebug: false, // §2.2 维测批（2026-12-27 小主定稿）：召回观测记录开关（logs/召回记录-<时间>.log）
  sessionCaps: { global: true, workspaces: {} }, // 记录11 §5.3（2026-12-29 小主定稿）：会话管理矩阵
};

// 记录11 §5.2/§5.3：能力注册表（心跳/情绪 V1 占位未上线，列头灰显）
export const SESSION_CAP_KEYS = ['persona', 'memory', 'heartbeat', 'emotion'];
// （SESSION_CAP_PLACEHOLDER 已废：2026-12-30 起能力矩阵与上线状态无关，C3-11 删除）

const boolOr = (v, dflt) => (typeof v === 'boolean' ? v : dflt); // R11-5-cc-P2-2：非布尔垃圾值归一为缺省，不许穿透

/** 会话管理矩阵归一：保合法键、补缺省布尔、丢弃垃圾键（纯函数，§5.3 配置块格式唯一权威）
 * 2026-12-30 小主反转（§5.3.4）：登记制——global=false 时只有勾选的组合生效，未勾=不生效；
 * ws.caps=工作区行显式勾选状态（联动显示用，不直接参与判定）；会话缺省一律 false（未勾不生效）。 */
export function normalizeSessionCaps(raw) {
  const r = raw ?? {};
  const out = { global: boolOr(r.global, true), workspaces: {} };
  const ws = r.workspaces ?? {};
  for (const [wsName, node] of Object.entries(ws)) {
    const n = node ?? {};
    const caps = {};
    for (const k of SESSION_CAP_KEYS) caps[k] = boolOr(n.caps?.[k], false);
    const sessions = {};
    for (const [sid, s] of Object.entries(n.sessions ?? {})) {
      const sc = {};
      for (const k of SESSION_CAP_KEYS) sc[k] = boolOr(s?.[k], false); // 2026-12-30：缺省=false（登记制，未勾不生效）
      const key = normSid(sid); // R11-6-D04：会话键统一裸 sid（写盘规范化，双形态收敛一处）
      const prev = sessions[key];
      // R11-7-D02：双形态撞键=any-true 合并（与 client C3-18/19 同语义）——last-wins 会静默丢弃用户显式 true
      sessions[key] = prev
        ? { title: String(s?.title || prev.title || ''), ...Object.fromEntries(SESSION_CAP_KEYS.map((k) => [k, sc[k] === true || prev[k] === true])) }
        : { title: String(s?.title ?? ''), ...sc };
    }
    out.workspaces[String(wsName)] = { caps, sessions };
  }
  return out;
}

/** 挂载时登记会话（upsert 幂等；已存在只刷新标题快照不改勾选；R11-5-8：sid 为空=拒绝登记）
 * 2026-12-30：登记制——新登记缺省全 false（未勾不生效），显式 false 不再视为「登记后关闭」而是缺省态。 */
export function upsertSession(sc, wsName, sid, title) {
  sid = normSid(sid); // R11-7-D03：归一（normalize 已把表刷成裸键——带前缀 sid 会 prev 恒 undefined 重置既有勾选+产重复行）
  if (!sid || String(sid).trim().length === 0) {
    const err = new Error('sid 为空，拒绝登记（配置主键不允许随机兜底）');
    err.cause = { layer: 'config', op: 'upsertSession', cause: 'empty-sid' };
    throw err;
  }
  const next = normalizeSessionCaps(sc);
  const ws = next.workspaces[String(wsName)] ?? { caps: Object.fromEntries(SESSION_CAP_KEYS.map((k) => [k, false])), sessions: {} };
  const prev = ws.sessions[String(sid)];
  ws.sessions[String(sid)] = {
    title: String(title ?? prev?.title ?? ''),
    ...Object.fromEntries(SESSION_CAP_KEYS.map((k) => [k, prev?.[k] ?? false])), // 缺省全关（登记制）
  };
  next.workspaces[String(wsName)] = ws;
  return next;
}

/** 运行时唯一查询（§5.2.2 isEnabled）：总闸开=短路 true；关=登记制查勾选。
 * 2026-12-30 小主反转（§5.3.4）：global=false 时只有显式勾选的组合生效——
 * - 会话条目存在 → 勾选值（`=== true` 才生效）；
 * - wsName 未命中 → 按 sid 跨工作区兜底找（sid 全局唯一）；
 * - 全找不到 → false（未登记=不生效；要生效就去矩阵勾）。
 * 归一只做一次（cc-P2-3）。
 * 2026-12-30 小主令：归档会话禁用一切插件功能（§5.5）——archived 传归档 sid 名单（可选第 5 参，
 * Set 或数组都收：registry.archivedSessionIds 实证为数组，C4-03 不得因判型严格而 fail-open），
 * 命中恒 false（即使 global=true 也禁：归档=废弃会话，登记行不放行）；§5.4 运行时接线从
 * workspaceRegistry.archivedSessionIds 取名单传入。 */
export function isCapEnabled(sc, cap, sid, wsName, archived) {
  // R11-6-14（cc C5 轮）：单槽引用记忆化——text() 每轮被求值 3~24 遍，全量归一重复跑纯烧 CPU；
  // sc 引用未变（sessionCapsSave 换新引用即自动失效）且归档名单同引用时直接复用上次结果。
  // 归档名单每轮装配刷新（R11-6-11 删 TTL 后），按引用比对不按内容。
  if (sc === memo.src && archived === memo.arch && cap === memo.cap && sid === memo.sid && wsName === memo.ws) return memo.out;
  const m = normalizeSessionCaps(sc);
  // R11-6-D04：haystack 归一——arch 名单侧也剥前缀（四组合对称：session-abc/abc × 名单/登记行 全命中）
  // R11-7-D14：通用 iterable 兜底（字符串/自定义 iterable 也收，不 fail-open——C4-03 意图）
  const toSet = (v) => { try { return new Set([...v].map(normSid)); } catch { return null; } };
  const arch = archived instanceof Set
    ? new Set([...archived].map(normSid))
    : (archived != null && typeof archived[Symbol.iterator] === 'function') ? toSet(archived) : null;
  const key = normSid(sid); // R11-6-13：sid 双形态归一（session-xxx/xxx 实证并存，见 index.js sessionTitle 链）
  let out;
  if (arch?.has(key)) out = false; // 归档禁用（优先级最高；haystack 已归一，单探即对称）
  else if (m.global === true) out = true;
  else {
    // 跨区兜底（C3-01/C3-07）：收集全部命中、任一 true 即 true——不依赖 JSON 键序（历史「默认工作区」
    // 节点与新实况键并存时，键序首个命中会遮蔽用户显式勾选）。登记制下非 true 一律不生效。
    // 登记行键已在 normalizeSessionCaps 归一为裸 sid（D04），needle=key 单探即覆盖。
    const direct = m.workspaces[String(wsName)]?.sessions?.[key];
    if (direct?.[cap] === true) out = true;
    else {
      out = false; // 登记制：有登记但未勾/无登记 → 不生效
      for (const ws of Object.values(m.workspaces)) {
        if (ws.sessions?.[key]?.[cap] === true) { out = true; break; }
      }
    }
  }
  memo.src = sc; memo.arch = archived; memo.cap = cap; memo.sid = sid; memo.ws = wsName; memo.out = out;
  return out;
}
const memo = { src: null, arch: null, cap: '', sid: '', ws: '', out: false };
/** R11-6-13：sid 双形态归一——真机实证 session-xxx/裸 xxx 并存（sessionTitle 链双写）；R11-7：测试/部分宿主
 *  用 sess-xxx 前缀（host-apply fixture 实证）——统一剥 session-/sess- 前缀，双形态收敛一处。 */
export function normSid(sid) {
  return String(sid ?? '').replace(/^(?:session|sess)-/u, '');
}

function fail(cause) {
  const err = new Error(`config fromFile 失败：${cause}`);
  err.cause = { layer: 'config', op: 'fromFile', cause };
  throw err;
}

/** config.json 文本 → 配置对象（只认 recallDebug+sessionCaps；缺键补默认；未知键静默忽略不 fail——
 * 2026-12-30 配置瘦身：旧文件残留 layers/waterline/quota 读时忽略、下次写盘自然清除） */
export function fromFile(text) {
  let raw;
  try {
    raw = text.trim().length === 0 ? {} : JSON.parse(text);
  } catch {
    fail('不是合法 JSON');
  }
  if (raw.recallDebug !== undefined && typeof raw.recallDebug !== 'boolean') fail('recallDebug 必须是布尔');
  if (raw.sessionCaps !== undefined) {
    if (typeof raw.sessionCaps !== 'object' || raw.sessionCaps === null) fail('sessionCaps 必须是对象');
    if (raw.sessionCaps.global !== undefined && typeof raw.sessionCaps.global !== 'boolean') fail('sessionCaps.global 必须是布尔');
  }
  return {
    recallDebug: raw.recallDebug ?? DEFAULT_CONFIG.recallDebug,
    sessionCaps: normalizeSessionCaps(raw.sessionCaps), // 记录11 §5.3：矩阵归一（垃圾键丢弃/缺省跟随工作区）
  };
}

/** 配置对象 → config.json 文本（2026-12-30 小主约定：所有 json 落盘文件统一两空格缩进换行格式） */
export function toFile(configObj) {
  return JSON.stringify(configObj, null, 2);
}
