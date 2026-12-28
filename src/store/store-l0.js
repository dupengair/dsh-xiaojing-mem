// store/store-l0.js —— L0 人设格式转换（无 JSON：persona.source.md 双段注释，纯格式零 IO）
// 依据：docs/12 §5.5 + §8：校验=双注释存在 + 上下半区合体 ≤4000 字（灰度定案 2000→4000，见 LIMIT 注）。
// buildFromSource() 生成动作要调 writeGuarded 落盘——F5 后接，本文件只管格式。

const TOP_MARK = '<!-- 上半区 -->';
const BOTTOM_MARK = '<!-- 下半区 -->';
const LIMIT = 4000; // 灰度·人设单源定案（2026-12-16 小主拍板）：插件版全文 2922 字直进 L0，预留新增余量——B 方案单源化

function fail(op, cause) {
  const err = new Error(`l0 ${op} 失败：${cause}`);
  err.cause = { layer: 'l0', op, cause };
  throw err;
}

/** 上半区/下半区 → persona.source.md 文本；内容不得含分隔标记字面量（防 fromFileSource 错位切割，R1.8 F-08） */
export function toFileSource(top, bottom) {
  for (const [name, part] of [['上半区', top], ['下半区', bottom]]) {
    if (part.includes(TOP_MARK) || part.includes(BOTTOM_MARK)) {
      fail('toFileSource', `${name}内容含分隔标记字面量`);
    }
  }
  if (top.length + bottom.length > LIMIT) {
    fail('toFileSource', `上下半区合体 ${top.length + bottom.length} 字超上限 ${LIMIT}`);
  }
  return `${TOP_MARK}\n${top}\n${BOTTOM_MARK}\n${bottom}\n`;
}

/** persona.source.md 文本 → {head, top, bottom}（head=上半区标记之前的原文，含头注释；双注释必须存在）
 *  §4.4a-08（cc 方案评审）：强语义人格页服务端重组用三元组——fromFileSource 丢头注释，
 *  第一次保存就会把模板版本注释/用户自写说明抹掉。 */
export function parseFileSource(text) {
  // cc-R11-3（P2）：CRLF 归一——host.readText 不做行尾归一，记事本手改的 CRLF 文件会切出
  // 带 \r 的半区文本（注入进人设卡+字数虚高+盘上混合行尾）。head 一并归一，读写两向对称。
  const src = String(text).replace(/\r\n/g, '\n');
  const topIdx = src.indexOf(TOP_MARK);
  const bottomIdx = src.indexOf(BOTTOM_MARK);
  if (topIdx === -1 || bottomIdx === -1 || bottomIdx < topIdx) {
    fail('fromFileSource', '双半区注释缺失或顺序不对');
  }
  const head = src.slice(0, topIdx);
  const top = src.slice(topIdx + TOP_MARK.length, bottomIdx).replace(/^\n/, '').replace(/\n$/, '');
  const bottom = src.slice(bottomIdx + BOTTOM_MARK.length).replace(/^\n/, '').replace(/\n$/, '');
  return { head, top, bottom };
}

/** persona.source.md 文本 → {top, bottom}（双注释必须存在） */
export function fromFileSource(text) {
  const { top, bottom } = parseFileSource(text);
  return { top, bottom };
}

/**
 * 上下半区 → 注入整卡文本（生成产物 l0.md 的内容，F15-D35 人设生成器）。
 * 手动改源不经 toFileSource 的长度守卫，生成时这里再守一次（合体超限拒绝生成）。
 */
export function buildCard(top, bottom) {
  if (top.length + bottom.length > LIMIT) {
    fail('buildCard', `上下半区合体 ${top.length + bottom.length} 字超上限 ${LIMIT}`);
  }
  return [top, bottom].filter(Boolean).join('\n\n');
}

/**
 * 源文件文本 → 初始化状态分类器（docs/12 §2a D02，2026-12-27 cc 审查定案）。
 * missing=读不到文件（null/undefined）；empty=空文件（trim 为空，与 missing 同待遇，
 * 永不冻结——judge 对 l0 空文本放行，见 store-common.js）；bad=双标记缺失/顺序不对；
 * ok=可正常解析。纯函数：IO 由调用方（index.js personaState）组装。
 */
export function classifyPersona(srcText) {
  if (srcText == null) return 'missing';
  // CR P2-6：剥 BOM——Windows 记事本「UTF-8 with BOM」空文件以 \uFEFF 开头，trim 不剥
  if (!String(srcText).replace(/^\uFEFF/, '').trim()) return 'empty';
  try { fromFileSource(srcText); return 'ok'; } catch { return 'bad'; }
}
