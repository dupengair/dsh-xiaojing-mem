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

export function createLint({ getMemories, lexicon, checkIntegrity, freezeLayer, saveReport, waterline, readLedger, saveLedger, now, diaryIo, archiveStats, personaState, personaOversize }) {
  /**
   * runLint({ trigger }) → { ok, waterline, tag, pearlCheck, diaryIssues, sections, actions, report }
   *  - waterline: { count, level: 'ok'|'soft'|'hard'|'sediment', notified }
   *    阈值（V1 围栏）：≥200 soft / ≥400 soft 强提醒 / ≥500 hard（标红+台账 waterline+提醒，不冻结）/ ≥3000 sediment 沉淀告警（PF14 C-4）
   *  - tag: { proposals } 生词提案（只列不改）
   *  - pearlCheck: { missing, dupPearls } 台账珍珠 id 已不在活跃库（被取代/丢失）/ 同颗多篇重复（重建近似推导可能误捡，F15-D34）→ 列出待小主定夺
   *  - emptyCheck: { lost, emptyLayers } 空库交叉核对——lost=true=水位 0 + l1 文件不在 + 台账有珍珠（疑似丢失，只报不冻）；emptyLayers=空库层清单（2026-12-28 小主拍板）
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
    // ③ 全层体检（唯一 freeze 触发点；真接线逐层——mock 无参也能兼容；
    // F15-D34：ledger 退出体检——台账已无 sig/冻结链（可重建缓存），checkIntegrity 只覆盖 l0-l3）
    const LS5 = ['l0', 'l1', 'l2', 'l3'];
    const chks = LS5.map((l) => { const r = checkIntegrity(l); return r && r.layer === undefined ? { ...r, layer: l } : r; });
    const bad = chks.find((r) => r && r.ok === false && r.layer);
    let freeze = null;
    if (bad) {
      freezeLayer?.(bad.layer, 'lint-体检发现损坏');
      freeze = { layer: bad.layer, reason: 'lint-体检发现损坏' };
    }
    // F-15 v2（2026-12-23 小主拍板）：未锚定层列出提醒（内容完好只是缺指纹；修复按钮挂遗留，先报告）
    const unanchored = chks.filter((r) => r && r.unanchored && r.layer).map((r) => r.layer);
    sections.push('check');
    // ④ 珍珠台账核对（只列不删）+ 去重兜底（F15-D34：rebuildLedger 词面近似推导可能把同颗珍珠列进多篇——列出待小主定夺）
    const led = readLedger();
    const liveIds = new Set(mems.filter((m) => (m.status ?? 'active') === 'active').map((m) => m.id)); // F14-R1-D19：只认 active（deleted 墓碑≠在库）
    const missing = [];
    const seenIds = new Map(); // id → 出现篇数
    for (const p of led?.pearls ?? []) {
      const idsHere = new Set(p.memoryIds ?? []); // 同篇内去重
      for (const id of idsHere) {
        seenIds.set(id, (seenIds.get(id) ?? 0) + 1);
        if (!liveIds.has(id)) missing.push(id); // F14-R2-D03：只认 active（deleted 墓碑≠在库）
      }
    }
    const dupPearls = [...seenIds.entries()].filter(([, n]) => n > 1).map(([id]) => id);
    sections.push('pearlCheck');
    // ④b 空库交叉核对（2026-12-28 小主拍板）：主文件被整删时 checkIntegrity 按空库放行是盲区——
    // 用单次巡检内部交叉证据定性质（不依赖历史报告，每次巡检独立）：水位 0 + l1 文件不在 + 台账有珍珠 = 自相矛盾 → l1 疑似丢失。
    // 只列出不冻结：疑似丢失≠内容损坏（freeze 口径不动）；l3 空库是自愈层正常态，如实报。
    // 已知盲区（CR P2-5 申报，2026-12-28）：l1.json 与台账同丢（或台账损坏触发 rebuildLedger 以空库重算清掉珍珠）时证据消失、信号失效；
    // 候选补强=checkIntegrity empty 时带出 l1.sig 指纹存在性（曾有真身即可定性），口径变化留小主拍板，暂不实现。
    const emptyLayers = LS5.filter((l) => chks.find((r) => r && r.layer === l)?.empty === true);
    // 珍珠「颗」数：台账一篇日记一条、每篇 1~3 颗（CR P1-1：pearls.length 是篇数，用户可见数字必须是颗数）
    const pearlCount = (led?.pearls ?? []).reduce((n, p) => n + (p.memoryIds?.length ?? 0), 0);
    const l1Lost = count === 0 && emptyLayers.includes('l1') && (led?.pearls?.length ?? 0) > 0;
    sections.push('emptyCheck');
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
    // ⑥ 软删体量（deleted 条目：风险敞口=已删未恢复的原文——体量可见可管；缺省=装配未接，跳过）
    const arch = archiveStats?.() ?? null;
    if (arch) sections.push('archiveAudit');
    // ⑦ 人格源文件状态（§4.5 真机反馈②，2026-12-27 小主：缺失/为空巡检要报出来——
    // l0 层数据面有默认卡兜底不算损坏，但用户视角「装的是默认人格」必须可见可查；缺省=装配未接，跳过不谎报）
    const ST_ZH = { missing: '缺失', empty: '为空', truncated: '被截空（有历史指纹）', bad: '格式异常' };
    const personaIssue = personaState ? personaState() : 'ok';
    const personaBad = personaIssue !== 'ok';
    // CR-P2-02（W6B8）：单区超限存量预警——ok 态但某半区 >2000 字的旧源，保存/恢复默认被拒且
    // 产物重生成失败时静默回退默认卡注入，用户无感；巡检必须把这事亮出来
    const personaOver = !personaBad && personaOversize ? personaOversize() : null;
    if (personaState) sections.push('persona');
    // 报告落盘 + 台账
    const d = now();
    const rel = `reports/lint-${stampLocal(d)}.md`;
    const lines = [
      `# Lint 巡检报告 ${stampLocal(d)}`,
      '',
      `- 触发：${trigger ?? 'manual'}`,
      `- 水位：${count} 条（${level}${level === 'hard' ? '，**硬线告警**' : level === 'soft' ? '，软提醒' : ''}）`,
      `- tag 提案（只列不改，待小主定夺）：${proposals.length ? proposals.join('、') : '无'}`,
      `- 全层体检：${freeze ? `**发现损坏 ${freeze.layer}，已冻结，待小主处理**` : '全部正常'}${unanchored.filter((l) => l !== freeze?.layer).length ? `（另有未锚定层：${unanchored.filter((l) => l !== freeze?.layer).join('、')}——指纹缺失，写入后会自动补上${freeze ? '；上面已冻结层与其无关，勿删其指纹' : ''}）` : ''}`,
      ...(l1Lost || emptyLayers.length ? [`- 空库核对：${l1Lost ? `**水位 0 条但台账有 ${pearlCount} 颗珍珠——l1 记忆库疑似丢失/被删，请检查 l1_memory/ 目录（若有备份，可在迁移页「回滚」找回）**` : `空库层：${emptyLayers.map((l) => `${l}${l === 'l0' ? '（见上方人格行）' : l === 'l2' ? '（尚无日记）' : l === 'l3' ? '（自愈层，正常）' : ''}`).join('、')}`}`] : []),
      `- 珍珠核对：${missing.length ? `失联珍珠 ${missing.join('、')}（待小主定夺）` : '全部在库'}${dupPearls.length ? `；多篇重复 ${dupPearls.join('、')}（重建近似推导可能误捡，待定夺）` : ''}`,
      ...(diaryIo?.list ? [`- 日记清点：${diaryIssues.length ? `**${diaryIssues.length} 篇异常（${diaryIssues.map((i) => `${i.file}:${i.issue}`).join('、')}）**` : `${led?.diary?.length ?? 0} 篇全部在位可读`}`] : []),
      ...(arch ? [`- 隔离区（已删除视图）：${arch.count} 条软删条目（占全库 ${arch.total ? Math.round((arch.count / arch.total) * 100) : 0}%）`] : []),
      ...(personaState ? [`- 人格源文件：${personaBad ? `**${ST_ZH[personaIssue] ?? personaIssue}（未初始化，记忆注入用内置默认人格）——常规页可一键生成或按指引手建**` : personaOver ? `**单区超限（上半 ${personaOver.top} 字／下半 ${personaOver.bottom} 字，上限各 2000）——人格页保存/恢复默认会被拒，超限半区注入用内置默认人格；请去人格页删减**` : '正常'}`] : []),
    ];
    saveReport?.(rel, lines.join('\n'));
    const at = d.toISOString?.() ?? stampLocal(d);
    const lintRec = { ...(led?.lint ?? {}), lastRunAt: at, lastReport: rel }; // §4.3：台账记最近一次报告路径（设置页常驻展示）
    if (level === 'hard' || level === 'sediment') lintRec.waterline = count; // 硬线/沉淀告警记账（台账口径）
    saveLedger({ ...led, lint: lintRec });
    return { ok: true, waterline: { count, level, notified }, tag: { proposals }, pearlCheck: { missing, dupPearls }, emptyCheck: { lost: l1Lost, emptyLayers }, diaryIssues, archiveStats: arch, unanchored, persona: personaState ? { state: personaIssue, bad: personaBad, oversize: personaOver ?? undefined } : undefined, sections, actions: { freeze }, report: rel };
  };
}
