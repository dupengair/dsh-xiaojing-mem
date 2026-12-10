// decay.js —— F3 功能点：第三关鲜活度引擎（无状态）
// 素材：docs/12 §9（三接口/半衰期/聚光灯/恒不衰减）+ 口径定案 C/D/E/F（蓝图 1.7）
// 铁律：纯函数零 IO、永不落盘、不缓存——「温度计不存温度，量的时候才有」。
//       衰减只降排序永不下架；importance=1 恒 A 不衰减（stable_profile 记一辈子）。

const DAY = 24 * 60 * 60 * 1000;

/** 日粒度去重键（UTC，照 lastReinforcedDay 口径：YYYY-MM-DD） */
function dayKey(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** A 的起点口径（定案 C）：锚值=activationAnchor、起点=reinforcedAt；无强化记录回退 activation0/recordedAt */
function baseOf(memory) {
  if (memory.reinforcedAt) {
    return { value: memory.activationAnchor, at: Date.parse(memory.reinforcedAt) };
  }
  return { value: memory.activation0, at: Date.parse(memory.recordedAt) };
}

/**
 * 现算当下鲜活度。A=A0×2^(-天数/H)，H=30×(1+2I)；E=emotion×2^(-天数/7)。
 * E 的起点与 A 同源（口径 C 配对）；emotion=null → E=null（定案 D，排序按 0 参与）。
 * P=importance 原样透出不现算（定案 F）。
 * @param {object} memory L1 完整条目（17 字段）
 * @param {number} now    毫秒时间戳
 * @returns {{A:number, E:number|null, P:number}}
 */
export function current(memory, now) {
  const I = memory.importance;
  const base = baseOf(memory);
  const elapsedDays = Math.max(0, (now - base.at) / DAY); // 时钟回拨夹 0，不回血（用例 11）
  const halfLifeDays = 30 * (1 + 2 * I);
  const A = I === 1 || elapsedDays === 0 ? base.value : base.value * Math.pow(2, -elapsedDays / halfLifeDays);
  const E = memory.emotion == null ? null : memory.emotion * Math.pow(2, -elapsedDays / 7);
  return { A, E, P: I };
}

/**
 * 强化回温（与 write.dedupe 同一套公式，F4 时抽公共一处实现两处调用）。
 * A'=A+0.2×(1-A)，刷五字段：activation0/activationAnchor/reinforcedAt/lastReinforcedDay/reinforceCount。
 * 同日重复强化不重复记账（定案 E）：返回 {收益:0, 重复:true}，五字段不动。
 * 纯函数：不原地改传入对象。
 * @param {object} memory L1 完整条目
 * @param {number} now    毫秒时间戳
 * @returns {{memory:object, 收益:number, 重复:boolean}}
 */
export function strengthen(memory, now) {
  const today = dayKey(now);
  if (memory.lastReinforcedDay === today) {
    return { memory, 收益: 0, 重复: true };
  }
  const { A } = current(memory, now);
  const next = A + 0.2 * (1 - A);
  return {
    memory: {
      ...memory,
      activation0: next,
      activationAnchor: next,
      reinforcedAt: new Date(now).toISOString(),
      lastReinforcedDay: today,
      reinforceCount: memory.reinforceCount + 1,
    },
    收益: 0.2 * (1 - A),
    重复: false,
  };
}

/**
 * 冷报告：V1 空实现立口（docs/12 §9.1——V2 沉淀层用来找「冷了值得沉淀的记忆」，避免将来改签名）。
 * @param {number} _now 毫秒时间戳（V2 起用）
 * @returns {never[]}
 */
export function coldReport(_now) {
  return [];
}
