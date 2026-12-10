// src/write.js —— F7 功能点：第一关唯一写入口（五步流水编排层）
// 素材：docs/12 §7（双口汇入同流水）+ docs/11 §5.1 时序 + TDD 1.11 讨论稿（五疑点 P~T 定案）。
// 五步：①normalize（schema）→ ②dedupe（词面查重·强化路）→ ③supersede（factKey/像度双闸·取代路）
//       → ④store（writeGuarded 同一门）→ ⑤enrich（唯一保留的扩词时机，后台异步回填）。
// 铁律：纯编排——格式转换归 store-l1、写安全归 writeGuarded、公式归 decay、切词归 lexicon；
//       本文件只决定「先做什么后做什么」。依赖全注入，测试零真 IO。

import { normalize } from './schema.js';

const QUOTA_PER_DAY = 8; // docs/10 §3.2：8 条/天（UTC 日，同 ledger quota.day 口径）

/** 整句归一：去首尾空白、小写、去全部空白后比较（用例 2「 小主打球 」≡「小主打球」） */
const normText = (t) => String(t).trim().toLowerCase().replace(/\s+/g, '');

/** 词像度（F-04 口径）：词集交集 / 较小词集；两词集都 ≥3 词才比（<3 词撞车不算证据） */
function similarity(wordsA, wordsB) {
  const a = [...wordsA];
  const b = [...wordsB];
  if (Math.min(a.length, b.length) < 3) return 0;
  const setB = new Set(b);
  const hit = a.filter((w) => setB.has(w)).length;
  return hit / Math.min(a.length, b.length);
}

/** 长比：字符长度较小侧 / 较大侧（防止短句蹭掉长句的「像」） */
const lengthRatio = (x, y) => Math.min(x.length, y.length) / Math.max(x.length, y.length);

/** 新条词面：text+tag（related 还没扩出来）；旧条词面：text+tag+related 全算 */
function wordSetOf(m, lexicon) {
  return lexicon.tokenize([m.text, m.tag, ...(m.related ?? [])].filter(Boolean).join(' '));
}

