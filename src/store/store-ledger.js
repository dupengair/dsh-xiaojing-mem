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
// L1 批（2026-12-11 小主批 F2-05 闭环）：数组键补元素级校验——坏元素丢弃不株连（形状不对的单条滤掉，整键不动）。
const LEDGER_TYPES = {
  diary: isArray, pearls: isArray, import: isArray,
  lint: isObj, waterlineNotified: isObj, persona: isObj, quota: isObj,
  missCheckNotified: isNullStr,
};

// 元素级形状校验（坏单条丢弃；好元素保留——「宁可台账瘦一点，不让毒元素流入引擎」）
const goodDiary = (e) => isObj(e) && isNullStr(e.file) === true && typeof e.file === 'string' && isNullStr(e.at) === true && typeof e.at === 'string';
const goodPearl = (e) => isObj(e) && typeof e.diaryFile === 'string' && isArray(e.memoryIds);
const goodImport = (e) => isObj(e) && typeof e.at === 'string' && typeof e.source === 'string'
  && typeof e.imported === 'number' && Number.isFinite(e.imported)
  && typeof e.skipped === 'number' && Number.isFinite(e.skipped);
const LEDGER_ELEMENTS = { diary: goodDiary, pearls: goodPearl, import: goodImport };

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
    diary: filterElems(raw.diary, LEDGER_ELEMENTS.diary) ?? DEFAULT_LEDGER.diary,
    pearls: filterElems(raw.pearls, LEDGER_ELEMENTS.pearls) ?? DEFAULT_LEDGER.pearls,
    lint: { ...DEFAULT_LEDGER.lint, ...(raw.lint ?? {}) },
    waterlineNotified: raw.waterlineNotified ?? DEFAULT_LEDGER.waterlineNotified,
    missCheckNotified: raw.missCheckNotified ?? DEFAULT_LEDGER.missCheckNotified,
    persona: { ...DEFAULT_LEDGER.persona, ...(raw.persona ?? {}) },
    quota: { ...DEFAULT_LEDGER.quota, ...(raw.quota ?? {}) },
    import: filterElems(raw.import, LEDGER_ELEMENTS.import) ?? DEFAULT_LEDGER.import,
  };
}

/** 数组键元素级过滤：好元素保留、坏元素丢弃（不抛错不株连） */
function filterElems(arr, good) {
  if (!isArray(arr)) return arr;
  return arr.filter(good);
}

/** 台账对象 → ledger.json 文本（F15-D15：缩进多行，人可读；fromFile 只看 JSON.parse 结果，不受排版影响） */
export function toFile(ledgerObj) {
  return JSON.stringify(ledgerObj, null, 2);
}

// ---- F15-D34 台账重建（docs/12 §11.9，2026-12-22 小主拍板）----
// 台账=可重建的衍生缓存：全部内容能从 l1/l2 现状推导。本函数=纯推导零 IO
// （diary/ 目录读、l1 条目读由装配层注入），推导结果近似即诚实（珍珠防重降级由 lint 去重兜底）。

/** 日记文件名前缀 <yyyy-mm-ddTHH_mm_ss> → ISO at；解析不出= null（调用方兜底导入时刻） */
const atFromDiaryName = (f) => {
  const m = String(f).match(/^(\d{4}-\d{2}-\d{2})T(\d{2})_(\d{2})_(\d{2})/);
  return m ? `${m[1]}T${m[2]}:${m[3]}:${m[4]}` : null;
};

/** 词面近似匹配：l1 条目正文（去空白）作为子串出现在日记正文里即算「这篇捡过这颗」 */
const diaryMentions = (diaryText, entryText) => {
  const t = String(entryText ?? '').trim();
  return t.length > 0 && String(diaryText ?? '').includes(t);
};

/**
 * rebuildLedger({ diaryFiles, diaryTexts, memories, now }) → 台账对象
 * - diary：diary/ 目录文件名清单推导 [{file, at}]（at=文件名时间戳，解析不出用 now）
 * - pearls：日记正文 ↔ l1 活跃条目词面近似推导 [{diaryFile, memoryIds}]（fromDiary 字段不加的既定口径）
 * - 提醒标记清零（waterlineNotified/missCheckNotified）——重建影响=首日可能多提醒一次，无害（小主拍板）
 * - quota/import 不推导：quota 当日计数清零自愈；import 导入史属事实记录，重建即丢弃（台账降级的既定代价）
 */
export function rebuildLedger({ diaryFiles = [], diaryTexts = {}, memories = [], now } = {}) {
  const nowIso = now ?? new Date().toISOString();
  const diary = diaryFiles.map((file) => ({ file, at: atFromDiaryName(file) ?? nowIso }));
  const pearls = [];
  for (const file of diaryFiles) {
    const text = diaryTexts[file];
    if (!text) continue; // 正文读不到的日记不硬凑（宁瘦不谎）
    const memoryIds = (Array.isArray(memories) ? memories : [])
      .filter((m) => (m.status ?? 'active') === 'active' && diaryMentions(text, m.text))
      .map((m) => m.id);
    if (memoryIds.length > 0) pearls.push({ diaryFile: file, memoryIds });
  }
  return {
    ...DEFAULT_LEDGER,
    diary,
    pearls,
    waterlineNotified: {},
    missCheckNotified: null,
  };
}
