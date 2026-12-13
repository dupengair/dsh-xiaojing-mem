// src/engine/distill/lint.js —— Lint 巡检子模块（F9）
// 设计：docs/12 §10.4 + 讨论稿疑点2/3 定稿 ——
// 触发三路（设置页按钮/水位软提醒/硬线）；四成员固定顺序：水位 → tag → 全层体检 → 珍珠台账核对；
// 报告落 reports/lint-<时间戳>.md + 台账 lint.lastRunAt；
// freeze 只由「体检发现层损坏」触发（水位/tag/珍珠核对永不 freeze——水位高只是该收拾，不是数据危险）；
// tag 提案只列不改词典（小主是法官）；珍珠核对只列出（小主定夺）

import { stampLocal } from './diary.js';

// 简易中文 2-gram 提词（只服务 tag 提案；词面召回主词典在 recall-core/lexicon.js，职责不同不混用）
function grams(text) {
  const t = String(text || '').replace(/[^\u4e00-\u9fa5a-zA-Z0-9]+/g, ' ');
  const out = new Set();
  for (const seg of t.split(' ')) {
    if (seg.length < 2) continue;
    for (let i = 0; i < seg.length - 1; i++) out.add(seg.slice(i, i + 2));
  }
  return out;
}

export function createLint({ getMemories, lexicon, checkIntegrity, freezeLayer, saveReport, waterline, readLedger, saveLedger, now, diaryIo, archiveStats }) {
  /**
   * runLint({ trigger }) → { ok, waterline, tag, pearlCheck, diaryIssues, sections, actions, report }
   *  - waterline: { count, level: 'ok'|'soft'|'hard'|'sediment', notified }
   *    阈值（V1 围栏）：≥200 soft / ≥400 soft 强提醒 / ≥500 hard（标红+台账 waterline+提醒，不冻结）/ ≥3000 sediment 沉淀告警（PF14 C-4）
   *  - tag: { proposals } 生词提案（只列不改）
   *  - pearlCheck: { missing } 台账珍珠 id 已不在活跃库（被取代/丢失）→ 列出待小主定夺
   *  - diaryIssues: [{file, issue}] #16 入网锁——日记正本清点核对（missing/unreadable）；diaryIo 缺省跳过
   *  - actions.freeze: 体检发现损坏层才 freeze；否则 null
   */
  return function runLint({ trigger } = {}) {
    const mems = getMemories() ?? [];
    const sections = [];
    // ① 水位
    const count = mems.length;
    const wl = waterline ?? { soft1: 200, soft2: 400, hard: 500, sediment: 3000 }; // F14-D-10：config 接线，缺省=V1 围栏
    const level = count >= wl.sediment ? 'sediment' : count >= wl.hard ? 'hard' : count >= wl.soft1 ? 'soft' : 'ok';
    const notified = level !== 'ok';
    sections.push('waterline');
    // ② tag 提案（生词 = 记忆高频词不在词典；只列不改）
    const dict = new Set((lexicon ?? []).flatMap((w) => grams(w)));
    const freq = new Map();
    for (const m of mems) for (const g of grams(m.text ?? m.content ?? '')) if (!dict.has(g)) freq.set(g, (freq.get(g) ?? 0) + 1); // text=F7 口径（content 是 F9 mock 旧名，兼容读）
    const proposals = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([g]) => g);
    sections.push('tag');
    // ③ 全层体检（唯一 freeze 触发点；真接线逐层——mock 无参也能兼容；ledger 五对象，C-13/PF14.5b 疑点②）
    const LS5 = ['l0', 'l1', 'l2', 'l3', 'ledger'];
    const chks = LS5.map((l) => { const r = checkIntegrity(l); return r && r.layer === undefined ? { ...r, layer: l } : r; });
    const bad = chks.find((r) => r && r.ok === false && r.layer);
    let freeze = null;
    if (bad) {
      freezeLayer?.(bad.layer, 'lint-体检发现损坏');
      freeze = { layer: bad.layer, reason: 'lint-体检发现损坏' };
    }
    sections.push('check');
    // ④ 珍珠台账核对（只列不删）
    const led = readLedger();
    const liveIds = new Set(mems.filter((m) => (m.status ?? 'active') === 'active').map((m) => m.id)); // F14-R1-D19：只认 active（deleted 墓碑≠在库）
    const missing = [];
    for (const p of led?.pearls ?? []) {
      for (const id of p.memoryIds ?? []) if (!liveIds.has(id)) missing.push(id); // F14-R2-D03：同形状修正（原 p.ids 一直读空，墓碑核对空转）
    }
    sections.push('pearlCheck');
    // ⑤ 日记正本清点（#16 入网锁，2026-12-11 定案；diaryIo 缺省=装配未接，跳过不谎报）
    const diaryIssues = [];
    if (diaryIo?.list) {
      const have = new Set(diaryIo.list() ?? []);
      for (const e of led?.diary ?? []) {
        if (!have.has(e.file)) diaryIssues.push({ file: e.file, issue: 'missing' });
        else if (!(diaryIo.read(e.file) ?? '').trim()) diaryIssues.push({ file: e.file, issue: 'unreadable' });
      }
      sections.push('diaryAudit');
    }
    // ⑥ 冷宫体量（P4/L-02：archive 只增不减，风险敞口=已删未恢复的原文——体量可见可管；缺省=装配未接，跳过）
    const arch = archiveStats?.() ?? null;
    if (arch) sections.push('archiveAudit');
    // 报告落盘 + 台账
    const d = now();
    const rel = `reports/lint-${stampLocal(d)}.md`;
    const lines = [
      `# Lint 巡检报告 ${stampLocal(d)}`,
      '',
      `- 触发：${trigger ?? 'manual'}`,
      `- 水位：${count} 条（${level}${level === 'hard' ? '，**硬线告警**' : level === 'soft' ? '，软提醒' : ''}）`,
      `- tag 提案（只列不改，待小主定夺）：${proposals.length ? proposals.join('、') : '无'}`,
      `- 全层体检：${freeze ? `**发现损坏 ${freeze.layer}，已冻结，待小主处理**` : '全部正常'}`,
      `- 珍珠核对：${missing.length ? `失联珍珠 ${missing.join('、')}（待小主定夺）` : '全部在库'}`,
      ...(diaryIo?.list ? [`- 日记清点：${diaryIssues.length ? `**${diaryIssues.length} 篇异常（${diaryIssues.map((i) => `${i.file}:${i.issue}`).join('、')}）**` : `${led?.diary?.length ?? 0} 篇全部在位可读`}`] : []),
      ...(arch ? [`- 隔离区（冷宫）：${arch.count} 条原文 / ${arch.files} 个月卷（已删除未恢复的原文存放处，只增不减）`] : []),
    ];
    saveReport?.(rel, lines.join('\n'));
    const at = d.toISOString?.() ?? stampLocal(d);
    const lintRec = { ...(led?.lint ?? {}), lastRunAt: at, lastReport: rel }; // §4.3：台账记最近一次报告路径（设置页常驻展示）
    if (level === 'hard' || level === 'sediment') lintRec.waterline = count; // 硬线/沉淀告警记账（台账口径）
    saveLedger({ ...led, lint: lintRec });
    return { ok: true, waterline: { count, level, notified }, tag: { proposals }, pearlCheck: { missing }, diaryIssues, archiveStats: arch, sections, actions: { freeze }, report: rel };
  };
}
