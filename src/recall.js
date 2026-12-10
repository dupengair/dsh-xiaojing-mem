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

  // ---------- ③ evaluate：C 与 P（命中=词面交集；整句包含顶 0.85） ----------
  function evaluate(queryWords, normQuery, m, face) {
    let s = 0;
    for (const k of queryWords) if (face.has(k)) s += lexicon.idf(k) * lexicon.speechRarity(k);
    const text6 = norm(m.text);
    const contained = text6.length >= 6 && normQuery.includes(text6);
    const C = contained ? 0.85 : s > 0 ? s / (s + 0.8) : 0;
    if (!(C > 0)) return null;
    const A = decay?.current ? decay.current(m) : 1;
    const I = m.importance ?? 0.5;
    const E = m.emotion ?? 0;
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

    const memories = getMemories() || [];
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
        const ev = evaluate(queryWords, normQuery, m, faces[i]);
        if (!ev) return;
        ev.face = faces[i];
        const reason = ev.C < FLOOR ? (ev.C === 0 ? 'hard_gate' : 'below_threshold') : null;
        rows.push({ id: m.id, C: ev.C, P: ev.P, reason: reason || 'pending' });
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
        const len = relTime(c.m, t).length + c.m.text.length + 4; // 前缀+换行的近似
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
        const mercy = belowFloor.find((c) => relTime(c.m, t).length + c.m.text.length + 4 <= BUDGET);
        if (mercy) {
          picked = [mercy];
          rows.find((r) => r.id === mercy.m.id).reason = 'mercy';
        }
      }
    }

    // ⑥ traces：取证落记录（拦截也照记，疑点 W），FIFO 100
    const trace = {
      at: new Date(t).toISOString(),
      query,
      gate: { passed, score: Math.round(score * 1000) / 1000 },
      picked: picked.map((x) => x.m.id),
      rows: rows.slice(0, ROWS_SHOW),
    };
    saveTraces([...(readTraces() || []), trace].slice(-TRACE_MAX));

    const text = picked.length ? render(picked, t) : '';
    cache = { query, text, at: t };
    return text;
  }

  // ---------- 回写口：回复实词与命中条重合 → strengthen + writeGuarded（门唯一） ----------
  function markConsumed(query, replyText) {
    const list = readTraces() || [];
    const trace = [...list].reverse().find((x) => x.query === query && x.picked.length);
    if (!trace || !replyText) return;
    const replyWords = [...lexicon.tokenize(replyText)].filter((k) => lexicon.commonRarity(k) >= 0.3);
    if (!replyWords.length) return;
    const memories = getMemories() || [];
    for (const id of trace.picked) {
      const m = memories.find((x) => x.id === id);
      if (!m) continue;
      const face = wordFace(m);
      if (!replyWords.some((k) => face.has(k))) continue;
      decay.strengthen(id);
      writeGuarded(toL1File(m));
    }
  }

  return { assembleContext, markConsumed };
}
