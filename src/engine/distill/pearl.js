// src/engine/distill/pearl.js —— 捡珍珠子模块（F9）
// 设计：docs/12 §10.3 —— 珍珠内容由大脑直接给出（代码不解析日记正文）；走 write.addMemory 业务口；
// 时序硬约束：台账当天无 diary 记录 → 拒绝（防「捡了珍珠忘了写日记」）；一篇日记只捡一次；
// 1~3 颗上限；台账 pearls 记 { at, diaryFile, ids }（ids=addMemory 返回的真 id）

import { dateLocal } from './diary.js';

export function createPearl({ addMemory, readLedger, saveLedger, now }) {
  /**
   * pearl({ contents, importance? }) → { ok, ids?, reason? }
   *  - contents 数组 1~3 条；>3 → too-many（宁少勿滥）
   *  - 台账当天无 diary → no-diary（时序硬约束）
   *  - 当天日记已捡过 → already-pearled（一篇只捡一次）
   *  - 逐条 await addMemory({ content, importance })，任一失败 → 中止并报 pearled/失败位次
   *  - 成功 → 台账 pearls.push({ at, diaryFile, ids })，saveLedger 恰一次
   */
  return async function pearl({ contents, importance } = {}) {
    if (!Array.isArray(contents) || contents.length === 0) return { ok: false, reason: 'empty-contents' };
    if (contents.length > 3) return { ok: false, reason: 'too-many' };
    const d = now();
    const led = readLedger();
    const today = dateLocal(d);
    const todayDiary = (led?.diary ?? []).find((e) => String(e.at || '').slice(0, 10) === today);
    if (!todayDiary) return { ok: false, reason: 'no-diary' };
    if ((led?.pearls ?? []).some((p) => p.diaryFile === todayDiary.file)) {
      return { ok: false, reason: 'already-pearled' };
    }
    const ids = [];
    for (let i = 0; i < contents.length; i++) {
      const r = await addMemory({ text: String(contents[i]), ...(importance !== undefined ? { importance } : {}) }); // 参数名=text（F7 口径；{content} 是 F9-F11 集成缝隙，mock addMemory 曾掩护）
      if (!r?.ok) return { ok: false, reason: 'add-failed', pearled: ids, failedAt: i };
      ids.push(r.id);
    }
    // F14-R2-D02：await addMemory 期间 enrich 异步回填可能 saveLedger——台账记账前必须重读最新快照（mut1 同款教训），否则 pearls 记账被覆盖丢失
    const ledNow = readLedger();
    saveLedger({
      ...ledNow,
      pearls: [...(ledNow?.pearls ?? []), { at: todayDiary.at, diaryFile: todayDiary.file, memoryIds: ids }], // F14-R2-D03：台账权威形状 {diaryFile, memoryIds}（store-ledger 元素校验），原 ids 键被静默丢弃——pearls 永远存不进，真 fs 冒烟抓出
    });
    return { ok: true, ids, diaryFile: todayDiary.file };
  };
}
