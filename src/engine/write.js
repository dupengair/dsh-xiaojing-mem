// src/engine/write.js —— F7 功能点：第一关唯一写入口（五步流水编排层）
// 素材：docs/12 §7（双口汇入同流水）+ docs/11 §5.1 时序 + TDD 1.11 讨论稿（五疑点 P~T 定案）。
// 五步：①normalize（schema）→ ②dedupe（词面查重·强化路）→ ③supersede（factKey/像度双闸·取代路）
//       → ④store（writeGuarded 同一门）→ ⑤enrich（唯一保留的扩词时机，后台异步回填）。
// 铁律：纯编排——格式转换归 store-l1、写安全归 writeGuarded、公式归 decay、切词归 lexicon；
//       本文件只决定「先做什么后做什么」。依赖全注入，测试零真 IO。

import { normalize, clamp01 } from '../schema.js'; // R11-8-D05：clamp01 抽出共用，update 同口径不再各写一份

const DEFAULT_QUOTA = 8; // docs/10 §3.2：8 条/天（UTC 日，同 ledger quota.day 口径；config.json 可覆写，F14-D-10）

/** 整句归一：去首尾空白、小写、去全部空白后比较（用例 2「 小主打球 」≡「小主打球」） */
const normText = (t) => String(t).trim().toLowerCase().replace(/\s+/g, '');

