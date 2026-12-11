// src/engine/distill/goodnight.js —— 晚安词命中（代码管触发，F9 讨论稿疑点1 定稿词表）
// 半场告别（晚上见/回聊/等下见/待会儿见）一律不含（2026-11-21「晚上见不触发」定稿的词表实现）
const SHORT_WORDS = ['晚安', '睡了', '安了', '好梦']; // 短词带长度闸（≤8 字），防长句误伤
const LONG_WORDS = ['good night', 'goodnight'];        // 英文词不限长度

/**
 * 工厂：createGoodnightSignal({ readLedger, now })
 * 返回 onGoodnightSignal(text, isLast) → bool
 *  - isLast=false：词命中但后面还有话 → false
 *  - 台账当天已有 diary → false（写过了不再递纸条）
 */
export function createGoodnightSignal({ readLedger, now }) {
  const localDate = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return function onGoodnightSignal(text, isLast) {
    if (typeof text !== 'string' || !isLast) return false;
    const lower = text.toLowerCase();
    const hit = LONG_WORDS.some((w) => lower.includes(w))
      || (SHORT_WORDS.some((w) => lower.includes(w)) && text.length <= 8);
    if (!hit) return false;
    const led = readLedger();
    const today = localDate(now());
    const written = (led?.diary ?? []).some((d) => String(d.at || '').slice(0, 10) === today);
    return !written;
  };
}
