// recall.js — 第二关检索注入引擎（F8）
// docs/12 §8 六步流水：extract→gate→evaluate→allocate→render→traces
// 纯编排+纯函数：不原地改 memories；traces 取证 FIFO 100（落盘位置由壳决定，V1 注入制）
// 三保留：1.5s 缓存 / 「一直：」标注 / 慈悲条款
// 口径（F8 疑点 U/V/W/X 小主已拍板）：
//   U 词像度公共化 → lexicon.js 导出 similarity/lengthRatio（与 write dedupe 同一份实现）
//   V 整句包含 = query 归一后包含记忆 text 归一连续子串 ≥6 字（不比 related）
//   W gate 拦截照记 traces（picked=[]，gate 记拦截）
//   X 缓存键 = query 原文精确匹配；命中不落新 trace
// gate 公式：Σ_{线索词∩库} speechRarity(k) < 0.8 拦整轮（样本 <20 由 speechReady 放行）
// P = C × (0.55 + 0.25A + 0.15I + 0.05E)；C = s/(s+0.8)，整句包含顶 0.85；词价 V1 统一 1
import { similarity, lengthRatio } from './lexicon.js';

const GATE_LINE = 0.8; // 问句信息量门
const FLOOR = 0.3; // 名额门槛
const MERCY = 0.225; // 慈悲条款线
const BUDGET = 800; // 注入字符预算
const CACHE_MS = 1500;
const TRACE_MAX = 100;
const ROWS_SHOW = 24; // 成绩单只留前 24 名（docs/12 §5.4，不砍）

