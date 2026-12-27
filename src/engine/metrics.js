// src/engine/metrics.js —— §2.2 维测批（2026-12-27 小主定稿）：B 级在线指标计算 + 轮块日志解析
// docs/记录11 §2.2.1 B1~B6 / §2.2.2 轮块五要素 / §2.2.4 实现落点。
// 纯函数零 IO：输入 = { traces, blocks, memById, render, budget }，输出 = 指标对象；报表渲染单独导出。
// 口径：
//   B1 注入一致性 = 轮块里记录的注入全文 vs render(picked 条目, 当轮时间) 重构逐字比对——
//     只对「trace 尚在（query+at 均能对上）」的轮次参与比对（traces FIFO 100 会挤掉老轮，缺失的轮不计入，报表注明参与轮数）。
//   B2 完整性 = trace 缺 query/picked/rows 的计数（全 traces）。
//   B3 consumed 率 = state==='consumed' / picked.length>0 的 trace 数（命中轮才谈得上被用上）。
//   B4 gate 拦截率 = !gate.passed / 全部 trace。
//   B5 落选原因分布 = rows[].reason 计数（weak/duplicate/budget/mercy/hard_gate/below_threshold/pending）。
//   B6 注入负载 = 平均命中条数（traces picked）、平均注入字数（blocks injected）、预算打满率（注入字数 ≥ budget-50）。
//   阈值刻意不预设（定稿原文）：B3/B4 只出观测值，异常线等真机基线再定。

const BUDGET_SLACK = 50; // 打满判定余量：注入字数 ≥ BUDGET-50 视为预算打满

