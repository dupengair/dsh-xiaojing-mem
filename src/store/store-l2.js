// store/store-l2.js —— L2 日记格式转换（markdown 直通，纯格式零 IO）
// 依据：docs/12 §5.5 + 蓝图 1.8：日记格式自由是铁律，无外壳无结构可校验——近乎原样字符串。
// 每篇日记一个独立 md 文件（<yyyy-mm-ddTHH_mm_ss-日记>.md），本文件不管寻址与落盘。

/** 日记 markdown → 落盘文本（直通） */
export function toFile(markdown) {
  return markdown;
}

/** 落盘文本 → 日记 markdown（直通） */
export function fromFile(text) {
  return text;
}