export function createWrite({
  getMemories,
  lexicon,
  decay,
  toL1File,
  writeGuarded,
  readLedger,
  saveLedger,
  now,
  rng,
  sessionName,
  expander,
}) {
  const pendingEnrich = []; // 后台扩词 promise（flushEnrich 只为测试收口）

  /** ⑤enrich：写完自动扩词回填 related（唯一保留的扩词时机，docs/10 §3.2）。
   *  后台异步不阻塞写入返回；失败静默（扩词是锦上添花，docs/03 A7 教训：回填重新读最新全量再写） */
  function enrich(entry) {
    const p = (async () => {
      const related = await expander(entry);
      if (!related || related.length === 0) return;
      const mems = getMemories();
      const i = mems.findIndex((m) => m.id === entry.id);
      if (i < 0) return; // 已被取代/删除就不回填了
      const copy = mems.map((m) => (m.id === entry.id ? { ...m, related } : m));
      writeGuarded('l1', toL1File(copy)); // 失败不追：下次扩词或 lint 兜底
    })().catch(() => {});
    pendingEnrich.push(p);
  }

  /** 测试收口：等全部后台扩词落地（生产侧无需调） */
  async function flushEnrich() {
    await Promise.allSettled(pendingEnrich);
    pendingEnrich.length = 0;
  }

  /** ④store：走 writeGuarded 同一门，失败向上抛不吞错（{layer:'write',op:'store',cause}） */
  function storeAll(mems) {
    const r = writeGuarded('l1', toL1File(mems));
    if (!r.ok) {
      const err = new Error(`write store 失败：${r.reason}`);
      err.cause = { layer: 'write', op: 'store', cause: r.reason };
      throw err;
    }
  }

  /**
   * 内部口：addMemory(input) —— 裸参数（壳层 import-legacy / distill 直接调）
   * @returns {{ok:true, kind:'new'|'reinforced'|'superseded', id, memory, message, quotaFull?}}
   */
  async function addMemory(input) {
    // ① normalize：入参清洗（text 必填、importance 归一、factKey 只查形、id/时间戳在此定终身）
    const entry = normalize(input, { now: now(), sessionName, rng });
    const mems = getMemories();
    const active = mems.filter((m) => m.status === 'active'); // 疑点 P：replaced/deleted 隐身

    // ② dedupe：整句相等（norm 后）→ 强化旧条不新增
    const newNorm = normText(entry.text);
    const exact = active.find((m) => normText(m.text).length > 0 && normText(m.text) === newNorm);

    // ③ supersede：
    //  3a factKey 显式最优先——事实键更新必须取代，防同一事实两份（词面分不清「补充」和「更正」，键分得清）
    const keyHit = entry.factKey
      ? active.find((m) => m.factKey === entry.factKey)
      : undefined;
    if (!exact && !keyHit) {
      //  3b 互含补充：双双 >8 字互相包含且长比 ≥0.8 → 强化（细节补充，越记越牢）
      var reinforce = active.find((m) => {
        const oldNorm = normText(m.text);
        if (oldNorm.length <= 8 || newNorm.length <= 8) return false;
        if (!oldNorm.includes(newNorm) && !newNorm.includes(oldNorm)) return false;
        return lengthRatio(m.text, entry.text) >= 0.8;
      });
      if (reinforce) {
        const { memory: boosted } = decay.strengthen(reinforce, now()); // 公式归 decay（F3 同一套）
        storeAll(mems.map((m) => (m.id === reinforce.id ? boosted : m)));
        return {
          ok: true, kind: 'reinforced', id: boosted.id, memory: boosted,
          message: `这条记过了，已记得更牢（第 ${boosted.reinforceCount} 次）`,
        }; // 强化不扩词（疑点 Q）、不占配额（疑点 R）
      }
      //  3c 像度双闸：像度 ≥0.85 且长比 ≥0.8（非互含）→ 自动取代（换了说法=同一事实的更新）
      var autoHit = (() => {
        const newWords = wordSetOf({ text: entry.text, tag: entry.tag }, lexicon);
        return active.find((m) => similarity(wordSetOf(m, lexicon), newWords) >= 0.85
          && lengthRatio(m.text, entry.text) >= 0.8);
      })();
    }
    const hit = keyHit ?? autoHit;
    if (hit) {
      const newMems = mems.map((m) => (m.id === hit.id
        ? { ...m, status: 'replaced', replacedBy: entry.id }
        : m));
      newMems.push(entry);
      storeAll(newMems);
      const { ledger, quotaFull, message } = bookkeeping();
      saveLedger(ledger);
      enrich(entry);
      return { ok: true, kind: 'superseded', id: entry.id, memory: entry, message, ...(quotaFull ? { quotaFull } : {}) };
    }
    if (exact) {
      // 整句相等：走强化（放词面路之后只为组织清晰，命中即返回）
      const { memory: boosted } = decay.strengthen(exact, now());
      storeAll(mems.map((m) => (m.id === exact.id ? boosted : m)));
      return {
        ok: true, kind: 'reinforced', id: boosted.id, memory: boosted,
        message: `这条记过了，已记得更牢（第 ${boosted.reinforceCount} 次）`,
      };
    }

    // ④store + 配额记账：新条落盘（writeGuarded 同一门）→ 台账 quota +1
    storeAll([...mems, entry]);
    const { ledger, quotaFull, message } = bookkeeping();
    saveLedger(ledger);

    // ⑤enrich：唯一扩词时机（后台异步）
    enrich(entry);

    return { ok: true, kind: 'new', id: entry.id, memory: entry, message, ...(quotaFull ? { quotaFull } : {}) };
  }

  /** 配额记账（疑点 R：只有新条/取代路占配额，软提醒不硬拦——满 8 照写只搭话汇报） */
  function bookkeeping() {
    const led = readLedger();
    const day = new Date(now()).toISOString().slice(0, 10);
    const prev = led.quota?.day === day ? led.quota.count : 0;
    const count = prev + 1;
    const quotaFull = count >= QUOTA_PER_DAY;
    return {
      ledger: { ...led, quota: { day, count } },
      quotaFull,
      message: quotaFull ? '已记下 🐟（今日记忆份额已满 8 条，明天继续～）' : '已记下 🐟',
    };
  }

  /**
   * 工具口：makeRememberTool() —— 壳层注册进宿主的 remember 工具
   * description 落 §7.4 emotion 自评三档表（遗留 #2：importance 判定标准只活在工具描述文本里）
   */
  function makeRememberTool() {
    return {
      name: 'remember',
      description: [
        '把一条值得长期记住的事写进记忆库（一件事一条，别挤在一条里）。',
        '只记长期有价值的事：小主重要的话、约定、喜好、状态；不记日常琐事。',
        'importance：1 = 不主动提就会出事的（约定、纪念日、身体禁忌）；0.5 = 其余全部；拿不准填 0.5。',
        'emotion 自评三档（0~1，决定情绪聚光灯强度）：0.8 = 高兴/感动/难过的强情绪时刻；',
        '0.5 = 有情绪但不强烈；null = 平淡事务性记录（默认，留空即可）。',
        'factKey 可选：格式「对象.方面」（如 小主.身高），同键新记会自动取代旧值——只给会变的事实用。',
      ].join('\n'),
      handler: async (args) => addMemory(args),
    };
  }

  return { addMemory, makeRememberTool, flushEnrich };
}
