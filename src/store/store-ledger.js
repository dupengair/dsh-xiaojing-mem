// store/store-ledger.js —— 台账格式转换（库根 ledger.json；纯格式零 IO）
// 依据：docs/12 §5.5 + 蓝图 1.8 定案 H（遗留 #4）：台账=索引+记账本，不存任何正文；
// 服务 write/distill/lint/persona/import 多方，入口收拢一处（读-改-写事务归 F5 writeGuarded）。
// 键清单：diary / pearls / lint / waterlineNotified / missCheckNotified / persona / quota / import

export const DEFAULT_LEDGER = {
  diary: [], // [{file, at}]——哪晚写了哪篇（文件名+时间戳），不存正文
  pearls: [], // [{diaryFile, memoryIds}]——哪篇捡过、捡了哪几颗 id
  lint: { lastRunAt: null, lastReport: null },
  waterlineNotified: {}, // 一次性标记：{soft1: true, ...}
  missCheckNotified: null, // 次日查漏已提醒标记
  persona: { generatedAt: null },
  quota: { day: null, count: 0 }, // 当日写入计数（配额 8/天）
  import: [], // [{at, source, imported, skipped}]
};

function fail(cause) {
  const err = new Error(`ledger fromFile 失败：${cause}`);
  err.cause = { layer: 'ledger', op: 'fromFile', cause };
  throw err;
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isArray = (v) => Array.isArray(v);
const isNullStr = (v) => v === null || typeof v === 'string';

// 八键最小类型校验表（R1.8 F-09：索引坏了全家失忆，坏类型不许静默流入引擎）
// 二轮 CR F2-05 留档：只查顶层类型不查数组元素形状（diary 元素缺 file/at 等）——
//   元素级校验归 F5 writeGuarded 读-改-写事务层，格式层保持「薄」。
const LEDGER_TYPES = {
  diary: isArray, pearls: isArray, import: isArray,
  lint: isObj, waterlineNotified: isObj, persona: isObj, quota: isObj,
  missCheckNotified: isNullStr,
};

/** ledger.json 文本 → 台账对象（缺键补默认、多余键保留、已定义键查型） */
export function fromFile(text) {
  let raw;
  try {
    raw = text.trim().length === 0 ? {} : JSON.parse(text);
  } catch {
    fail('不是合法 JSON');
  }
  for (const [k, check] of Object.entries(LEDGER_TYPES)) {
    if (raw[k] !== undefined && raw[k] !== null && !check(raw[k])) fail(`${k} 类型不对`);
  }
  return {
    ...raw, // 多余键保留（放最前：已定义键用下面的合并结果覆盖）
    diary: raw.diary ?? DEFAULT_LEDGER.diary,
    pearls: raw.pearls ?? DEFAULT_LEDGER.pearls,
    lint: { ...DEFAULT_LEDGER.lint, ...(raw.lint ?? {}) },
    waterlineNotified: raw.waterlineNotified ?? DEFAULT_LEDGER.waterlineNotified,
    missCheckNotified: raw.missCheckNotified ?? DEFAULT_LEDGER.missCheckNotified,
    persona: { ...DEFAULT_LEDGER.persona, ...(raw.persona ?? {}) },
    quota: { ...DEFAULT_LEDGER.quota, ...(raw.quota ?? {}) },
    import: raw.import ?? DEFAULT_LEDGER.import,
  };
}

/** 台账对象 → ledger.json 文本 */
export function toFile(ledgerObj) {
  return JSON.stringify(ledgerObj);
}
