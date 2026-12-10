// lexicon.js — 词面召回词典引擎（F2）
// docs/12 §6；算法照抄 fish-memory lib/index.js（:2556 通用稀有 / :2832 库IDF / :3100 说话尺 / :2629 分词）
// 三把尺：通用词频表（词频.txt）/ 说话尺（内存，不落盘）/ 库 IDF（getMemories 注入现算）
// 数据源全部注入制：测试传小表零 IO；缺省懒加载本目录 词典.txt / 词频.txt
// R1.8 F-03 口径：算法公式为照抄口径；EN_STOPS/单字虚词两张表为**自拟**（原版用
//   EN_STOPS Set+HAN_STOPS 长停用词正则，与本项目「最大匹配+单字虚词过滤」策略
//   配套不同，逐词对表无意义），随测试钉死（lexicon.test 用例 10）
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const EN_STOPS = new Set([
  'the', 'a', 'an', 'of', 'to', 'in', 'on', 'at', 'is', 'are', 'am', 'and', 'or',
  'it', 'its', 'this', 'that', 'with', 'for', 'as', 'by', 'be', 'was', 'were',
]);

const 单字虚词 = new Set(
  '的了着过吗呢吧呀啊哦嘛么之乎者也很和与或但就在是从到会把被让令使'.split('')
);

function 装表(文件, 转, 注入) {
  if (注入) return 注入;
  const out = 转 === 'map' ? new Map() : new Set();
  try {
    const 路径 = join(dirname(fileURLToPath(import.meta.url)), 文件);
    for (const l of readFileSync(路径, 'utf8').split('\n')) {
      const p = l.trim().split(/\s+/);
      if (转 === 'map') {
        const v = Number(p[1]);
        if (p[0] && Number.isFinite(v)) out.set(p[0], v);
      } else if (p[0]) {
        out.add(p[0]);
      }
    }
  } catch {
    /* 数据文件缺失 → 空表：通用尺恒 1 / 切词退回单字（不误伤，fish-memory 同哲学） */
  }
  return out;
}

// ---------- 词像度（F-04 口径；F8 疑点 U 公共化：write dedupe 0.85 / recall 去重 0.80 一份实现） ----------

/** 词像度：词集交集 / 较小词集；两词集都 ≥3 词才比（<3 词撞车不算证据） */
export function similarity(wordsA, wordsB) {
  const a = [...wordsA];
  const b = [...wordsB];
  if (Math.min(a.length, b.length) < 3) return 0;
  const setB = new Set(b);
  const hit = a.filter((w) => setB.has(w)).length;
  return hit / Math.min(a.length, b.length);
}

/** 长比：字符长度较小侧 / 较大侧（防止短句蹭掉长句的「像」） */
export function lengthRatio(x, y) {
  return Math.min(x.length, y.length) / Math.max(x.length, y.length);
}

export function createLexicon({ freqMap, dictWords, getMemories } = {}) {
  const 词频表 = 装表('词频.txt', 'map', freqMap); // Map<词, 0~99>：0 最常用，99 最具体
  const 词典 = 装表('词典.txt', 'set', dictWords); // Set<词>
  const 词表最长 = Math.max(1, ...[...词典].map((w) => w.length), 1);

  // ---------- 切词（fish-memory :2629 分词，简易版：最大匹配+虚词过滤；半个词过滤不搬） ----------
  function tokenize(s) {
    const clean = String(s || '').toLowerCase();
    const out = new Set();
    for (const m of clean.matchAll(/[a-z0-9]{2,}/g)) {
      if (!EN_STOPS.has(m[0])) out.add(m[0]);
    }
    for (const run of clean.match(/[\u4e00-\u9fa5]+/g) || []) {
      let i = 0;
      while (i < run.length) {
        let 长 = 0;
        const 上限 = Math.min(词表最长, run.length - i);
        for (let n = 上限; n >= 1; n--) {
          if (词典.has(run.slice(i, i + n))) {
            长 = n;
            break;
          }
        }
        const w = 长 === 0 ? run[i] : run.slice(i, i + 长);
        if (!(w.length === 1 && 单字虚词.has(w))) out.add(w);
        i += 长 === 0 ? 1 : 长;
      }
    }
    return out;
  }

  // ---------- 通用尺（fish-memory :2556）：表外词=1；表为空恒 1 ----------
  function commonRarity(k) {
    if (!词频表.size) return 1;
    const v = 词频表.get(k);
    if (v === undefined) return 1;
    return v / 99;
  }

  // ---------- 说话尺（fish-memory :3100）：内存不落盘，样本 <20 恒 1（不压） ----------
  let 说话句数 = 0;
  const 说话df = new Map(); // 词 → 出现在多少句里
  function feed(text) {
    for (const w of tokenize(text)) 说话df.set(w, (说话df.get(w) || 0) + 1);
    说话句数 += 1;
  }
  function speechRarity(k) {
    if (说话句数 < 20) return 1;
    const v = Math.log((说话句数 + 1) / ((说话df.get(k) || 0) + 1)) / Math.log(说话句数 + 1);
    return v > 1 ? 1 : v > 0 ? v : 0;
  }
  const speechReady = () => 说话句数 >= 20;

  // ---------- 库 IDF（fish-memory :2832）：N≤1 特判；df=0 假词夹 1 以内 ----------
  function idf(k) {
    const mems = (getMemories ? getMemories() : []) || [];
    const N = mems.length;
    if (N === 0) return 0;
    let df = 0;
    for (const m of mems) {
      const 词面 = tokenize([m.text, m.tag, ...(m.related || [])].filter(Boolean).join(' '));
      if (词面.has(k)) df += 1;
    }
    if (N === 1) return df ? 1 : 0; // 有它就算数（防首条记完想不起来）
    const 顶 = Math.log((N + 1) / 2);
    if (!(顶 > 0)) return 0;
    const v = Math.log((N + 1) / (df + 1)) / 顶;
    return v > 1 ? 1 : v > 0 ? v : 0;
  }

  return { tokenize, commonRarity, speechRarity, idf, feed, speechReady };
}
