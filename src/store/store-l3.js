// store/store-l3.js —— L3 旁听日志格式转换（jsonl 行式，纯格式零 IO）
// 依据：docs/12 §5.5：首行 {"_meta":{version,createdAt}}，后续每行 {"at","session","role","text"} 紧凑单行。
// 口径 J：坏行抛错带行号，不静默跳过——取证证据层宁可炸不可吞。

function fail(cause, line) {
  const err = new Error(`l3 fromFile 失败：${cause}${line ? `（第 ${line} 行）` : ''}`);
  err.cause = { layer: 'l3', op: 'fromFile', cause, line };
  throw err;
}

/** 行数组 → jsonl 文本（首行 _meta，紧凑单行，无空行） */
export function toFile(rows, { version = 1, createdAt } = {}) {
  const meta = JSON.stringify({ _meta: { version, createdAt } });
  return [meta, ...rows.map((r) => JSON.stringify(r))].join('\n');
}

/** jsonl 文本 → {meta, rows}；空文件 → {meta:null, rows:[]}；空行跳过；坏行抛错带行号 */
export function fromFile(text) {
  if (text.trim().length === 0) return { meta: null, rows: [] };
  const lines = text.split('\n');
  let meta = null;
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.trim().length === 0) continue; // 空行跳过
    let obj;
    try {
      obj = JSON.parse(raw);
    } catch {
      fail('不是合法 JSON', i + 1);
    }
    if (obj && obj._meta !== undefined) {
      meta = obj._meta;
    } else {
      rows.push(obj);
    }
  }
  return { meta, rows };
}
