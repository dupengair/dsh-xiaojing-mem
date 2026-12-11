// src/engine/distill/missCheck.js —— 漏写检测子模块（F9）
// 设计：docs/12 §10.5 —— 只在每日首轮唤起（壳层控频）；台账昨天无 diary → 提醒一次，不催第二次
// （missCheckNotified 记「已提醒的漏写日」，一次性标记）

import { dateLocal } from './diary.js';

export function createMissCheck({ readLedger, saveLedger, now }) {
  /**
   * onNewDayCheck() → { 漏写: bool, day? }
   *  - 昨天=now-1 天的本地日期；台账 diary 里无该日记录 → 漏写
   *  - missCheckNotified 已等于昨天日期 → 本轮已提醒过 → false（不催第二次）
   *  - 标记写台账恰一次（漏写才标；正常不标）
   */
  return function onNewDayCheck() {
    const d = now();
    const yesterday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
    const day = dateLocal(yesterday);
    const led = readLedger();
    const hasDiary = (led?.diary ?? []).some((e) => String(e.at || '').slice(0, 10) === day);
    if (hasDiary) return { 漏写: false };
    if (led?.missCheckNotified === day) return { 漏写: false }; // 已提醒过，不催第二次
    saveLedger({ ...led, missCheckNotified: day });
    return { 漏写: true, day };
  };
}