// W6B5 块头/段标记劫持防御（真机实证 2026-12-27 轮块 #8 B1 假阳性）：query/reply 是模型自由文本，
// 可能逐字包含「======== 轮块 #N @ … ========」顶格行或「[注入全文]」段标记行（小主贴 log 原文实锤）
// ——parse 逐行扫时会被截断成假块/错段。CR C1 修订：对「行首空格 或 `[` 或 `=`」统一加前导空格、
// 收行时凡行首是空格即剥一层——写侧所有空格开头行必然是转义产物，严格对称互逆
//（'=x'→' =x'→'=x'、' =x'→'  =x'→' =x'）。块头/段标记行由模板顶格生成不经转义，判定只认顶格原行。
const escapeLine = (l) => (/^[ =\[]/.test(l) ? ` ${l}` : l);
const unescapeLine = (l) => (/^ /.test(l) ? l.slice(1) : l);

/** 轮块日志文本 → blocks[{ no, at, query, injected, hits:[{id,text}], reply }]（坏块跳过不抛） */
export function parseRecallLog(text) {
  if (!text) return [];
  const blocks = [];
  let cur = null; // 当前块 { no, at, sec }
  for (const line of String(text).split('\n')) {
    const head = line.match(/^={4,}\s*轮块\s*#\s*(\d+)\s*@\s*(\S+)/);
    if (head) { cur = { no: Number(head[1]), at: head[2], sec: {} }; blocks.push(cur); continue; }
    if (!cur) continue;
    const u = unescapeLine(line); // W6B5：段标记/块头只认顶格原行（转义过的「 [x]」是内容），收行才还原
    const m = line.match(/^\[(query|注入全文|命中条|回复正文)\]$/);
    if (m) { cur.sec[m[1]] = []; cur._list = cur.sec[m[1]]; continue; }
    if (line.trim() === '') cur._list = null; // 空行=当前段结束（防日志混入的坏行漏进上一段）
    if (cur._list) cur._list.push(u);
  }
  const out = [];
  for (const b of blocks) {
    const hits = [];
    for (const l of b.sec['命中条'] ?? []) {
      const h = l.match(/^- (\S+): (.*)$/);
      if (h) hits.push({ id: h[1], text: h[2] });
    }
    out.push({
      no: b.no,
      at: b.at,
      query: (b.sec.query ?? []).join('\n').trim(),
      injected: (b.sec['注入全文'] ?? []).join('\n').trim(),
      hits,
      reply: (b.sec['回复正文'] ?? []).join('\n').trim(),
    });
  }
  return out;
}

/** 轮块对象 → 轮块日志文本（与 parseRecallLog 严格互逆；渲染函数 formatBlock 供壳层写文件用） */
export function formatBlock({ no, at, query, injected, hits, reply }) {
  const esc = (s) => String(s ?? '').split('\n').map(escapeLine);
  const lines = [
    `======== 轮块 #${no} @ ${at} ========`,
    '[query]', ...esc(query),
    '[注入全文]', ...esc(injected),
    '[命中条]',
    ...(hits ?? []).map((h) => escapeLine(`- ${h.id}: ${h.text}`)),
    '[回复正文]', ...esc(reply),
    '',
  ];
  return lines.join('\n');
}

/**
 * computeMetrics({ traces, blocks, memById, render, budget }) → 指标对象（B1~B6）
 * - traces：jsonl 解析后的 trace 数组
 * - blocks：parseRecallLog 的输出
 * - memById：id → 记忆条目（B1 重构 picked 原文用）
 * - render：recall.render(pickedEntries, t)（B1 重构口径与注入同一份实现）
 * - budget：注入预算字数（缺省 800，与 recall.js BUDGET 同口径）
 */
export function computeMetrics({ traces = [], blocks = [], memById = () => null, render, budget = 800 }) {
  const total = traces.length;
  const missing = traces.filter((t) => !t || typeof t.query !== 'string' || !Array.isArray(t.picked) || !Array.isArray(t.rows)).length;
  const gateBlocked = traces.filter((t) => t && t.gate && t.gate.passed === false).length;
  const hitTraces = traces.filter((t) => t && Array.isArray(t.picked) && t.picked.length > 0);
  const consumed = hitTraces.filter((t) => t.state === 'consumed').length;

  // B5 落选分布
  const reasons = {};
  for (const t of traces) for (const r of t?.rows ?? []) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;

  // B1 一致性：轮块 × trace（query+at 双对上才算同一轮）× render 重构
  let b1Total = 0;
  let b1Match = 0;
  const b1Mismatch = [];
  for (const b of blocks) {
    if (!b.injected) continue; // 空注入轮（gate 拦截）不参与比对——trace 里 picked=[] 无重构意义
    const tr = traces.find((t) => t && t.query === b.query && t.at === b.at);
    if (!tr) continue; // trace 已被 FIFO 挤掉 → 不计入 B1（报表注明参与轮数）
    b1Total++;
    const entries = tr.picked.map((id) => ({ m: memById(id) })).filter((x) => x.m);
    if (entries.length !== tr.picked.length) { b1Mismatch.push({ no: b.no, why: 'picked 条目缺库' }); continue; }
    let rebuilt = '';
    try { rebuilt = render(entries, Date.parse(b.at)); } catch { b1Mismatch.push({ no: b.no, why: 'render 抛错' }); continue; }
    if (rebuilt === b.injected) b1Match++;
    else b1Mismatch.push({ no: b.no, why: '重构与记录不一致' });
  }

  // B6 负载
  const injLens = blocks.map((b) => (b.injected ?? '').length).filter((n) => n > 0);
  const avgPicked = hitTraces.length ? hitTraces.reduce((s, t) => s + t.picked.length, 0) / hitTraces.length : 0;
  const avgInjected = injLens.length ? injLens.reduce((s, n) => s + n, 0) / injLens.length : 0;
  const fullBudget = injLens.filter((n) => n >= budget - BUDGET_SLACK).length;

  return {
    generatedAt: null, // 由调用方填（纯函数不碰时钟）
    b1: { total: b1Total, match: b1Match, mismatch: b1Mismatch },
    b2: { total, missing },
    b3: { hitTraces: hitTraces.length, consumed, rate: hitTraces.length ? consumed / hitTraces.length : null },
    b4: { total, blocked: gateBlocked, rate: total ? gateBlocked / total : null },
    b5: reasons,
    b6: { avgPicked: Math.round(avgPicked * 100) / 100, avgInjected: Math.round(avgInjected), fullBudget, injRounds: injLens.length },
  };
}

/** 指标对象 → 召回指标报表 md 文本 */
export function renderReport(m) {
  const pct = (r) => (r == null ? '（无样本）' : `${(r * 100).toFixed(1)}%`);
  const lines = [
    `# 召回指标报表（${m.generatedAt ?? ''}）`,
    '',
    `## B1 注入一致性：${m.b1.match}/${m.b1.total} 相等（${m.b1.total ? `${((m.b1.match / m.b1.total) * 100).toFixed(1)}%` : '（无样本）'}）`,
    ...(m.b1.mismatch ?? []).map((x) => `- 轮块 #${x.no}：${x.why}`),
    `> 判据：相等率 100%；trace 被 FIFO 挤掉的轮不计入（本轮参与 ${m.b1.total} 轮）。`,
    '',
    `## B2 trace 完整性：缺失 ${m.b2.missing}/${m.b2.total}（判据：缺失 = 0）`,
    '',
    `## B3 consumed 率（召回被用上比例）：${m.b3.consumed}/${m.b3.hitTraces}（${pct(m.b3.rate)}）`,
    '> 判据：先攒真机基线再定异常线（定稿原文，不预设）。',
    '',
    `## B4 gate 拦截率：${m.b4.blocked}/${m.b4.total}（${pct(m.b4.rate)}）`,
    '',
    `## B5 落选原因分布：`,
    ...(Object.keys(m.b5).length ? Object.entries(m.b5).map(([k, v]) => `- ${k}: ${v}`) : ['-（空）']),
    '',
    `## B6 注入负载：平均命中 ${m.b6.avgPicked} 条/轮 ｜ 平均注入 ${m.b6.avgInjected} 字（${m.b6.injRounds} 轮）｜ 预算打满 ${m.b6.fullBudget} 轮`,
    '> 判据：800 字内为正常（BUDGET=800，≥750 记打满）。',
    '',
  ];
  return lines.join('\n');
}
