// store/store-config.js —— config.json 格式转换（不入备份包；纯格式零 IO）
// 依据：docs/12 §5.5：{layers:{l0..l3 bool}, waterline:{soft1,soft2,hard}, quota}。
// 写方只有设置页（读多写少、写方单一），本文件只管格式与数值校验。

export const DEFAULT_CONFIG = {
  layers: { l0: true, l1: true, l2: true, l3: true },
  waterline: { soft1: 200, soft2: 400, hard: 500 },
  quota: 8,
  recallDebug: false, // §2.2 维测批（2026-12-27 小主定稿）：召回观测记录开关（logs/召回记录-<时间>.log）
};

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
  };
}

/** 配置对象 → config.json 文本 */
export function toFile(configObj) {
  return JSON.stringify(configObj);
}
