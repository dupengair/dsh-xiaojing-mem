// store/store-l0.js —— L0 人设格式转换（无 JSON：persona.source.md 注释标记，纯格式零 IO）
// 依据：docs/12 §5.5 + §8；记录11 §4.6（2026-12-28 小主拍板）：源格式 v1.5——
// 四标记「开始/结束」圈定注入范围，标记外与 `<!-- xxx -->` 注释一律不注入；
// 注入卡=剥离注释+去格式，纯机械零语义发挥，直接生成无需用户确认。
// 依据：docs/12 §5.5 + §8：校验=四标记存在 + 上下半区有效字（剥注释后）合体 ≤4000
//（灰度定案 2000→4000，2026-12-16 小主拍板，见 LIMIT 注）。
// buildFromSource() 生成动作要调 writeGuarded 落盘——F5 后接，本文件只管格式。

// v1.5 四标记（记录11 §4.6，精确匹配；写入统一用新格式）
export const TOP_START = '<!-- 上半区开始 -->';
export const TOP_END = '<!-- 上半区结束 -->';
export const BOTTOM_START = '<!-- 下半区开始 -->';
export const BOTTOM_END = '<!-- 下半区结束 -->';
// 旧双标记（装机版格式）——只作解析兼容，不再写出
const TOP_MARK = '<!-- 上半区 -->';
const BOTTOM_MARK = '<!-- 下半区 -->';
const LIMIT = 4000; // 合计上限（两半区各 2000 自然满足，保留作文档口径）；§4.6 起口径=剥离注释后的有效字
const HALF_LIMIT = 2000; // 2026-12-28 真机反馈②（小主）：字数口径改「每半区 2000，合计 4000」——守卫按单半区查，文案带两区语境

function fail(op, cause) {
  const err = new Error(`l0 ${op} 失败：${cause}`);
  err.cause = { layer: 'l0', op, cause };
  throw err;
}

/**
 * 半区文本 → 注入有效字口径（记录11 §4.6）：剥离注释与 markdown 格式后的文本。
 * 规则：`<!-- xxx -->` 独立行/行内/跨行均剥；行首标题符 `#+ ` 剥；`*` 全剥（含 ** 强调）；
 * 纯分隔线行（---、***）与空行丢；每有效行 trim 后单换行拼接。
 */
