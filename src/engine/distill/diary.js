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

export function createDiary({ writeGuarded, readLedger, saveLedger, now, diaryDir, io }) {
  /**
   * diary({ content }) → { ok, file?, mirror?, reason? }
   * #16 双写定案（2026-12-11 小主双签，docs/12 §10.2）：
   *  - content 缺失/空白 → 参数校验拒绝
   *  - 同日已有 diary（台账 at 同日）→ { ok:false, reason:'already-written' }（一晚一篇）
   *  - ①正本：io.writeAtomic(diaryDir/file, content) 原子写（临时→改名）；失败 → { ok:false, reason:'diary-write-failed' }，
   *    镜像零调用、台账不记（顺序锁：先正本后镜像，失败即中止）
   *  - ②镜像：writeGuarded('l2', content) 全套保险照旧；失败宽容 → ok:true mirror:false，台账照记（正本已安全落盘，lint 兜底）
   *  - 成功 → 台账 diary.push({ at, file })，saveLedger 恰一次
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
    if (io?.writeAtomic) {
      try {
        io.writeAtomic(`${diaryDir}/${file}`, content); // ①正本（独立文件，一生写一次）
      } catch {
        return { ok: false, reason: 'diary-write-failed' };
      }
    }
    const w = writeGuarded('l2', content); // ②镜像（层保险）
    const mirror = w?.ok === true;
    saveLedger({ ...led, diary: [...(led?.diary ?? []), { at: isoLocal(d), file }] });
    return { ok: true, file, mirror };
  };
}
