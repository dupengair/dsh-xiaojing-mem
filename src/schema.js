// schema.js —— F1 功能点 A：数据契约 + 规范化
// 素材：docs/12 §5.1~5.3（字段表/外壳/时间戳）+ §7.2-1（normalize 六补齐）
// 约定：时间一律 UTC ISO 8601 定长字符串（字典序=时间序）；时钟与随机数由 ctx 注入（nowClock 注入制）。

/** L1 一条记忆的字段表（19 个：对照 fish-memory 删 2、继承 8、新增 6，另加强化记账三件套） */
export const L1_FIELDS = [
  'id',
  'text',
  'importance',
  'related',
  'activation0',
  'activationAnchor',
  'status',
  'factKey',
  'replacedBy',
  'validFrom',
  'recordedAt',
  'emotion',
  'emotionSource',
  'tag',
  'reinforcedAt',
  'lastReinforcedDay',
  'reinforceCount',
  'reason',
  'deletedAt',
];

/** 毫秒 → UTC ISO 8601 定长字符串 */
export function toIso(ms) {
  return new Date(ms).toISOString();
}

/** 通用外壳：所有层文件统一（照抄 fish-memory 防线） */
export function makeShell({ policy = {} } = {}) {
  return { version: 1, policy, purgeEpoch: 0, body: {} };
}

export function clamp01(n, name, def) {
  // F15-D14：模型侧可能把数值参数序列化成字符串（装机实证：importance:"0.5" 穿透宿主投影）——
  // 数值字符串宽容收下，其余形态照旧拒收（宽松入口+严格出口：落库仍是 clamp 后的 number）。
  // F15-U-W6B2（2026-12-27 新机实证）：字符串化的 null 也穿——"emotion":"null"（字符串）会被
  // Number("null")=NaN 拒收报「必须是数值」，而语义=未提供。null/'null'/'undefined'/空串
  // 一律按「未提供」落 def（importance→0.5、emotion→null），与缺省同路径。
  if (n === null || n === undefined) return def;
  if (typeof n === 'string') {
    const s = n.trim();
    if (s === '' || s === 'null' || s === 'undefined') return def;
    const parsed = Number(s);
    if (Number.isFinite(parsed)) return clamp01(parsed, name, def);
  }
  if (typeof n !== 'number' || Number.isNaN(n)) {
    const err = new Error(`normalize 失败：${name} 必须是数值`);
    err.cause = { layer: 'l1', op: 'normalize', field: name };
    throw err;
  }
  return Math.min(1, Math.max(0, n));
}

function checkFactKey(key) {
  // 只查形：非空 + 点不超过一个（键里不许带值的语义，靠工具 description 引导）
  if (typeof key !== 'string' || key.length === 0 || (key.match(/\./g) || []).length > 1) {
    const err = new Error(`normalize 失败：factKey 非法（须非空且至多一个点）：${key}`);
    err.cause = { layer: 'l1', op: 'normalize', field: 'factKey' };
    throw err;
  }
}

/**
 * 规范化一条 L1 记忆：六补齐 + 非法输入拒绝，产出完整 19 字段条目（reason/deletedAt 见 docs/12 §5.2 主表）。
 * @param {object} input 大脑给的原始参数（text 必填，其余可选）
 * @param {object} ctx   { now: 毫秒, sessionName: 会话名, rng: () => [0,1) }
 */
export function normalize(input, ctx) {
  const raw = input.text;
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    const err = new Error('normalize 失败：text 必须是非空字符串');
    err.cause = { layer: 'l1', op: 'normalize', field: 'text' };
    throw err;
  }
  // R2-F-04：换行折叠为空格——记忆是单行事实，注入块靠「- 」行结构，
  // 不消毒的话多行 text 可在注入块里伪造独立行（write 侧 dedupe 与词面切分同受益）
  const text = raw.replace(/\r?\n/g, ' ').trim();
  const importance = clamp01(input.importance, 'importance', 0.5); // undefined/字符串化 null → 0.5
  const emotion = clamp01(input.emotion, 'emotion', null); // undefined/显式 null/字符串化 null → null（未提供）
  if (input.factKey !== undefined && input.factKey !== null) checkFactKey(input.factKey);

  const id = `m${ctx.now.toString(36)}${Math.floor((ctx.rng ?? Math.random)() * 46656)
    .toString(36)
    .padStart(3, '0')}`;
  const nowIso = toIso(ctx.now);

  return {
    id,
    text,
    importance,
    // related：默认空（新写入条由 enrich 扩词回填）；迁移桥透传旧 related（F9-A：
    // 工具口 makeRememberTool 无 related 参数不受影响，docs/12 §12.2-② 旧 related 原样带入）
    related: Array.isArray(input.related) ? input.related : [],
    activation0: 1,
    activationAnchor: 1,
    status: ['active', 'replaced', 'refinedSkip', 'deleted'].includes(input.status) ? input.status : 'active', // F15-R3-D34-04：迁移桥透传软删标记（非法值落 active）
    factKey: input.factKey ?? null,
    replacedBy: null,
    validFrom: input.validFrom ?? nowIso, // 补记：显式传入过去时间则尊重；否则成立即今日
    // recordedAt：默认记的时刻；迁移桥（import-legacy）透传旧 createdAt——衰减看它，
    // 不透传几百条旧记忆会全变「今天记的」（F9-A 实现期补齐，docs/12 §12.2-② 语义落点）
    recordedAt: input.recordedAt ?? nowIso,
    emotion,
    // emotionSource：'self'=日常写入 / 'legacy'=旧库导入（emotion 可能留空，来源可查）
    emotionSource: input.emotionSource === 'legacy' ? 'legacy' : 'self',
    // F15-D12：tag 必须是无损 JSON 安全的字符串——sessionName 可能是取值函数（apply 形态，
    // 写入瞬间取值）或字符串（测试形态）；无论哪种形态都归一成字符串，防函数/undefined
    // 混进记忆与工具回执（宿主 walkJsonValue 会整体拒收）。
    // F15-R3-D34-04：软删标记透传（迁移桥旧墓碑一并搬入时带 reason/deletedAt；日常写入默认 null）
    reason: input.reason ?? null,
    deletedAt: input.deletedAt ?? null,
    tag: (() => {
      const s = typeof ctx.sessionName === 'function'
        ? ctx.sessionName()
        : ctx.sessionName;
      const out = s == null ? 'default' : String(s);
      return out.length > 0 ? out : 'default';
    })(),
    reinforcedAt: null,
    lastReinforcedDay: null,
    reinforceCount: 0,
  };
}