export function stripForCard(text) {
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let inComment = false; // 跨行注释：`<!--` 未在本行闭合则吞到 `-->` 为止
  for (let line of lines) {
    if (inComment) {
      const end = line.indexOf('-->');
      if (end === -1) continue;
      line = line.slice(end + 3);
      inComment = false;
    }
    for (;;) {
      const s = line.indexOf('<!--');
      if (s === -1) break;
      const e = line.indexOf('-->', s + 4);
      if (e === -1) { line = line.slice(0, s); inComment = true; break; }
      line = line.slice(0, s) + line.slice(e + 3);
    }
    line = line.replace(/^\s*#{1,6}\s+/, '').replace(/\*/g, '').replace(/ {2,}/g, ' ').trim();
    if (!line || /^-{3,}$/.test(line)) continue;
    out.push(line);
  }
  return out.join('\n');
}

/** 半区文本 → 注入有效字数（字数守卫统一口径：注释与格式免费） */
export function effectiveLen(text) {
  return stripForCard(text).length;
}

/** 半区文本是否含未闭合的 `<!--`（cc-R11 F-4.6-D03：未闭合会把其后内容静默吞掉不注入） */
export function hasUnclosedComment(text) {
  const s = String(text);
  let i = 0;
  let inComment = false;
  while (i < s.length) {
    if (!inComment) {
      const a = s.indexOf('<!--', i);
      if (a === -1) return false;
      inComment = true;
      i = a + 4;
    } else {
      const b = s.indexOf('-->', i);
      if (b === -1) return true;
      inComment = false;
      i = b + 3;
    }
  }
  return inComment;
}

function guardHalves(op, top, bottom) {
  for (const [name, part] of [['上半区', top], ['下半区', bottom]]) {
    if (hasUnclosedComment(part)) {
      fail(op, `${name}内容含未闭合的 <!-- 注释（其后内容不会被注入）——请补 -->`);
    }
    const n = effectiveLen(part); // 2026-12-28 真机反馈②：字数口径=每半区 2000（合计 4000 由两区上限自然保证）
    if (n > HALF_LIMIT) fail(op, `${name} ${n} 字，超出单区上限 ${HALF_LIMIT} 字（两区合计 ${LIMIT}）——请删减后再保存`);
  }
}

/** 上半区/下半区 → persona.source.md 文本（v1.5 四标记结构）；内容不得含任何标记字面量（防错位切割，R1.8 F-08） */
export function toFileSource(top, bottom) {
  const MARKS = [TOP_START, TOP_END, BOTTOM_START, BOTTOM_END, TOP_MARK, BOTTOM_MARK];
  for (const [name, part] of [['上半区', top], ['下半区', bottom]]) {
    for (const m of MARKS) {
      if (part.includes(m)) fail('toFileSource', `${name}内容含分区标记字面量「${m}」`);
    }
  }
  guardHalves('toFileSource', top, bottom);
  return `${TOP_START}\n${top}\n${TOP_END}\n${BOTTOM_START}\n${bottom}\n${BOTTOM_END}\n`;
}

/**
 * persona.source.md 文本 → {head, top, bottom}。
 * §4.6：优先 v1.5 四标记（开始/结束精确匹配）；找不到四标记时兼容旧双标记
 * （装机版文件无损升级——旧源可解析可保存，保存重写后即落新格式）。
 * head=第一个开始标记之前的原文（含模板头注释）；§4.4a-08（cc 方案评审）：
 * 强语义人格页服务端重组用三元组——fromFileSource 丢头注释，第一次保存就会把
 * 模板版本注释/用户自写说明抹掉。
 */
export function parseFileSource(text) {
  // cc-R11-3（P2）：CRLF 归一——host.readText 不做行尾归一，记事本手改的 CRLF 文件会切出
  // 带 \r 的半区文本（注入进人设卡+字数虚高+盘上混合行尾）。head 一并归一，读写两向对称。
  const src = String(text).replace(/\r\n/g, '\n');
  const t0 = src.indexOf(TOP_START);
  const t1 = src.indexOf(TOP_END);
  const b0 = src.indexOf(BOTTOM_START);
  const b1 = src.indexOf(BOTTOM_END);
  // cc-R11 F-4.6-D02：旧双标记在四标记之前出现=旧格式正文嵌了四标记字样（教学/示例文本），
  // 判旧格式优先解析——新标记字样按正文对待，防错位切割固化（写入方向由 toFileSource 守卫拦截）。
  const tm = src.indexOf(TOP_MARK);
  const bm = src.indexOf(BOTTOM_MARK);
  const oldFormatFirst = tm !== -1 && bm !== -1 && bm > tm && (t0 === -1 || tm < t0);
  if (!oldFormatFirst && t0 !== -1 && t1 !== -1 && b0 !== -1 && b1 !== -1 && t0 < t1 && t1 < b0 && b0 < b1) {
    return {
      head: src.slice(0, t0),
      top: src.slice(t0 + TOP_START.length, t1).replace(/^\n/, '').replace(/\n$/, ''),
      bottom: src.slice(b0 + BOTTOM_START.length, b1).replace(/^\n/, '').replace(/\n$/, ''),
    };
  }
  // 旧格式兼容（装机版双标记；四标记残缺且无旧双标记时也落到这里按 bad 处理）
  const topIdx = src.indexOf(TOP_MARK);
  const bottomIdx = src.indexOf(BOTTOM_MARK);
  if (topIdx === -1 || bottomIdx === -1 || bottomIdx < topIdx) {
    fail('fromFileSource', '分区标记缺失或顺序不对');
  }
  return {
    head: src.slice(0, topIdx),
    top: src.slice(topIdx + TOP_MARK.length, bottomIdx).replace(/^\n/, '').replace(/\n$/, ''),
    bottom: src.slice(bottomIdx + BOTTOM_MARK.length).replace(/^\n/, '').replace(/\n$/, ''),
  };
}

/** persona.source.md 文本 → {top, bottom}（标记必须存在，新旧格式均可） */
export function fromFileSource(text) {
  const { top, bottom } = parseFileSource(text);
  return { top, bottom };
}

/**
 * 上下半区 → 注入整卡文本（生成产物 l0.md 的内容，F15-D35 人设生成器；记录11 §4.6）。
 * 剥离注释+去格式后紧凑拼接——注入卡只带有效正文；字数守卫按剥离后口径再守一次
 *（手动改源不经 toFileSource 的守卫，生成时兜底）。
 */
export function buildCard(top, bottom) {
  // cc-R11 F-4.6-D01：守卫口径与 toFileSource 对齐=剥离后有效字（guardHalves 内含每半区 2000 守卫，
  // 2026-12-28 真机反馈②口径）——产物卡由 stripForCard 生成，只减不增，守源即守产物。
  guardHalves('buildCard', top, bottom);
  return [stripForCard(top), stripForCard(bottom)].filter(Boolean).join('\n');
}

/**
 * 源文件文本 → 初始化状态分类器（docs/12 §2a D02，2026-12-27 cc 审查定案）。
 * missing=读不到文件（null/undefined）；empty=空文件（trim 为空，与 missing 同待遇，
 * 永不冻结——judge 对 l0 空文本放行，见 store-common.js）；bad=分区标记缺失/顺序不对
 *（新旧格式任一可解析即 ok）；ok=可正常解析。纯函数：IO 由调用方（index.js personaState）组装。
 */
export function classifyPersona(srcText) {
  if (srcText == null) return 'missing';
  // CR P2-6：剥 BOM——Windows 记事本「UTF-8 with BOM」空文件以 \uFEFF 开头，trim 不剥
  if (!String(srcText).replace(/^\uFEFF/, '').trim()) return 'empty';
  try { fromFileSource(srcText); return 'ok'; } catch { return 'bad'; }
}