// 词像度 similarity / lengthRatio 自 F8 疑点 U 起公共化到 lexicon.js 导出（write dedupe 0.85 / recall 去重 0.80 一份实现）
import { similarity, lengthRatio } from './lexicon.js';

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
  quotaPerDay = DEFAULT_QUOTA, // F14-D-10：config.json quota 接线（index 装配注入；缺省=V1 围栏 8）
  readPersonaSource, // F15-U-W6：persona_edit 的 L0 源读口（index 装配传 host.readText(PERSONA_SRC)；测试注入假源）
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
   * P4/L-02 删除出口：deleteMemory(id, reason) —— F15-D34 软删。
   * 条目原地改 status:'deleted'（原文与全部字段原地保留，reason/deletedAt 同层），
   * 不再搬冷宫（旧「墓碑分家」废止，docs/12 §14.2 重写版）。
   * @returns {{ok:true, softDeleted}|{ok:false, reason}}
   */
  function deleteMemory(id, reason = 'manual') {
    const mems = getMemories();
    const hit = mems.find((m) => m.id === id);
    if (!hit || hit.status !== 'active') return { ok: false, reason: `找不到可删除的 active 记忆：${id}` };
    const deletedAt = new Date(now()).toISOString();
    // F15-D34 软删模型：删除=原地改 status:'deleted'（原文与全部字段原地保留，reason/deletedAt 同层），
    // 不再搬冷宫 archive/（旧「墓碑分家」废止，docs/12 §14.2 重写版）。
    const softDeleted = { ...hit, status: 'deleted', reason, deletedAt };
    storeAll(mems.map((m) => (m.id === id ? softDeleted : m)));
    return { ok: true, softDeleted };
  }

  /**
   * §六 记忆编辑增强（2027-01-01 小主批复）：updateMemory(id, patch) —— 手动修改单条。
   * 可改面：text（折行消毒同 normalize 口径）/ importance（夹 0~1）/ related（检索词手动编辑，
   * 清洗=字符串 trim 去空去重上限 12）。仅 active 可改（deleted/replaced 走各自恢复通道）。
   * 走 storeAll=writeGuarded 同一门（冻结拒写+写滚备份+原子写联动）。
   * @param {string} id
   * @param {{text?:string, importance?:number, related?:string[]}} patch 至少一项
   * @returns {{ok:true, memory}|{ok:false, reason}}
   */
  function updateMemory(id, patch = {}) {
    const mems = getMemories();
    const hit = mems.find((m) => m.id === id);
    if (!hit || hit.status !== 'active') return { ok: false, reason: `找不到可修改的 active 记忆：${id}` };
    const hasText = patch.text !== undefined;
    const hasImp = patch.importance !== undefined;
    const hasRel = patch.related !== undefined;
    if (!hasText && !hasImp && !hasRel) return { ok: false, reason: '没有可更新的字段（text/importance/related 至少给一项）' };
    let text = hit.text;
    if (hasText) {
      if (typeof patch.text !== 'string' || patch.text.trim().length === 0) return { ok: false, reason: 'text 必须是非空字符串' };
      text = patch.text.replace(/\r?\n/g, ' ').trim(); // R2-F-04 同口径：记忆是单行事实
    }
    let importance = hit.importance;
    if (hasImp) {
      // R11-8-D05：共用 schema.clamp01（空串/'null' 等按「未提供」=保持原值，Infinity 拒收）——与 normalize 同口径
      importance = clamp01(patch.importance, 'importance', hit.importance);
    }
    let related = hit.related ?? [];
    if (hasRel) {
      if (!Array.isArray(patch.related)) return { ok: false, reason: 'related 必须是字符串数组' };
      related = [...new Set(patch.related.map((w) => String(w ?? '').trim()).filter((w) => w.length > 0))].slice(0, 12);
    }
    const updated = { ...hit, text, importance, related };
    storeAll(mems.map((m) => (m.id === id ? updated : m)));
    return { ok: true, memory: updated };
  }

  /**
   * P4/L-02 恢复出口：restore(id) —— deleted 视图恢复（F15-D34：改回 active 即完成）。
   * reason/deletedAt 置空删除；条目从未离开主库，无文件级恢复动作。
   * @returns {{ok:true, memory}|{ok:false, reason}}
   */
  function restore(id) {
    const mems = getMemories();
    const hit = mems.find((m) => m.id === id);
    if (!hit || hit.status !== 'deleted') {
      return { ok: false, reason: `找不到可恢复的 deleted 记忆：${id}（未删过或已彻底清除）` };
    }
    const revived = { ...hit, status: 'active' };
    delete revived.reason;
    delete revived.deletedAt;
    storeAll(mems.map((m) => (m.id === id ? revived : m)));
    return { ok: true, memory: revived };
  }

  /**
   * 内部口：addMemory(input) —— 裸参数（壳层 import-legacy / distill 直接调）
   * @returns {{ok:true, kind:'new'|'reinforced'|'superseded', id, memory, message, quotaFull?}}
   */
  async function addMemoryCore(input, opts = {}) {
    // ① normalize：入参清洗（text 必填、importance 归一、factKey 只查形、id/时间戳在此定终身）
    let entry = normalize(input, { now: now(), sessionName, rng });
    const mems = getMemories();
    const active = mems.filter((m) => m.status === 'active'); // 疑点 P：replaced/deleted 隐身

    // ①b id 撞名兜底（2026-12-12 双签，小主批；上界修正同日）：同毫秒+同随机值时
    //  id 可能撞库内既有条目——落盘前查重，撞了重抽随机（生产 math.random 必不同）。
    //  重抽 5 次仍撞（病理环境如固定 rng 测试）→ 时间戳 +1ms 再 normalize（时间段
    //  必变，必逃逸）。单线程无并发写入路径；查重成本实测 0.008ms/3000 条（顺路白捡）。
    for (let retry = 0; mems.some((m) => m.id === entry.id) && retry < 5; retry++) {
      entry = normalize(input, { now: now(), sessionName, rng });
    }
    if (mems.some((m) => m.id === entry.id)) {
      entry = normalize(input, { now: now() + 1, sessionName, rng });
    }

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

    // ⑤enrich：唯一扩词时机（后台异步）。
    //   旁路口 opts.skipEnrich：迁移桥导入时关掉（F9-A，docs/12 §12.2-⑤ 批量一次替代逐条
    //   后台调用——否则同一门的 enrich 与 import 批量扩词互相抢跑，设计冲突的实现期消解）
    if (!opts.skipEnrich) enrich(entry);

    return { ok: true, kind: 'new', id: entry.id, memory: entry, message, ...(quotaFull ? { quotaFull } : {}) };
  }

  const TIME_JUMP_DAYS = 90; // 14.4：写入间隔超过此天数→搭话「时间好像被拨过了」（防呆不防坏）

  /** 外口：core 结果 + 时间异常搭话（一行比较的成本，docs/12 §14.4） */
  async function addMemory(input, opts = {}) {
    const memsBefore = [...getMemories()]; // 快照：disk 是活引用，core 落盘后新条已入列，必须先拷贝再算间隔
    const r = await addMemoryCore(input, opts);
    if (!r.ok) return r;
    const last = memsBefore
      .map((m) => Date.parse(m.recordedAt ?? m.validFrom ?? 0))
      .reduce((a, b) => Math.max(a, b), 0);
    if (last > 0 && now() - last > TIME_JUMP_DAYS * 86400000) {
      return { ...r, timeJump: true, message: r.message + '（时间好像被拨过了——距上一条记忆已超过 90 天，是吗？）' };
    }
    return r;
  }

  /** 配额记账（疑点 R：只有新条/取代路占配额，软提醒不硬拦——满 8 照写只搭话汇报） */
  function bookkeeping() {
    const led = readLedger();
    const day = new Date(now()).toISOString().slice(0, 10);
    const prev = led.quota?.day === day ? led.quota.count : 0;
    const count = prev + 1;
    const quotaFull = count >= quotaPerDay;
    return {
      ledger: { ...led, quota: { day, count } },
      quotaFull,
      message: quotaFull ? `已记下 🐟（今日记忆份额已满 ${quotaPerDay} 条，明天继续～）` : '已记下 🐟',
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
      // F15-D11（装机 0.3.0 实证）：宿主约定工具入口字段=execute（fish-memory lib/index.js:3715 同款
      // `async execute(args, exec)`；0.2.2/0.3.0 两版宿主一致）——我们写成 handler: 导致
      // 「tool.execute is not a function」。双字段并存兼容旧约定，同一函数不分叉。
      execute: async (args) => addMemory(args),
      handler: async (args) => addMemory(args),
      // F15-D11 同批：render 提升到顶层（fish-memory 形态）——output 包裹保留给按 output 校验的宿主
      render(_args, value) {
        if (value && value.ok === false) return [{ type: 'text', text: '✗ ' + String(value.reason || value.message || '没记住') }];
        const kind = value && value.kind === 'reinforced' ? '（记得更牢了）' : value && value.kind === 'superseded' ? '（旧的那条让位了）' : '';
        return [{ type: 'text', text: '✓ 记住了' + kind }];
      },
      // F15-D06（装机 P0）：宿主 schema projection 要求 parameters 为 lossless JSON——
      // 缺失=undefined → 「must be lossless JSON」→ 工具面炸、全会话不可用（装机首夜抓出）
      parameters: {
        text: { type: 'string', required: true, description: '要记住的事，一句话说清。人称：自己用平时自称，用户是「小主」，别人直接写名字。' },
        importance: { type: 'number', description: '要不要每轮挂眼前：1=不主动提就出事（约定/纪念日/禁忌）；0.5=其余。拿不准 0.5。' },
        emotion: { type: 'number', description: '情绪自评 0~1：0.8 强情绪；0.5 有情绪；留空=平淡事务。决定聚光灯强度。' },
        factKey: { type: 'string', description: '可选，格式「对象.方面」（如 小主.身高）：同键新记自动取代旧值——只给会变的事实。' },
      },
    // F15 装机校验：新版 DSH 工具必须声明 output { schema, render }（fish-memory 1.6 同款）
    output: {
      schema: {
        type: 'object',
        // F15-D14：补 memory/quotaFull——run 返回实际携带这两个字段（装机实证：缺声明被宿主
        // additionalProperties:false 拒收，工具报 invalid output）。
        additionalProperties: false,
        properties: { ok: { type: 'boolean' }, kind: { type: 'string' }, id: { type: 'string' }, message: { type: 'string' }, notice: { type: 'string' }, reason: { type: 'string' }, memory: { type: 'object' }, quotaFull: { type: 'boolean' }, timeJump: { type: 'boolean' } }, // F15-U-W3-02（致命）：quotaFull 实为 boolean（count>=quotaPerDay），声明成 object 被宿主校验拒收——写入成功但工具报错；R11-F1：补 timeJump（时间拨动搭话，write.js:205 实际携带）；R11-6-05（cc C5 轮）：补 reason（§5.6 工具闸拒答路径实际携带，声明超集惯例与 delete 工具同口径）
      },
      render(_args, value) {
        if (value && value.ok === false) return [{ type: 'text', text: '✗ ' + String(value.reason || value.message || '没记住') }];
        const kind = value && value.kind === 'reinforced' ? '（记得更牢了）' : value && value.kind === 'superseded' ? '（旧的那条让位了）' : '';
        return [{ type: 'text', text: '✓ 记住了' + kind }];
      },
    },
    };
  }

  /**
   * F15-D08 工具口：makeDeleteTool() —— 对话删除通道（设置页检索三步之外的第二入口）。
   * 两模式：{id} 精确删（软删可恢复，风险低）；{query} 模糊搜——唯一命中直接删并返回确认，
   * 多命中返回候选列表（**不删**，等大脑带 id 二次调用），无命中返回 none。
   */
  function makeDeleteTool() {
    // F15-D11：execute/handler 同一函数（新宿主认 execute，旧约定认 handler），render 顶层+output 双放
    const run = async (args) => {
      if (args.id) {
        const r = deleteMemory(String(args.id), 'manual');
        return r?.ok ? { ...r, deleted: { id: String(args.id) } } : r;
      }
      const q = String(args.query ?? '').trim();
      if (!q) return { ok: false, reason: '需要 query 或 id' };
      const hits = (getMemories() ?? []).filter((m) => (m.status ?? 'active') === 'active' && String(m.text ?? '').includes(q));
      if (hits.length === 0) return { ok: false, reason: 'none', message: '没有命中任何记忆' };
      if (hits.length === 1) {
        const r = deleteMemory(hits[0].id, 'manual');
        return { ...r, deleted: { id: hits[0].id, text: hits[0].text } };
      }
      return { ok: false, reason: 'multiple', candidates: hits.map((m) => ({ id: m.id, text: String(m.text).slice(0, 60) })), message: '命中多条，请从中选 id 再删' };
    };
    const renderFn = (_args, value) => {
      if (value && value.ok === false) return [{ type: 'text', text: '✗ ' + String(value.message || value.reason || '没删成') }];
      return [{ type: 'text', text: '✓ 已删除（软删保留，隔离区视图可恢复）' }];
    };
    return {
      name: 'forget',
      description: [
        '删除一条记忆（软删保留，隔离区视图可恢复，但请只在确属不该记时使用）。',
        '用法：先给 query（记忆里的关键词）搜候选——唯一命中自动删除；多命中会返回候选列表，',
        '从里面拿到 id 后再调一次本工具只传 id 精确删除。',
      ].join('\n'),
      parameters: {
        query: { type: 'string', description: '关键词模糊搜索候选（与 id 二选一）' },
        id: { type: 'string', description: '精确删除指定 id（多命中后的二次调用用）' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { ok: { type: 'boolean' }, reason: { type: 'string' }, id: { type: 'string' }, message: { type: 'string' }, deleted: { type: 'object' }, softDeleted: { type: 'object' }, candidates: { type: 'array' } }, // R11-12 真相（新机双轮实证+源码对账）：run 返回={...deleteMemory()即含 softDeleted 整条目, deleted:{id,text}}——两个键都在！R11-F2/F4 与上轮修复各声明一半，追着报错跑永远差一个；双键齐声明收口
        },
        render: renderFn,
      },
      render: renderFn,
      execute: run,
      handler: run,
    };
  }

  /**
   * F15-U-W6 工具口：makePersonaEditTool({ readPersonaSource }) —— L0 人设卡编辑通道（docs/12 §7.5）。
   * 设计缺口修复：l0 此前无常规写入口（备份池必然空）；编辑走 writeGuarded('l0') 全套六步，
   * 写语义四层对齐：导入+编辑=写（滚备份），回滚=恢复（消费方不滚），手改=脱管（冻结检测捕获）。
   * 替换式唯一接口（old_string→new_string）：插入/删除都归约为替换；不做整卡重写口（防截断丢段）。
   * 两防呆=安全性所在：old_string 必须**恰好唯一匹配**——0 处报找不到（防幻觉），≥2 处报不唯一（防改错位置）。
   */
  function makePersonaEditTool() {
    /** 编辑核（裸口，测试直接断言）：@returns {{ok:true, message}|{ok:false, reason}} */
    function editPersona(oldString, newString) {
      const oldS = String(oldString ?? '');
      const newS = String(newString ?? '');
      if (!oldS) return { ok: false, reason: 'old_string 必填（要被替换的原文片段）' };
      if (newString === undefined) return { ok: false, reason: 'new_string 必填（删除语义请显式传空串 ""）' }; // W6B-02：未传≠显式空串——真机桥有注入异常前科（cdc9b3a 实证），漏传 key 不得静默变删除
      if (oldS === newS) return { ok: false, reason: 'old_string 与 new_string 相同，无可编辑内容' };
      const src = readPersonaSource(); // createWrite deps 注入（F15-U-W6：index 装配传 host.readText(PERSONA_SRC) 口）
      if (src === null || src === undefined) return { ok: false, reason: 'persona.source.md 缺失或不可读' };
      // F15-U-W6b（2026-12-26 真机实证）：CRLF 文件上跨行 old_string 全部匹配不上——
      // 匹配与替换统一在 LF 归一空间进行（源、old、new 三方 \r\n→\n），落盘即归一风格。
      const srcN = src.replace(/\r\n/g, '\n');
      const oldN = oldS.replace(/\r\n/g, '\n');
      const newN = newS.replace(/\r\n/g, '\n');
      const first = srcN.indexOf(oldN);
      if (first < 0) return { ok: false, reason: 'old_string 在人设卡里找不到（注意从注入的卡片原文精确复制，含标点与换行）' };
      if (srcN.indexOf(oldN, first + 1) >= 0) return { ok: false, reason: 'old_string 在人设卡里出现多次，请在 old_string 前后多带几行原文使其唯一' };
      const r = writeGuarded('l0', srcN.slice(0, first) + newN + srcN.slice(first + oldN.length));
      if (!r?.ok) return { ok: false, reason: `人设卡写入被拒：${r?.reason ?? '未知原因'}（冻结时先到设置页总览确认内容并解冻）` };
      return { ok: true, message: '人设卡已更新（旧版已滚入备份池，可用回滚撤销）' };
    }
    const run = async (args) => editPersona(args?.old_string, args?.new_string);
    const renderFn = (_args, value) => {
      if (value && value.ok === false) return [{ type: 'text', text: '✗ ' + String(value.reason || '没改成') }];
      return [{ type: 'text', text: '✓ 人设卡已更新' }];
    };
    return {
      name: 'persona_edit',
      description: [
        '编辑人设卡（persona.source.md）——只在双方商量达成一致后调用（人设卡双签公约），不擅自改。',
        '替换式：给 old_string（要改的原文片段，从注入的人设卡里精确复制，含标点换行）和 new_string（替换后的文本）。',
        '插入一行 = old_string 取插入点邻句、new_string 写邻句+新行；删除 = new_string 写剩余邻句。',
        'old_string 必须在人设卡里唯一——找不到或多处命中都会被拒，请多带几行上下文。',
        '旧版自动进备份池，可用设置页迁移页「回滚」撤销。',
      ].join('\n'),
      parameters: {
        old_string: { type: 'string', required: true, description: '要被替换的原文片段（必须唯一匹配）' },
        new_string: { type: 'string', required: true, description: '替换后的文本（插入/删除也用此表达）' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { ok: { type: 'boolean' }, reason: { type: 'string' }, message: { type: 'string' } },
        },
        render: renderFn,
      },
      render: renderFn,
      execute: run,
      handler: run,
    };
  }

  return { addMemory, makeRememberTool, makeDeleteTool, makePersonaEditTool, flushEnrich, deleteMemory, updateMemory, restore, getMemories, storeAll }; // F15-D34：视图/purge 编排需要裸读写口；F15-U-W6：persona_edit（裸断言走工具 execute 即可）；§六 updateMemory
}
