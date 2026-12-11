// src/engine/distill/diary.js —— 日记子模块（F9）
// 混合制铁律：内容=大脑给（content 原样，不拼模板）；触发/保险=代码
// 设计：docs/12 §10.2 —— 文件名 <yyyy-mm-ddTHH_mm_ss-日记>.md（nowClock 注入）、
// 落盘走 writeGuarded('l2') 全套保险、台账记 diary 一笔、同日拒绝第二篇（疑点2）

/** Date → 'yyyy-mm-ddTHH_mm_ss'（本地时区，壳注入时钟） */
export function stampLocal(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}_${p(d.getMinutes())}_${p(d.getSeconds())}`;
}

/** Date → 'yyyy-mm-ddTHH:mm:ss'（本地时区 ISO 风格，台账 at 口径——slice(0,10) 即同日判定） */
export function isoLocal(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** Date → 'yyyy-mm-dd'（本地时区） */
export function dateLocal(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function createDiary({ writeGuarded, readLedger, saveLedger, now }) {
  /**
   * diary({ content }) → { ok, file? , reason? }
   *  - content 缺失/空白 → 参数校验拒绝
   *  - 同日已有 diary（台账 at 同日）→ { ok:false, reason:'already-written' }（一晚一篇）
   *  - writeGuarded 失败 → { ok:false }，台账不记（不骗成功）
   *  - 成功 → 台账 diary.push({ at: now ISO, file })，saveLedger 恰一次
   */
  return function diary({ content } = {}) {
    if (typeof content !== 'string' || content.trim() === '') return { ok: false, reason: 'empty-content' };
    const d = now();
    const file = `${stampLocal(d)}-日记.md`;
    const led = readLedger();
    const today = dateLocal(d);
    if ((led?.diary ?? []).some((e) => String(e.at || '').slice(0, 10) === today)) {
      return { ok: false, reason: 'already-written' };
    }
    const w = writeGuarded('l2', content);
    if (!w?.ok) return { ok: false, reason: w?.reason ?? 'write-failed' };
    saveLedger({ ...led, diary: [...(led?.diary ?? []), { at: isoLocal(d), file }] });
    return { ok: true, file };
  };
}