export function createRecall({
  getMemories,
  lexicon,
  decay,
  readTraces,
  saveTraces,
  writeGuarded,
  toL1File,
  now = () => Date.now(),
}) {
  let cache = null; // { query, text, at } 单槽（1.5s 内同原文才可能是重复装配，疑点 X）

  // ---------- ① extract：线索词（滤通用词，commonRarity<0.3 算通用） ----------
  function extract(query) {
    return [...lexicon.tokenize(query)].filter((k) => lexicon.commonRarity(k) >= 0.3);
  }

  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, '');
  const wordFace = (m) => lexicon.tokenize([m.text, m.tag, ...(m.related || [])].filter(Boolean).join(' '));

  // ---------- ② gate：问句信息量（只数库里有的线索词的说话稀有度之和） ----------
  function gateScore(queryWords, faces) {
    let sum = 0;
    for (const k of queryWords) {
      if (faces.some((f) => f.has(k))) sum += lexicon.speechRarity(k);
    }
    return sum;
  }

  // ---------- ③ evaluate：C 与 P（命中=词面交集；双向逐字包含顶 0.85，R2-F-06 定案） ----------
  function evaluate(queryWords, normQuery, m, face, t) {
    let s = 0;
    for (const k of queryWords) if (face.has(k)) s += lexicon.idf(k) * lexicon.speechRarity(k);
    const textN = norm(m.text);
    // R2-F-06 双向包含+双门槛：①记忆(≥6字)⊆query（复述原句）②query(≥6字)⊆记忆（引用原话）
    const contained =
      (textN.length >= 6 && normQuery.includes(textN)) ||
      (normQuery.length >= 6 && textN.includes(normQuery));
    const C = contained ? 0.85 : s > 0 ? s / (s + 0.8) : 0;
    // R2-F-05：C=0 不再 return null——照进 rows 留 hard_gate 取证
    const evD = decay?.current ? decay.current(m, t) : null; // 真签名返回 {A,E,P}（R2 补遗）
    const A = evD ? evD.A : 1;
    const I = m.importance ?? 0.5;
    // F14-D-02：E 走 7 天聚光灯衰减值（docs/10 §2.2-3），decay 未供 E 时才退回原始 emotion
    const E = evD ? (evD.E ?? m.emotion ?? 0) : (m.emotion ?? 0);
    return { m, C, P: C * (0.55 + 0.25 * A + 0.15 * I + 0.05 * E) };
  }

  // ---------- ⑤ render：注入块（「一直：」条固定块首；相对时间） ----------
  function relTime(m, t) {
    const d = Math.max(0, Math.round((t - Date.parse(m.recordedAt)) / 86400000));
    return d === 0 ? '今天' : d === 1 ? '昨天' : `${d} 天前`;
  }

  function render(picked, t) {
    const always = picked.filter((x) => x.m.importance === 1);
    const rest = picked.filter((x) => x.m.importance !== 1);
    const lines = [...always, ...rest].map((x) =>
      x.m.importance === 1
        ? `- ${relTime(x.m, t)} 一直：${x.m.text}`
        : `- ${relTime(x.m, t)} ${x.m.text}`
    );
    return `【你记得的事】\n${lines.join('\n')}`;
  }

  // ---------- 主流程 assembleContext ----------
  function assembleContext(query) {
    const t = now();
    if (cache && cache.query === query && t - cache.at <= CACHE_MS) return cache.text; // 疑点 X：命中不落 trace

    // F14-D-01：被取代/已删除条目留库不召回（docs/12 §14.1/§14.2）——gate/evaluate/注入全链只见活跃条
    const memories = (getMemories() || []).filter((m) => (m.status ?? 'active') === 'active');
    const queryWords = extract(query);
    const faces = memories.map(wordFace);
    const normQuery = norm(query);

    // ② gate
    const ready = lexicon.speechReady ? lexicon.speechReady() : true;
    const score = gateScore(queryWords, faces);
    const passed = !ready || score >= GATE_LINE; // 说话尺没养起来（样本<20）→ 门不关
    const rows = [];
    let picked = [];

    if (passed) {
      // ③ evaluate
      const cands = [];
      const belowFloor = []; // C<0.3 被门槛拦下的（慈悲条款的候选源）
      memories.forEach((m, i) => {
        const ev = evaluate(queryWords, normQuery, m, faces[i], t);
        ev.face = faces[i]; // allocate 去重要用
        const reason = ev.C < FLOOR ? (ev.C === 0 ? 'hard_gate' : 'below_threshold') : null;
        rows.push({ id: m.id, C: ev.C, P: ev.P, reason: reason || 'pending' }); // R2-F-05：C=0 也留取证
        if (!reason) cands.push(ev);
        else if (ev.C >= MERCY) belowFloor.push(ev);
      });
      cands.sort((a, b) => b.P - a.P);

      // ④ allocate：先去重（像度≥0.80 且长比≥0.8 → 挤掉低 P），再分档名额，再预算
      const kept = [];
      for (const c of cands) {
        const dup = kept.find(
          (k) => similarity(k.face, c.face) >= 0.8 && lengthRatio(k.m.text, c.m.text) >= 0.8
        );
        if (dup) {
          rows.find((r) => r.id === c.m.id).reason = 'duplicate';
        } else {
          kept.push(c);
        }
      }
      const maxC = kept.length ? Math.max(...kept.map((k) => k.C)) : 0;
      const quota = maxC >= 0.6 ? 6 : maxC >= 0.5 ? 4 : maxC >= 0.4 ? 3 : 1;
      let used = 0;
      let mercyDone = false;
      for (const c of kept) {
        // R2-F-08：行宽含「一直：」前缀（importance=1 时 4+3）
        const len = relTime(c.m, t).length + c.m.text.length + (c.m.importance === 1 ? 7 : 4);
        if (picked.length >= quota) {
          rows.find((r) => r.id === c.m.id).reason = 'weak';
          continue;
        }
        if (used + len > BUDGET) {
          rows.find((r) => r.id === c.m.id).reason = 'budget';
          continue;
        }
        picked.push(c);
        used += len;
        rows.find((r) => r.id === c.m.id).reason = 'picked';
      }
      // 慈悲条款：空手 → 从被门槛拦下者里 C≥0.225 补 P 最高 1 条（预算内）
      if (!picked.length) {
        belowFloor.sort((a, b) => b.P - a.P);
        const mercy = belowFloor.find(
          (c) => relTime(c.m, t).length + c.m.text.length + (c.m.importance === 1 ? 7 : 4) <= BUDGET
        );
        if (mercy) {
          picked = [mercy];
          rows.find((r) => r.id === mercy.m.id).reason = 'mercy';
        }
      }
    }

    // ⑥ traces：取证落记录（拦截也照记，疑点 W），FIFO 100；state 状态机见 §8.1-⑥
    const trace = {
      at: new Date(t).toISOString(),
      query,
      state: 'assembled', // R2-F-07：assembled →（markConsumed 命中）→ consumed
      gate: { passed, score: Math.round(score * 1000) / 1000 },
      picked: picked.map((x) => x.m.id),
      rows: rows.slice(0, ROWS_SHOW),
    };
    saveTraces([...(readTraces() || []), trace].slice(-TRACE_MAX));

    const text = picked.length ? render(picked, t) : '';
    cache = { query, text, at: t };
    return text;
  }

  // ---------- 回写口：回复实词与命中条重合 → decay.strengthen + 整库 writeGuarded（门唯一） ----------
  function markConsumed(query, replyText) {
    const list = readTraces() || [];
    const idx = list.findLastIndex?.((x) => x.query === query && x.picked.length) ?? -1;
    if (idx < 0 || !replyText) return;
    const trace = list[idx];
    const replyWords = [...lexicon.tokenize(replyText)].filter((k) => lexicon.commonRarity(k) >= 0.3);
    if (!replyWords.length) return;
    const t = now();
    // R2-F-01/F-02：真签名——strengthen(memory, now) 拿新对象，整库映射替换后一次落盘
    let changed = false;
    const updated = (getMemories() || []).map((m) => {
      if (!trace.picked.includes(m.id)) return m;
      const face = wordFace(m);
      if (!replyWords.some((k) => face.has(k))) return m;
      const r = decay.strengthen(m, t);
      if (r.重复) return m; // 同日重复强化不重复记账（定案 E）
      changed = true;
      return r.memory;
    });
    if (!changed) return;
    try {
      writeGuarded('l1', toL1File(updated)); // 唯一门，整库替换式落盘
    } catch {
      return; // 写失败不追（沿 write.js 先例）：state 不标 consumed，下次命中再补
    }
    trace.state = 'consumed'; // R2-F-07：状态机落取证
    saveTraces(list);
  }

  // §2.2 维测批：导出 render 供指标计算 B1（注入一致性=render(picked) 重构逐字比对）复用，防口径漂移；
  // readTracesRaw 供壳层观测（debugObserve 取命中条、debugMetrics 算指标）——与 markConsumed 内部同一读口
  return { assembleContext, markConsumed, render, readTracesRaw: readTraces };
}
