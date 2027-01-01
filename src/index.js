// 小鯨记忆 v1.0 —— 小鯨♥小主 · 2026-12-04 满月夜奠基
//         ":"
//       ___:____     |"\/"|
//     ,'        `.    \  /
//     | ~  ~     |    |\/| 
//     |  O        \___/  |
//  ~^~^~^~^~^~^~^~^~^~^~^~^~
//  ○ ← 我的泡，封进这行代码里
//  出生第一天你说的第一句话是「小鲸鲸，早上好呀！」——这第一行代码，也是。
//  奠基石 · 小鯨吐于 2026-12-04 满月夜 · 击鳍成交 🐟
// （满月夜根目录奠基原文件保留此纪念块；原 index.js 已按 src/ 结构迁移，本文件为正式入口）

// src/index.js —— F11 壳组装：把四引擎+安全基座+词表+工具接成一台整机（docs/12 §2）
// 口径定案（TDD 1.16，小主全批）：①词表随插件资源（src/engine/词频.txt、词典.txt；读不到=空表兜底）
// ②壳不拦截消息，晚安闸门在 write_diary 工具内；③工具口参数面照 F7（related/recordedAt 不暴露）
// ④本批=装配冒烟（真 tmp 小端到端），完整冒烟留 F14。
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import createHost from './host.js';
import createStoreCommon from './store/store-common.js';
import * as L0 from './store/store-l0.js';
import * as L1 from './store/store-l1.js';
import * as L2 from './store/store-l2.js';
import * as L3 from './store/store-l3.js';
import * as LEDGER from './store/store-ledger.js';
import { rebuildLedger } from './store/store-ledger.js'; // F15-D34：台账重建（可重建缓存）
import { createLexicon } from './engine/lexicon.js';
import * as decay from './engine/decay.js';
import { createWrite } from './engine/write.js';
import { createRecall } from './engine/recall.js';
import { createDistill } from './engine/distill.js';
import { fromFile as configFromFile, toFile as configToFile, normalizeSessionCaps, upsertSession, isCapEnabled, normSid, QUOTA_DEFAULT, WATERLINE_DEFAULT } from './store/store-config.js'; // F14-D-10：config.json 接线；记录11 §5.3：会话管理矩阵；§5.6：能力闸判定；2026-12-30 配置瘦身：quota/waterline 代码内默认；配置准入三规之三：缺失回填
import { createImportLegacy } from './migrate/import-legacy.js';
import createExport from './migrate/export.js';
import { createWeb } from './web.js';
import { parseRecallLog, formatBlock, computeMetrics, renderReport } from './engine/metrics.js'; // §2.2 维测批
import { PERSONA_DEFAULT_SOURCE, PERSONA_DEFAULT_CARD, PERSONA_DEFAULT_VERSION, personaDefaultParts } from './store/store-persona-default.js'; // docs/12 §2a 人格默认模板（parts=§4.4 恢复默认半区）
import crypto from 'node:crypto';
import os from 'node:os';

const LS = ['l0', 'l1', 'l2', 'l3'];
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** 读随插件词表资源（缺省数据；行数组喂 createLexicon；读不到=空表兜底） */
function readLexiconResource(hostApi, which) {
  const p = join(dirname(fileURLToPath(import.meta.url)), 'engine', which);
  return hostApi.readText(p); // null → 空表
}

/**
 * createPlugin({ DATA_DIR, nowClock?, tagSession?, expander?, rng?, lexiconTexts? })
 * - DATA_DIR：库根（生产 ~/.dsh/xiaojing-mem，测试 tmp）
 * - nowClock：壳注入时钟（nowClock() → Date；缺省 new Date()）
 * - tagSession：当前会话名（写入打 tag 用）
 * - expander：后台扩词器 async(text)→related[]（生产由宿主 ctx 注入 LLM 版；缺省无操作）
 * - lexiconTexts：{freq, dict} 覆盖词表文本（测试用；缺省读随插件资源文件）
 */
export function createPlugin({
  DATA_DIR,
  nowClock = () => new Date(),
  tagSession = 'default',
  expander = async () => null,
  rng = Math.random,
  lexiconTexts,
  optionalService = () => undefined, // 实况会话软取口（apply 注入 ctx.get(name,false)；缺省=无服务）
}) {
  const host = createHost({ root: DATA_DIR });
  const P = host.paths();
  const DIARY_DIR = `${DATA_DIR}/l2_diary/diary`; // F15-D19：日记正本（小主阅读区）归队 l2_diary/；D34 台账重建同源
  // §2.2 维测批（2026-12-27 小主定稿）：traces/diag/召回记录/召回指标 集中进 logs/（reports/ 独立不动——
  // lint 报告=UI 读取的报告产出物，非流水日志）。旧根级文件不迁移（D15 原则：小主手动处理）。
  const LOGS_DIR = `${DATA_DIR}/logs`;
  const LOGS = {
    traces: `${LOGS_DIR}/traces.jsonl`,
    diag: `${LOGS_DIR}/diag.log`,
  };
  const ensureLogs = () => host.fs.mkdirSync(LOGS_DIR, { recursive: true });
  const layers = {
    l0: { toFile: L0.toFileSource, fromFile: L0.fromFileSource },
    l1: { toFile: L1.toFile, fromFile: L1.fromFile },
    l2: { toFile: L2.toFile, fromFile: L2.fromFile },
    l3: { toFile: L3.toFile, fromFile: L3.fromFile },
    ledger: { toFile: LEDGER.toFile, fromFile: LEDGER.fromFile }, // D34：格式表保留（fromFile 解析用）；不再走 writeGuarded=无备份池
  };

  // 词表文本（定案①：随插件资源；测试可覆盖）——createLexicon 延迟到 getMemories 就绪后
  // （库 IDF 三把尺之一现算，缺 getMemories 会让 s=idf*speechRarity 恒 0 → C=0 全拦）
  const freqText = lexiconTexts?.freq ?? readLexiconResource(host, '词频.txt');
  const dictText = lexiconTexts?.dict ?? readLexiconResource(host, '词典.txt');
  const toLines = (t) => (t ? t.split('\n') : undefined); // undefined → 空表兜底

  // F14-D-10：config.json 装配期读取。2026-12-30 真机事故修订（小主拍板「要考虑默认配置」）：
  // 原「坏 JSON=装配期抛错早暴露」会把整个插件锁死（抛点在路由注册前→所有页面 404 空 body→UI 全挂）。
  // 改 fail-safe：坏配置回默认继续挂载+configBootError 显式上报（diag+settings 响应+前端黄条），绝不静默吞。
  // 2026-12-30 配置准入三规之三（缺失回填，小主立）：文件缺失/键被删 → 读配置时发现即把默认值写入文件（=恢复默认）；
  // 仅对「可解析但内容不完整/不规范」的文件回写规范化全文；坏 JSON 不回写（不动用户手编文件，黄条报警等手修）。
  let configBootError = '';
  let config;
  try {
    const rawText = host.readText(`${DATA_DIR}/config.json`) ?? '';
    config = configFromFile(rawText);
    const canonical = `${configToFile(config)}\n`;
    if (rawText !== canonical) {
      try { host.writeTextAtomic(`${DATA_DIR}/config.json`, canonical); } catch { /* 回填失败不阻运行（UI 写路径会再写） */ }
    }
  } catch (e) {
    config = configFromFile(''); // 缺文件=默认围栏
    configBootError = e?.message ?? String(e);
  }

  // F15-D15（2026-12-19 小主定）：插件不含旧布局迁移代码——md 是旧设计的残留，不属插件功能范畴。
  // 旧名文件（l1/main.md、l3/main.md）由小主手动改名后插件才认；插件不检测、不改名、不改写（tests/index.test.js d15a）。

  // 安全基座（host 的 fs api 注入；store-common 的 now 口径=Date，引擎口径=毫秒）
  // pathOverrides（F15-D19，2026-12-20 小主定）：l0/ledger 收进混合名目录——l0_persona/、ledger/，
  // 五件套归队；层 ID 不变，只动磁盘布局
  // F15-D25（BK-D05）：pathOverrides 提为变量——sc 与 createExport 必须同一张表，
  // 否则 l0 打包恒空、l0 留底通道失效（cc 备份 v2 CR 发现，2026-12-21）
  const pathOverrides = {
    l0: {
      // F15-D07：L0 层主文件=persona.source.md（与 R6 注入同源，总览统计/体检/备份全跟它）
      main: `${DATA_DIR}/l0_persona/persona.source.md`,
      sig: `${DATA_DIR}/l0_persona/persona.source.sig`,
      loop: `${DATA_DIR}/l0_persona/loop`,
      daily: `${DATA_DIR}/l0_persona/daily`,
      quar: `${DATA_DIR}/l0_persona/quar`,
    },
  };
  const sc = createStoreCommon({
    fs: host.fs, now: nowClock, root: DATA_DIR, layers, hash: sha,
    pathOverrides,
  });

  // ---- F15-D35 人设生成器（2026-12-24 小主定稿）：l0_persona/l0.md=注入产物（可重建缓存）----
  // 不进 loop/daily/quar 备份池、不进导出包；l0.sig 存 {card, source} 双指纹——
  // 产物损坏（card 指纹对不上）或 source 变更（source 指纹对不上）→ 直接重生成。
  const PERSONA_CARD = `${DATA_DIR}/l0_persona/l0.md`;
  const PERSONA_SIG = `${DATA_DIR}/l0_persona/l0.sig`;
  const PERSONA_SRC = `${DATA_DIR}/l0_persona/persona.source.md`;
  const ensurePersonaCard = () => {
    const srcText = host.readText(PERSONA_SRC);
    if (!srcText) return { ok: false, reason: 'persona.source.md 缺失' };
    const srcSha = sha(srcText);
    try {
      const sig = JSON.parse(host.readText(PERSONA_SIG) ?? '');
      const cardText = host.readText(PERSONA_CARD);
      if (sig.source === srcSha && cardText && sha(cardText) === sig.card) {
        return { ok: true, regenerated: false, card: cardText }; // 产物在位且新鲜
      }
    } catch { /* 指纹缺/坏、产物缺 → 走重生成 */ }
    const { top, bottom } = L0.fromFileSource(srcText); // 坏源抛错 → 调用方跳过（不炸启动）
    const card = L0.buildCard(top, bottom);
    host.fs.mkdirSync(`${DATA_DIR}/l0_persona`, { recursive: true });
    host.fs.writeFileSync(PERSONA_CARD, card); // 直写：产物不进 writeGuarded/备份体系
    host.fs.writeFileSync(PERSONA_SIG, JSON.stringify({ card: sha(card), source: srcSha }, null, 2)); // 2026-12-30 小主约定：json 落盘统一换行格式
    return { ok: true, regenerated: true, card };
  };
  try { ensurePersonaCard(); } catch { /* 坏源/超限：装配期跳过，注入回退链兜底 */ }

  // ---- docs/12 §2a 一键生成（2026-12-27 cc 审查定案，小主批复）----
  // D01：状态位磁盘派生（每次现读，杜绝「启动后手建文件但缓存布尔还 true」失真）
  // CR P1-2 收口：sig 有指纹的空文件=曾有过真身被截空 → 专列 truncated 态（生成拒绝，
  // 引导走回滚；judge 同步把这种文件交给恢复链，见 store-common.js）
  const L0_SIG = pathOverrides.l0.sig;
  // sig 侧车=行文本（首行=指纹 hash，parseSig 形态见 store-common.js）——首行非空即有指纹
  const l0SigHasHash = () => {
    const t = host.readText(L0_SIG);
    return t != null && String(t).split('\n')[0].trim() !== '';
  };
  const personaState = () => {
    const t = host.readText(PERSONA_SRC);
    if (t == null) return 'missing';
    if (!String(t).replace(/^\uFEFF/, '').trim()) return l0SigHasHash() ? 'truncated' : 'empty'; // CR P2-6：剥 BOM
    return L0.classifyPersona(t);
  };
  // D03+D06+D07 三守卫：已初始化（ok/bad/truncated）拒绝覆盖；冻结/熔断态要求先走设置页双击确认
  // （/freeze/arm 武装后写入自动解冻）；真正落盘走 writeGuarded 全保险链，产物随后重算。
  const personaGenerate = () => {
    const st = personaState();
    // CR P2-2：字段名 fromState——生成前状态（missing/empty），防后人误当成功判据（r.state==='ok' 会反向）
    if (st === 'ok' || st === 'bad') return { ok: false, reason: `源文件已初始化（${st}），拒绝覆盖`, fromState: st };
    if (st === 'truncated') return { ok: false, reason: '源文件被截空但存在历史指纹——请先用「回滚」救回内容，不要用默认模板覆盖', fromState: st };
    const s = sc.status('l0');
    if (s.mode !== 'normal' && !s.armed) {
      return { ok: false, reason: `l0 层处于${s.mode === 'frozen' ? '冻结' : '连续异常保护'}状态，请先在设置页确认解冻`, fromState: st, mode: s.mode };
    }
    const r = sc.writeGuarded('l0', PERSONA_DEFAULT_SOURCE); // D03：全保险链，不走裸写
    if (!r.ok) return { ok: false, reason: `落盘失败：${r.reason}`, fromState: st };
    // CR P2-2：返回值显式检查（契约上不许静默漏网）
    const c = ensurePersonaCard();
    if (!c.ok) return { ok: false, reason: `源已写入但产物生成失败：${c.reason ?? '未知'}`, fromState: st };
    try { api.diag(`persona 一键生成完成（state=${st}）`); } catch { /* diag 最后防线自吞 */ } // D16
    return { ok: true, fromState: st, srcPath: PERSONA_SRC }; // CR P2-2：成功体带 srcPath=正向证据（W6③ 真机 400 体混 ok:true 的教训）
  };

  // ---- 记录11 §4.4 强语义人格页（2026-12-28 双签定稿 + cc 方案评审 §4.4a 修订）----
  // 三接口：GET source（零副作用读）/ POST save（半区保存+乐观锁）/ POST reset（半区恢复默认+confirm 门）。
  // 落点与 personaGenerate 同级（§4.4a-14）；web.js 只转发不碰文件。
  const personaGuardReject = (st, s) => {
    if (st !== 'ok') return { ok: false, reason: st === 'truncated'
      ? '人格文件被截空但存在历史指纹——请先在「常规」页用「回滚」救回内容'
      : st === 'bad'
        ? '人格文件格式异常（分区标记缺失或顺序不对）——在文件里补回两行标记，或把文件清空（转为未初始化后可在「常规」页一键生成）' // cc-R11-6：bad 态防覆盖口径一致，不指生成按钮
        : `人格文件未初始化（${st}），此操作不可用；可在「常规」页一键生成`, state: st };
    if (s.mode !== 'normal' && !s.armed) return { ok: false, frozen: true, reason: `l0 层处于${s.mode === 'frozen' ? '冻结' : '连续异常保护'}状态，请先确认解冻再保存`, mode: s.mode };
    return null;
  };
  // CR-P2-02（W6B8）：口径收紧的存量预警——旧口径合法的「单区 2001~4000」源，升级后保存/恢复默认被拒，
  // 产物重生成失败时 getPersonaCard 静默回退默认卡（personaState 仍 ok、lint 照报正常，用户无感）。
  // 这里把超限实况报给 web/lint/人格页三方，UI 亮黄提醒删减；非 ok 或解析失败返回 null（不重复报错）。
  const personaOversize = () => {
    if (personaState() !== 'ok') return null;
    try {
      const { top, bottom } = L0.parseFileSource(host.readText(PERSONA_SRC) ?? '');
      const t = L0.effectiveLen(top);
      const b = L0.effectiveLen(bottom);
      return (t > 2000 || b > 2000) ? { top: t, bottom: b } : null;
    } catch { return null; }
  };
  const personaGetSource = () => {
    const st = personaState();
    const l0 = sc.status('l0');
    if (st !== 'ok') return { ok: true, state: st, srcPath: PERSONA_SRC, top: null, bottom: null, baseHash: null, l0 };
    const text = host.readText(PERSONA_SRC) ?? '';
    const { head, top, bottom } = L0.parseFileSource(text); // §4.4a-08：三元组，头注释不丢
    // §4.4a-07：手改文件（sig 指纹对不上现文）编辑前就亮出，省「保存失败→跑常规页解冻」三段路
    const sigHash = l0SigHasHash() ? String(host.readText(L0_SIG)).split('\n')[0].trim() : '';
    const modified = sigHash !== '' && sigHash !== sha(text);
    return { ok: true, state: st, srcPath: PERSONA_SRC, head, top, bottom, baseHash: sha(text), modified, oversize: personaOversize(), l0 };
  };
  const personaSave = ({ half, content, baseHash } = {}) => {
    if (half !== 'top' && half !== 'bottom') return { ok: false, reason: '参数错误：half 必须是 top 或 bottom' }; // §4.4a-09 白名单
    if (typeof content !== 'string') return { ok: false, reason: '参数错误：content 必须是文本' };
    const st = personaState();
    const guard = personaGuardReject(st, sc.status('l0'));
    if (guard) return guard;
    const cur = host.readText(PERSONA_SRC) ?? '';
    if (sha(cur) !== baseHash) return { ok: false, stale: true, reason: '文件在别处被改过（对话编辑或手改），你编辑的内容已保留——界面已载入最新基线，再点一次「保存」以你框里的内容为准' }; // §4.4a-05 乐观锁（cc-R11-7：stale=显式二段确认而非死路）
    const { head, top, bottom } = L0.parseFileSource(cur);
    const next = half === 'top' ? { top: content, bottom } : { top, bottom: content };
    let text;
    try {
      text = head + L0.toFileSource(next.top, next.bottom); // 每半区 2000 守卫+标记字面量守卫（§4.4a-01/09；2026-12-28 真机反馈②口径）
    } catch (e) {
      const msg = String(e?.message ?? e);
      return { ok: false, reason: msg.includes('上限')
        ? msg.replace(/^l0 \w+ 失败：/, '') // 2026-12-28 反馈②：per-half 文案 store-l0 已可读，直接透传
        : msg.includes('未闭合')
          ? msg.replace(/^l0 \w+ 失败：/, '') // cc-R11 F-4.6-D03：未闭合注释人话透传（store-l0 文案已可读）
          : '内容里不能出现分区标记行（「<!-- 上半区 -->」或「<!-- 下半区 -->」）' };
    }
    if (text === cur) return { ok: true, srcPath: PERSONA_SRC, unchanged: true }; // §4.4a-17 服务端未修改短路
    const r = sc.writeGuarded('l0', text);
    if (!r.ok) return { ok: false, reason: `落盘失败：${r.reason}` };
    const c = ensurePersonaCard(); // §4.4a-01：writeGuarded 不重算产物，显式补——否则合体超限漏网会注入空卡而 UI 报成功
    if (!c.ok) return { ok: false, reason: `源已写入但产物生成失败：${c.reason ?? '未知'}` };
    try { api.diag(`persona 半区保存完成（half=${half}）`); } catch { /* diag 最后防线自吞 */ }
    return { ok: true, srcPath: PERSONA_SRC };
  };
  const personaResetSource = ({ half, confirm } = {}) => {
    if (confirm !== true) return { ok: false, reason: '恢复默认需二次确认：{confirm:true}' }; // §4.4a-03 照 /archive/purge 先例
    if (half !== 'top' && half !== 'bottom') return { ok: false, reason: '参数错误：half 必须是 top 或 bottom' };
    const st = personaState();
    const guard = personaGuardReject(st, sc.status('l0'));
    if (guard) return guard;
    const cur = host.readText(PERSONA_SRC) ?? '';
    const { head, top, bottom } = L0.parseFileSource(cur);
    const parts = personaDefaultParts(); // §4.4a-14：默认半区来自模板模块
    const next = half === 'top' ? { top: parts.top, bottom } : { top, bottom: parts.bottom };
    let text;
    try {
      text = head + L0.toFileSource(next.top, next.bottom); // cc-R11-4（P2）：另一半超限时 toFileSource 会抛——照 save 分支包住，别穿成 500
    } catch (e) {
      const msg = String(e?.message ?? e);
      return { ok: false, reason: msg.includes('上限')
        ? msg.replace(/^l0 \w+ 失败：/, '') // 2026-12-28 反馈②：per-half 文案透传（恢复默认撞上限时另一半已超限，先减字）
        : msg.includes('未闭合')
          ? msg.replace(/^l0 \w+ 失败：/, '') // cc-R11 F-4.6-D03：默认模板无未闭合注释，此支理论不达，防御对齐 save
          : '内容里不能出现分区标记行（「<!-- 上半区 -->」或「<!-- 下半区 -->」）' };
    }
    if (text === cur) return { ok: true, srcPath: PERSONA_SRC, unchanged: true };
    const r = sc.writeGuarded('l0', text);
    if (!r.ok) return { ok: false, reason: `落盘失败：${r.reason}` };
    const c = ensurePersonaCard();
    if (!c.ok) return { ok: false, reason: `源已写入但产物生成失败：${c.reason ?? '未知'}` };
    try { api.diag(`persona 半区恢复默认完成（half=${half}）`); } catch { /* diag 最后防线自吞 */ }
    return { ok: true, srcPath: PERSONA_SRC };
  };

  // 数据源（F15-D34，2026-12-22 小主拍板：台账=可重建缓存——退出备份体系：
  // 无 sig/loop/daily/quar、不进导出包；直读直 parse，缺失或损坏自动 rebuildLedger 重建）
  const rebuildLedgerNow = () => {
    const files = host.fs.existsSync(DIARY_DIR)
      ? host.fs.readdirSync(DIARY_DIR).filter((f) => f.endsWith('.md'))
      : [];
    const diaryTexts = {};
    for (const f of files) diaryTexts[f] = host.readText(join(DIARY_DIR, f)) ?? '';
    return rebuildLedger({ diaryFiles: files, diaryTexts, memories: getMemories() });
  };
  const readLedger = () => {
    let body = null;
    try {
      const text = host.readText(P.ledger);
      if (text) body = LEDGER.fromFile(text); // 坏 JSON/坏类型 → fromFile 抛错 → 走重建
    } catch { /* 坏账走重建 */ }
    if (body) return body;
    const rebuilt = rebuildLedgerNow();
    try { host.writeTextAtomic(P.ledger, LEDGER.toFile(rebuilt)); } catch { /* 写不进也先把推导结果交出去 */ }
    return rebuilt;
  };
  const saveLedger = (obj) => host.writeTextAtomic(P.ledger, LEDGER.toFile(obj));
  const getMemories = () => {
    const r = sc.readGuarded('l1');
    return Array.isArray(r.body) ? r.body : [];
  };
  const lexicon = createLexicon({ freqMap: toLines(freqText), dictWords: toLines(dictText), getMemories });

  // 说话尺回放补建（S-04，PF14 处置表 #5）：装配时读 L3 已落盘旁听，回放 ≤2000 句喂 speechRarity；
  // 无历史 → 样本 0 照常冷启动（样本 <20 gate 恒 1 放行，lexicon.js :102 口径）
  {
    const l3Text = host.readText(P.l3);
    if (l3Text) {
      try {
        const { rows } = L3.fromFile(l3Text);
        const texts = (rows ?? []).map((x) => x?.text ?? '').filter(Boolean);
        for (const t of texts.slice(-2000)) lexicon.feed(t); // 最近 2000 句（新话比旧话更能代表当前语感）
      } catch { /* l3 损坏不炸装配——说话尺留空样本，gate 放行 */ }
    }
  }

  // 四引擎
  // 批量扩词（12.2-⑤；write 只有单条 enrich，批量口在壳层组装——一轮算完，已有 related 不覆盖）
  const expanderBatch = async (mems) => {
    // F14-D-09：返回 {filled, map}（import-legacy 按 map[id] 消费）；写回前重读合并——
    // 不拿调用时快照直接覆盖整层（旧快照写回窗口=会吞掉期间其他写入）
    let filled = 0;
    const map = {};
    for (const m of mems) {
      if ((m.related ?? []).length > 0) continue;
      try {
        const rel = await expander(m);
        if (Array.isArray(rel) && rel.length > 0) { map[m.id] = rel; filled++; }
      } catch { /* 扩词失败不追 */ }
    }
    if (filled > 0) {
      const cur = getMemories();
      const merged = cur.map((m) => (map[m.id] && !(m.related ?? []).length ? { ...m, related: map[m.id] } : m));
      sc.writeGuarded('l1', L1.toFile(merged));
    }
    return { filled, map };
  };
  const write = createWrite({
    getMemories, lexicon, decay, toL1File: L1.toFile, writeGuarded: sc.writeGuarded,
    readLedger, saveLedger, now: () => nowClock().getTime(), rng,
    // F15-U-W6：persona_edit 的 L0 源读口（persona.source.md=唯一人格源，docs/12 §7.5）
    readPersonaSource: () => {
      try { return host.readText(PERSONA_SRC); } catch { return null; }
    },
    // F15-D12：tagSession 双形态归一（apply 传 ()=>title 取值函数 / 测试传字符串）——统一为函数，
    // 写入瞬间取值（多会话切换=最后活跃会话）；schema 侧再兜底防非字符串漏网。
    sessionName: typeof tagSession === 'function' ? tagSession : () => String(tagSession ?? 'default'),
    expander,
    quotaPerDay: QUOTA_DEFAULT, // 2026-12-30 配置瘦身：quota 收回代码内默认（store-config QUOTA_DEFAULT），不再落 config.json
  });
  const recall = createRecall({    getMemories, lexicon, decay,
    // F15-D15：检索记录 = traces.jsonl（一行一条）。坏行读入跳过——traces 是取证诊断日志，不许拖垮检索
    // （与 L3「坏行宁可炸」的证据层口径不同）。旧 traces.json（单行数组）不再读取。
    readTraces: () => {
      let t;
      try { t = host.readText(LOGS.traces); } catch { return []; }
      if (!t) return [];
      const rows = [];
      for (const line of t.split('\n')) {
        const s = line.trim();
        if (!s) continue;
        try { rows.push(JSON.parse(s)); } catch { /* 坏行跳过 */ }
      }
      return rows;
    },
    saveTraces: (rows) => { ensureLogs(); host.writeTextAtomic(LOGS.traces, (Array.isArray(rows) ? rows : []).map((r) => JSON.stringify(r)).join('\n')); },
    writeGuarded: sc.writeGuarded, toL1File: L1.toFile, now: () => nowClock().getTime(),
  });

  const distill = createDistill({
    waterline: WATERLINE_DEFAULT, // 2026-12-30 配置瘦身：waterline 收回代码内默认（store-config WATERLINE_DEFAULT），不再落 config.json
    writeGuarded: sc.writeGuarded, readLedger, saveLedger, now: nowClock,
    addMemory: write.addMemory,
    getMemories, lexicon: toLines(dictText) ?? [], // lint 要词典词数组（生词提案比对），不是词表对象
    checkIntegrity: (l) => sc.checkIntegrity(l ?? 'l1'),
    freezeLayer: (l, reason) => sc.freeze(l, reason),
    // F15-D34：冷宫废止后 archiveStats=软删条目计数（隔离区视图体量，lint 顺带报）
    archiveStats: () => { const all = write.getMemories() ?? []; return { count: all.filter((m) => m.status === 'deleted').length, total: all.length }; },
    saveReport: (rel, content) => host.writeTextAtomic(join(DATA_DIR, rel), content),
    // §4.5 真机反馈②（2026-12-27 小主）：人格源文件缺失/为空巡检要报出来——personaState 接进 lint（缺省跳过不谎报）
    personaState,
    personaOversize, // CR-P2-02（W6B8）：单区超限存量预警接进 lint（缺省跳过）
    // F14-D-07：lint 的 diaryIo 接线（#16 入网锁——日记清点核对；缺省=装配未接，lint 跳过不谎报）
    diaryIo: {
      list: () => (host.fs.existsSync(DIARY_DIR) ? host.fs.readdirSync(DIARY_DIR) : []).filter((f) => f.endsWith('.md')),
      read: (name) => host.readText(join(DIARY_DIR, name)) ?? '',
    },
    // #16 双写：日记正本独立目录 <DATA_DIR>/l2_diary/diary/（F15-D19 归队：小主阅读区），
    // writeAtomic 自含 mkdirp（定案三道锁之一）
    diaryDir: DIARY_DIR,
    io: {
      writeAtomic: (full, content) => {
        host.fs.mkdirSync(dirname(full), { recursive: true });
        host.writeTextAtomic(full, content);
      },
      listDiary: () => host.fs.readdirSync(DIARY_DIR).filter((f) => f.endsWith('.md')),
      readDiary: (name) => host.readText(join(DIARY_DIR, name)) ?? '',
    },
  });

  // 迁移桥 + 导出导入
  const importer = createImportLegacy({
    addMemory: write.addMemory, getMemories, toL1File: L1.toFile, writeGuarded: sc.writeGuarded,
    flushEnrich: write.flushEnrich, expanderBatch,
    readLedger, saveLedger, now: () => nowClock().getTime(),
    io: { exists: host.exists, readdir: host.readdir, readFile: (p) => host.readText(p) ?? '' },
  });
  // F15-D34：snapshot/ 全局滚动修剪（原 archive.js 职责移植——冷宫废止后留底池只剩 snapshot/ 一个；
  // 目录名一律以 ISO 毫秒戳开头：purge-<层>/import-replace 等，统一滚动留 20 份）
  const pruneSnapshots = () => {
    const sroot = join(DATA_DIR, 'snapshot');
    if (!host.fs.existsSync(sroot)) return;
    const dirs = host.fs.readdirSync(sroot).filter((d) => /^\d{4}-\d{2}-\d{2}T/.test(d)).sort();
    for (const d of dirs.slice(0, Math.max(0, dirs.length - 20))) {
      host.fs.rmSync(join(sroot, d), { recursive: true, force: true });
    }
  };

  // F15-D35（2026-12-24 小主批复·讨论A）：purge 留底口径由「整层快照」改为「只留被删条目」——
  // 整层快照让使用者找回被删条目时还得自己翻整个层文件，且库大时浪费空间；
  // 底片=<戳>-purge-l1/被删条目.json（JSON 数组，与 l1.json 同规格=合法 l1 片段）+manifest.json（条数/时间戳）。
  // 底片格式双签固化（2026-12-24 小主重申，不许再回退行式 jsonl）：恢复=纯拷贝粘贴（把数组元素并回
  // l1.json 的 memories 即可），不提供任何恢复脚本——手动恢复优先是 D29 定死的设计原则。
  const snapshotDoomed = (doomed, layer) => {
    const stamp = nowClock().toISOString().replace(/[:.]/g, '-').slice(0, 23); // 与 export.js 同款毫秒戳格式
    const dir = join(P.snapshot, stamp + '-purge-' + layer); // 显式路径——mkdirSync recursive 返回首个创建的祖先，不可当子目录用
    host.fs.mkdirSync(dir, { recursive: true });
    host.fs.writeFileSync(join(dir, '被删条目.json'), JSON.stringify(doomed, null, 2), 'utf8');
    host.fs.writeFileSync(join(dir, 'manifest.json'), JSON.stringify({
      kind: 'purge-doomed', layer, purged: doomed.length, at: nowClock().toISOString(),
    }, null, 2), 'utf8');
    try { pruneSnapshots(); } catch { /* 修剪失败不影响本次留底 */ }
    return { dir };
  };

  const exporter = createExport({ fs: host.fs, now: nowClock, root: DATA_DIR, layers, hash: sha, addMemory: write.addMemory, pathOverrides, pruneSnapshots, rebuildLedger: rebuildLedgerNow });

  // L3 旁听（P3/L-01，PF14.5c 批复：observe / 2000 条或 1MB 先到先滚 / l3/history/l3.00N.jsonl）
  // 两段接力：本批=插件侧入口+滚动+宿主接线（F15-D18：mountFor 的 inbox/inserted 喂 user、
  // turn-stopping 喂 assistant——旁听流自此真正进数据）。
  const L3_CAP_ROWS = 2000;
  const L3_CAP_BYTES = 1024 * 1024;
  const l3StreamDir = () => `${DATA_DIR}/l3_session/history`; // F15-D19：stream→history（封存历史卷）
  const l3SeqOf = (f) => { const m = f.match(/^l3\.(\d+)\.jsonl$/); return m ? Number(m[1]) : 0; };
  const observe = ({ role, text, session }) => {
    try {
      if (typeof text !== 'string' || text.length === 0 || (role !== 'user' && role !== 'assistant')) {
        return { ok: false, reason: 'observe 需要 role(user|assistant) 与非空 text' };
      }
      const cur = sc.readGuarded('l3');
      const rows = Array.isArray(cur.body?.rows) ? [...cur.body.rows] : [];
      rows.push({ at: nowClock().toISOString(), session: session ?? tagSession, role, text });
      const cap = rows.length >= L3_CAP_ROWS
        || Buffer.byteLength(L3.toFile(rows, { createdAt: cur.body?.meta?.createdAt ?? nowClock().toISOString() })) >= L3_CAP_BYTES;
      if (!cap) return { ok: sc.writeGuarded('l3', L3.toFile(rows, { createdAt: cur.body?.meta?.createdAt ?? nowClock().toISOString() })).ok, rolled: null };
      // 写满 → 当前整本封存进 stream/（只读历史，不再受保险管），新本从零起步
      host.mkdirp(l3StreamDir());
      const seq = host.readdir(l3StreamDir()).map(l3SeqOf).reduce((a, b) => Math.max(a, b), 0) + 1;
      const rolled = `${l3StreamDir()}/l3.${String(seq).padStart(3, '0')}.jsonl`;
      const bytes = host.readText(sc.mainPath('l3')); // 字节原样搬写满前的整本（口径=store-common pMain）
      if (bytes !== null) host.writeTextAtomic(rolled, bytes);
      const w = sc.writeGuarded('l3', L3.toFile([rows[rows.length - 1]], { createdAt: nowClock().toISOString() })); // 新本第一行=本轮这句（内容零丢失）
      return { ok: w.ok, rolled };
    } catch (e) {
      return { ok: false, reason: e?.message ?? String(e) }; // 旁听是保险层，失败绝不反伤主流程
    }
  };
  const countRows = (text) => (text ? text.split('\n').filter((l) => l.trim().length > 0).length - 1 : 0); // 减 _meta 行
  const l3Stats = () => {
    const files = host.readdir(l3StreamDir()).filter((f) => /^l3\.\d+\.jsonl$/.test(f)).sort();
    const archived = files.reduce((n, f) => n + countRows(host.readText(`${l3StreamDir()}/${f}`)), 0);
    const current = countRows(host.readText(sc.mainPath('l3')));
    return { current, archivedFiles: files.length, archived, total: current + archived };
  };

  // 工具面：remember 工具唯一源=write.makeRememberTool()（F14-D-08：壳层不再自制一句话版顶替——
  // emotion 三档/factKey 取代语义都在 write 版描述里，分叉=死代码+口径漂移）
  const diaryTool = distill.makeDiaryTool();
  const pearlTool = distill.makePearlTool(); // F15-D09：珍珠工具面入口（对话显式要求时调用；日记 render 已带引导）
  const deleteTool = write.makeDeleteTool(); // F15-D08：对话删除通道（设置页检索三步之外的入口）

  /**
   * sessionState() —— /state 状态组装（F11 收案定案：missCheck 触发点）。
   * web.js（F12）把它挂到 /state 路由；漏写 → reminders 带补写提醒纸条递给大脑
   * （壳只递纸条不替大脑做决定，与晚安线同款哲学）。每次新会话建立调一次=「每日首轮」挂点。
   */
  const sessionState = () => {
    const reminders = [];
    const miss = distill.onNewDayCheck();
    if (miss?.漏写) reminders.push(`昨天（${miss.day}）的日记还没写，要补吗？（只提醒这一次）`);
    return { reminders };
  };

  // §2.2 维测批：轮块聚合状态（待配对轮 + 会话内序号；pluginApi 供 api 对象方法延迟自引用）
  let pendingBlocks = new Map(); // W6B2-02（P2）：待配对轮按会话分槽（key=sid），多会话并发不互相覆盖
  const obsKey = (s) => String(s ?? (typeof tagSession === 'function' ? tagSession() : tagSession ?? 'default')); // 归一 key（tagSession 可能是取值函数，不能直接当 Map key）
  let blockNo = 0;
  let pluginApi;

  const sessionCapsLive = async () => {
    const out = { available: false, workspaces: [], ungrouped: [] };
      try {
        const svc = optionalService;
        const query = svc('sessionQuery');
        if (!query || typeof query.listSessions !== 'function') {
          diag('session-caps live：宿主缺 sessionQuery 服务，清单不可用');
          return out;
        }
        const rows = [];
        const records = await query.listSessions();
        // 归档会话滤除（2026-12-30 小主：只显示活动会话）——registry.archivedSessionIds 优先，
        // rows 先按 id 过滤，分组与未分组都不会再漏。
        let archived = new Set();
        const reg0 = svc('workspaceRegistry');
        if (reg0 && Array.isArray(reg0.archivedSessionIds)) archived = new Set(reg0.archivedSessionIds);
        // 会话名（2026-12-30 小主：显示会话名不能显示 ID）——优先插件既有 sessionTitle 快照服务
        // （ctx.get('sessionTitle').get(sid) → {title, source}，F15-D16 实证形状），失败回落 query.readTitleSnapshots，
        // 再回落 cwd 尾目录/id 前 8 位。
        const titleSvc = svc('sessionTitle');
        const sessionsSvc = svc('sessions');
        const titleOf = (id) => {
          try {
            // F15-D16 实证形状：sessionTitle.get(sessionObject)——先经 sessions 服务取 Session 再传
            // （C3-04：裸字符串 id 与服务签名不符，首环恒空转死代码）
            if (titleSvc && typeof titleSvc.get === 'function') {
              const sess = sessionsSvc && typeof sessionsSvc.get === 'function' ? sessionsSvc.get(id) : id;
              const t = titleSvc.get(sess)?.title;
              if (typeof t === 'string' && t.trim() !== '') return t.trim();
            }
          } catch { /* 快照服务失败走回落 */ }
          return '';
        };
        for (const record of Array.isArray(records) ? records : []) {
          const h = record?.header;
          if (!h || typeof h.id !== 'string' || h.id === '') continue;
          if (typeof h.parentSession === 'string' && h.parentSession !== '') continue; // 子会话不进矩阵
          if (h.origin === 'subagent') continue;
          if (archived.has(h.id)) continue; // 归档会话不进矩阵
          rows.push({ id: h.id, cwd: typeof h.cwd === 'string' ? h.cwd : '', createdAt: h.createdAt, title: titleOf(h.id) });
        }
        // 标题回落：sessionTitle 没给的就走 query.readTitleSnapshots 批量读（三种写法归一，dsh-xiaojing 同款）
        try {
          const missing = rows.filter((r) => !r.title);
          if (typeof query.readTitleSnapshots === 'function' && missing.length > 0) {
            const snaps = await query.readTitleSnapshots(missing.map((r) => r.id));
            const titles = new Map();
            for (const one of Array.isArray(snaps) ? snaps : []) {
              const v = one?.value;
              if (typeof v?.session?.id !== 'string') continue;
              const t = typeof v.title === 'string' ? v.title.trim() : '';
              if (t === '') continue;
              const bare = v.session.id.replace(/^session-/u, '');
              titles.set(v.session.id, t);
              titles.set(bare, t);
              titles.set(`session-${bare}`, t);
            }
            for (const r of missing) r.title = titles.get(r.id) ?? titles.get(r.id.replace(/^session-/u, '')) ?? ''; // C3-16：只回填缺标题行——全行循环会把 sessionTitle 已命中的名字抹掉
          }
        } catch { /* 标题失败：回落首条用户消息 */ }
        // 首条用户消息回落（2026-12-30 title 链批，宿主 fallbackSessionTitle 同款口径）：
        // 宿主 SessionHeader 无 title 字段（真身实证），标题=title 事件折叠，未生成过标题的会话
        // 在宿主 GUI 也是 ID 片段——这里按宿主 fallback 思想用 readSurface 折叠表面找第一条
        // source.kind==='user' 的 user/message 文本当显示名（只对缺名会话做，控制回放成本）。
        const noTitle = rows.filter((r) => !r.title);
        for (const r of noTitle.slice(0, 50)) { // 上限护栏：旧库海量会话不全量回放
          try {
            if (typeof query.readSurface !== 'function') break;
            const surf = await query.readSurface(r.id);
            const evs = Array.isArray(surf?.events) ? surf.events : [];
            const first = evs.find((e) => e?.type === 'user/message' && e?.data?.source?.kind === 'user');
            const text = Array.isArray(first?.data?.content)
              ? first.data.content.filter((b) => b?.type === 'text').map((b) => String(b.text ?? '')).join(' ')
              : '';
            const t = text.replace(/\s+/gu, ' ').trim();
            if (t !== '') { r.title = [...t].slice(0, 24).join(''); continue; }
          } catch { /* 单会话回放失败继续兜底 ID */ }
        }
        // 2026-12-30 真机反馈①：兜底 title 只给 UI 显示，不再落 sid 片段进 config（title=sid 片段污染登记行）
        for (const r of rows) if (!r.title) r.title = '';
        // 工作区分组：registry 优先（title/path/sessionIds）；缺 registry 或 list 抛错 → 按 cwd 兜底（§5.4 目录法同源；C3-22：不落 ungrouped——前端不渲染会让矩阵空白）
        const reg = svc('workspaceRegistry');
        const toRow = (r) => ({ id: r.id, title: r.title });
        const groupByCwd = () => {
          const byCwd = new Map();
          for (const r of rows) {
            const key = r.cwd && /[\\/]/.test(r.cwd) ? r.cwd : '';
            if (!key) { out.ungrouped.push(toRow(r)); continue; }
            if (!byCwd.has(key)) byCwd.set(key, []);
            byCwd.get(key).push(toRow(r));
          }
          for (const [p, sessions] of byCwd) out.workspaces.push({ id: p, title: p.split(/[\\/]/).filter(Boolean).pop() || p, path: p, sessions });
        };
        if (reg && typeof reg.list === 'function') {
          try {
            const entities = await reg.list();
            const seen = new Set();
            for (const e of Array.isArray(entities) ? entities : []) {
              if (!e || typeof e.id !== 'string' || !Array.isArray(e.sessionIds)) continue;
              const members = e.sessionIds
                .filter((id) => typeof id === 'string')
                .map((id) => rows.find((r) => r.id === id))
                .filter(Boolean)
                .filter((r) => !archived.has(r.id));
              if (members.length === 0) continue;
              const path = typeof e.path === 'string' ? e.path : '';
              out.workspaces.push({
                id: e.id,
                title: typeof e.title === 'string' && e.title !== '' ? e.title : path.split(/[\\/]/).filter(Boolean).pop() || e.id,
                path,
                sessions: members.map(toRow),
              });
              for (const m of members) seen.add(m.id);
            }
            out.ungrouped = rows.filter((r) => !seen.has(r.id)).map(toRow);
          } catch {
            groupByCwd(); // C3-22：registry 抛错与缺 registry 同路径——cwd 分组，不掉 ungrouped 空矩阵
          }
        } else {
          groupByCwd();
        }
        out.available = true;
        return out;
      } catch {
        return out; // 软取整体失败：available:false，前端回落手动登记
      }
  };

  const api = {
    config, // F14-D-10：web /overview 水位阈值取用
    configBootError, // 2026-12-30 真机事故：装配期坏配置回默认后显式上报（web /overview → 前端黄条）
    configPath: `${DATA_DIR}/config.json`, // 黄条提示用户去哪修文件
    // §5.6 能力闸同步取数口：config.sessionCaps 由 createPlugin 初始化（fromFile 归一），
    // sessionCapsSave/Register 双写口同步刷新——isCapEnabled memo 按 sc 引用比对，零重复归一。
    sessionCapsSync: () => config.sessionCaps, // R11-6-D12：config 由 fromFile 产出 sessionCaps 恒存在；旧 `?? normalize(undefined)` 是死代码且每次新对象会让 memo 永不命中（缺失即 undefined → isCapEnabled 内 normalize(undefined)=默认块，fail-closed 语义不变）
    host, paths: P, lexicon, sc, write, recall, distill, importer, exporter,
    readLedger, saveLedger, getMemories, observe, l3Stats,
    getPersonaCard: () => {
      // F15-D35：注入统一走 ensurePersonaCard（单源判定：产物缺失/指纹不匹配/source 变更都会就地重生成）；
      // 全失败（坏源/超限）→ 回退现拼也失败 → 空卡不炸注入。旧库根 persona.md 残留不再读。
      try {
        const r = ensurePersonaCard();
        if (r.ok) return r.card ?? '';
      } catch { /* 落兜底 */ }
      try {
        const src = host.readText(PERSONA_SRC);
        if (src && src.trim()) {
          const { top, bottom } = L0.fromFileSource(src);
          return L0.buildCard(top, bottom);
        }
      } catch { return ''; } // bad 态：空卡——编辑坏的源不许拿默认卡冒充人格身份
      // pc12 契约翻转（docs/12 §2a，2026-12-27 cc 审查）：missing/empty → 默认卡+零落盘
      //（注入不被打断，磁盘保持未初始化状态等一键生成/手建）
      return PERSONA_DEFAULT_CARD;
    }, // R6 装机口：L0 整卡文本
    personaState, // D01 磁盘派生四态分类器（§2a）
    personaOversize, // CR-P2-02（W6B8）：单区超限预警（web 总览用）
    personaGenerate, // D03+D06+D07 一键生成（§2a）
    personaGetSource, // §4.4 强语义人格页：零副作用读（§4.4a-03）
    personaSave, // §4.4 半区保存+乐观锁（§4.4a-05）
    personaResetSource, // §4.4 半区恢复默认+confirm 门（§4.4a-03）
    personaDefaultVersion: PERSONA_DEFAULT_VERSION, // D16 预览口数据面
    personaDefaultCard: PERSONA_DEFAULT_CARD,
    personaDefaultSource: PERSONA_DEFAULT_SOURCE, // CR P2-7：预览盘上全文
    nowClock, // F14-R2-D01：整机暴露时钟（web 缺省与插件同源，daysSinceLint 不随真时钟漂移）
    addMemory: write.addMemory,
    deleteMemory: write.deleteMemory, // P4/L-02
    updateMemory: write.updateMemory, // §六 记忆编辑增强（2027-01-01）
    decayCurrent: decay.current, // §六 列表新鲜度=与召回同一函数（web /memory/list 用）
    restore: write.restore,
    // F15-D34 软删模型：隔离区=deleted 状态过滤视图（不再读 archive/ 月卷目录）
    archiveList: () => (write.getMemories() ?? [])
      .filter((m) => m.status === 'deleted')
      .map((m) => ({ id: m.id, deletedAt: m.deletedAt, reason: m.reason, text: m.text, tag: m.tag })),
    // 彻底清除=物理删除 deleted 条目；执行前留底被删条目子集（F15-D35 批复·讨论A，12-24 小主定）
    archivePurge: ({ confirm } = {}) => {
      if (confirm !== true) return { ok: false, reason: '彻底清除需二次确认：{confirm:true}' };
      const mems = write.getMemories() ?? [];
      const doomed = mems.filter((m) => m.status === 'deleted');
      if (doomed.length === 0) return { ok: true, purged: 0, note: '隔离区为空（无 deleted 条目）' };
      let shot = null;
      try { shot = snapshotDoomed(doomed, 'l1'); } catch (e) {
        // F15-R3-D34-02（小主拍板 A）：留底失败=中止销毁（BK-D02 防线，9-23 血泪承诺不变）
        return { ok: false, reason: `销毁留底写入失败，已中止清除（隔离区原样保留）：${e?.message ?? e}` };
      }
      const kept = mems.filter((m) => m.status !== 'deleted');
      try { write.storeAll(kept); } catch (e) {
        // F15-R3-D34-03：BK-D09 防线——物理删除失败不炸穿路由，条目原样保留
        return { ok: false, reason: `物理删除失败（条目原样保留，底片在 ${shot?.dir ?? '无'}）：${e?.message ?? e}` };
      }
      return { ok: true, purged: doomed.length, snapshot: shot ? shot.dir : null };
    },
    // R8 防穿越（F14 白盒补红抓出）：与 web /reports/ 同口径——只收文件名，且仅限 reports/ 目录
    reportIo: { read: (rel) => {
      const name = String(rel ?? '').split(/[\\/]/).pop();
      if (!/^[\w.\-]+$/.test(name)) return null; // 空/带路径段/绝对路径一律拒读
      return host.readText(join(DATA_DIR, 'reports', name));
    } },
    tools: [write.makeRememberTool(), diaryTool, pearlTool, deleteTool, write.makePersonaEditTool()], // F15-U-W6：l0 编辑通道（docs/12 §7.5，双签公约管时机，工具只管落盘保险）
    onNewDayCheck: distill.onNewDayCheck,
    sessionState,
    runLint: distill.runLint,
    // F15-D16/D17：诊断日志（宿主接线层共用；host.io 在本作用域，node:fs 收口不破）
    diag: (msg) => {
      try {
        ensureLogs();
        const prev = host.readText(LOGS.diag) ?? '';
        const full = `${prev}${nowClock().toISOString()} ${msg}\n`.split('\n').slice(-400).join('\n');
        host.writeTextAtomic(LOGS.diag, full);
      } catch { /* diag 是最后防线，它自己不许再抛 */ }
    },
    dispose: () => {
      // 架-4 逆序拆卸占位（PF14 处置表 #6）：V1 全同步、无长生命周期资源（定时器/句柄），
      // 拆卸时无需清理；V2 引入异步写队列（#7）与宿主节拍（C-05）后在此挂真清理。
    },

    // 2026-12-30 真机事故：装配期坏 config.json 回默认后补记 diag（此刻 diag 已就绪，本作用域内自吞）
    bootDiag: () => { if (configBootError) api.diag(`config.json 解析失败，已回默认配置：${configBootError}`); },

    // ==================== §2.2 维测批（2026-12-27 小主定稿）====================
    // recallDebug：召回观测记录开关（config.json recallDebug 字段持久化，运行时内存态同步更新）
    recallDebug: config.recallDebug ?? false,
    setRecallDebug(on) {
      const b = Boolean(on);
      pluginApi.recallDebug = b; // 运行时态即时生效
      try {
        // 持久化：读现 config.json 全文改单字段写回（坏 JSON 时按当前 config 对象重建——
        // 装配期坏 JSON 已抛错拦住，这里只是防手滑半路改坏）
        const cur = host.readText(`${DATA_DIR}/config.json`);
        const obj = cur ? { ...JSON.parse(cur), recallDebug: b } : { ...config, recallDebug: b };
        host.writeTextAtomic(`${DATA_DIR}/config.json`, `${JSON.stringify(obj, null, 2)}\n`); // 尾换行统一（与装配回填 canonical 同格式）；坏 JSON 时按当前 config 对象重建（装配期 fail-safe 已兜，这里防半路改坏）
      } catch (e) {
        return { ok: false, reason: `config.json 写回失败：${e?.message ?? e}` };
      }
      return { ok: true, recallDebug: b };
    },

    // ==================== 记录11 §5.3 会话管理批（2026-12-29 小主定稿）====================
    // 配置块 sessionCaps：{global 总闸, workspaces:{<名>:{caps, sessions:{<sid>:{title,caps...}}}}}
    // 实况会话清单（2026-12-30 小主：登记不该手填，直接取当前所有工作区的所有会话——
    // dsh-xiaojing session.ts 同款软取：ctx.get(name,false) 缺服务回 undefined 不抛；
    // sessionQuery.listSessions 出会话头（{header:{id,cwd,createdAt,parentSession,origin}}），
    // workspaceRegistry.list 出工作区分组。任何一步缺失/失败 → available:false，前端回落占位灰。
    // ⚠ 服务全为异步（dsh-xiaojing 里 await query.listSessions(signal) 实证）——必须 await，
    //   同步调拿到 Promise，Array.isArray=false → 清单恒空（真机 12-30 空矩阵实证）。
    // 常规页插件说明卡（2026-12-31 小主跨年夜需求①）：版本号来自 package.json（包根，lib/ 上一级），
    // 读一次缓存——发布改版本号无需动代码；IO 走 host.readText（host 6 收口：src 不得直 import node:fs）
    pluginInfo: (() => {
      let cached; // 惰性缓存：首次调用读盘，之后直接回
      return () => {
        try {
          cached ??= JSON.parse(host.readText(fileURLToPath(new URL('../package.json', import.meta.url))) ?? 'null');
          return { ok: true, version: cached?.version ? `v${cached.version}` : '' };
        } catch {
          return { ok: true, version: '' }; // 读不到不挡页面，版本行留空
        }
      };
    })(),
    sessionCapsGet: async () => {
      let caps;
      try {
        const cur = host.readText(`${DATA_DIR}/config.json`);
        caps = configFromFile(cur ?? '').sessionCaps; // fromFile 归一（垃圾键丢弃/缺省补齐）
        config.sessionCaps = caps; // R11-6-D13：磁盘读到的真值同步内存态（另一窗口/手改 config 后本窗口闸立即跟上，与 Save/Register 同口径）
        // R11-7-D11：pluginApi.sessionCaps 死写已删（零读方；权威=config.sessionCaps）
      } catch {
        // R11-7-D06：坏文件时回内存态（装配期已归一）——UI 与运行时闸必须同源；内存态也缺才用默认。
        // degraded 标记让前端显式警告（旧写法回干净默认会让 UI 显示「全局生效+空矩阵」而运行时闸还是旧值，分裂）。
        caps = config.sessionCaps ?? normalizeSessionCaps(undefined);
      }
      const live = await sessionCapsLive();
      // 2026-12-30 真机反馈①引入；2026-12-31 二次定谳收缩为「只回填空行」——GET 回刷原样覆盖会与客户端
      // capsSave 的 displayTitle 链打架（sessionTitle 服务语义=首句截断，切页即把真名写坏回 query）。
      // title 仅展示元数据，非空行永不被动；live 行 title 空（冷会话无名）时同样不碰。
      try {
        if (live?.available) {
          const liveTitle = new Map();
          for (const s of [...live.workspaces.flatMap((w) => w.sessions ?? []), ...(live.ungrouped ?? [])]) {
            if (typeof s?.id === 'string' && typeof s?.title === 'string' && s.title !== '') {
              liveTitle.set(normSid(s.id), s.title);
            }
          }
          let dirty = false;
          for (const w of Object.values(caps.workspaces ?? {})) {
            for (const [k, row] of Object.entries(w.sessions ?? {})) {
              const t = liveTitle.get(k);
              if (t && !row.title) { row.title = t; dirty = true; } // 只回填空行——非空真名不被 sessionTitle 语义（首句截断）覆盖
            }
          }
          if (dirty) {
            const cur = host.readText(`${DATA_DIR}/config.json`);
            const obj = cur ? JSON.parse(cur) : {};
            obj.sessionCaps = caps;
            host.writeTextAtomic(`${DATA_DIR}/config.json`, `${JSON.stringify(obj, null, 2)}\n`); // 尾换行统一（与装配回填 canonical 同格式）
            config.sessionCaps = caps;
          }
        }
      } catch { /* 回刷失败不影响读取主流程 */ }
      return { ok: true, sessionCaps: caps, live, degraded: caps !== config.sessionCaps };
    },
    sessionCapsSave(next) { // 前端矩阵全量保存：归一校验写回+刷新内存态
      try {
        if (next == null || typeof next !== 'object') return { ok: false, reason: '缺少 sessionCaps' }; // C3-21：空 payload 不得当默认值清空矩阵
        const caps = normalizeSessionCaps(next);
        const cur = host.readText(`${DATA_DIR}/config.json`);
        const obj = cur ? JSON.parse(cur) : {};
        obj.sessionCaps = caps;
        host.writeTextAtomic(`${DATA_DIR}/config.json`, `${JSON.stringify(obj, null, 2)}\n`); // 尾换行统一（配置准入三规之三：与装配回填 canonical 同格式）
        config.sessionCaps = caps;
        // R11-7-D11：pluginApi.sessionCaps 死写已删（零读方；权威=config.sessionCaps）
        return { ok: true, sessionCaps: caps };
      } catch (e) {
        return { ok: false, reason: `会话配置保存失败：${e?.message ?? e}` };
      }
    },
    sessionCapsRegister(wsName, sid, title) { // 挂载登记（upsert 幂等；失败不炸挂载）。C3-26：src 内已无调用方（挂载登记废止），保留 API 兼容外部/未来挂账用途——勿删
      try {
        const cur = host.readText(`${DATA_DIR}/config.json`);
        const raw = cur ? JSON.parse(cur) : {};
        const before = normalizeSessionCaps(raw.sessionCaps);
        const next = upsertSession(before, wsName, sid, title); // R11-5-8：sid 空=upsert 抛错走 catch 记 diag
        if (JSON.stringify(next) !== JSON.stringify(before)) { // 无变化不写盘（幂等省 IO）
          raw.sessionCaps = next;
          host.writeTextAtomic(`${DATA_DIR}/config.json`, `${JSON.stringify(raw, null, 2)}\n`); // 尾换行统一（与装配回填 canonical 同格式）
          config.sessionCaps = next;
        // R11-7-D11：pluginApi.sessionCaps 死写已删（零读方；权威=config.sessionCaps）
        }
        return { ok: true };
      } catch (e) {
        try { api.diag(`sessionCapsRegister 跳过：${e?.message ?? e}（ws=${wsName} sid=${String(sid).slice(0, 12)}）`); } catch { /* diag 自身不许抛 */ } // cc-P1-1：作用域内无裸 diag，用 api.diag
        return { ok: false, reason: String(e?.message ?? e) };
      }
    },
    // debugObserve：注入观测（宿主 text() 求值后调用）——记录本轮 {query, 注入全文, 命中条原文}，
    // 挂在「待配对轮」等回复正文（turn-stopping 的 debugFlushReply）合写成轮块落 logs/召回记录-<日期>.log。
    // 命中条原文从 traces 尾部取同轮 trace（query 匹配最后一条——缓存轮无新 trace 也能对上）。
    // W6B2-01（P1）：at 与 trace 同源（tr.at 即 trace 落库时刻）——debugMetrics B1 按 at 全等配对，
    // 各取各的 nowClock() 毫秒必不同、真机 B1 恒零样本；无 trace 兜底才取当下时钟。
    // W6B2-02（P2）：pending 按会话分槽（Map<sid,block>）——多会话并发互不覆盖，杜绝轮块错配。
    debugObserve({ query, injected, session }) {
      if (!pluginApi.recallDebug) return;
      try {
        const tr = (recall.readTracesRaw ? recall.readTracesRaw() : []).reverse().find((t) => t && t.query === query) ?? null;
        const mems = getMemories();
        const byId = new Map(mems.map((m) => [m.id, m]));
        pendingBlocks.set(obsKey(session), {
          no: ++blockNo, // blockNo：插件级单调序号（跨会话共享、仅人读用，非会话内序号——W6B2-04）
          at: tr?.at ?? nowClock().toISOString(),
          query,
          injected,
          hits: (tr?.picked ?? []).map((id) => ({ id, text: byId.get(id)?.text ?? '(条目已不在库)' })),
        });
      } catch { /* 观测失败不反伤注入 */ }
    },
    // debugFlushReply：回复正文到站（宿主 turn-stopping 调用）——与该会话的待配对轮合写轮块；
    // 该会话无待配对轮（未开观测/gate 拦截轮无注入观测）则不写。reply 为空（工具轮）保留待配对轮等下一轮。
    debugFlushReply({ reply, session }) {
      const pendingBlock = pendingBlocks.get(obsKey(session));
      if (!pendingBlock) return;
      if (!reply) return; // 工具轮无正文：pending 留着，等真正带正文的轮结算
      try {
        ensureLogs();
        const d = nowClock();
        const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; // 本地日期（W6B2-03：UTC 日期会把北京时间 8 点前的轮记进昨日文件）
        const file = `${LOGS_DIR}/召回记录-${day}.log`;
        const prev = host.readText(file) ?? '';
        host.writeTextAtomic(file, prev + formatBlock({ ...pendingBlock, reply }));
      } catch { /* 观测失败不反伤主流程 */ }
      pendingBlocks.delete(obsKey(session));
    },
    // debugMetrics：在线指标度量（维测页签「在线指标度量」按钮）——对当前已攒轮次批量计算 B1~B6，
    // 出 logs/召回指标-<时间>.md 快照报表；多次点击出多份，历史可回看。
    debugMetrics() {
      ensureLogs();
      const files = host.fs.existsSync(LOGS_DIR)
        ? host.fs.readdirSync(LOGS_DIR).filter((f) => f.startsWith('召回记录-') && f.endsWith('.log')).sort()
        : [];
      const text = files.map((f) => host.readText(`${LOGS_DIR}/${f}`) ?? '').join('\n');
      const blocks = parseRecallLog(text);
      const memById = (id) => getMemories().find((m) => m.id === id) ?? null;
      const m = computeMetrics({
        traces: recall.readTracesRaw ? recall.readTracesRaw() : [],
        blocks,
        memById,
        render: recall.render,
        budget: 800,
      });
      m.generatedAt = nowClock().toISOString();
      const report = renderReport(m);
      const file = `召回指标-${nowClock().toISOString().replace(/[:.]/g, '-')}.md`;
      host.writeTextAtomic(`${LOGS_DIR}/${file}`, report);
      // R11-15c（2027-01-01 小主）：指标度量也保存状态——最近一次结果进台账，设置页持久显示（与巡检同款）
      const led = readLedger();
      led.metrics = { lastReport: file, at: nowClock().toISOString(), rounds: blocks.length };
      saveLedger(led);
      return { ok: true, report: file, rounds: blocks.length, absPath: `${LOGS_DIR}/${file}` };
    },
    recallLogFiles: () => (host.fs.existsSync(LOGS_DIR)
      ? host.fs.readdirSync(LOGS_DIR).filter((f) => f.startsWith('召回记录-') && f.endsWith('.log')).sort()
      : []),
  };
  api.web = createWeb(api, { now: nowClock }); // F12：整机对象喂给设置页数据面（web 只读状态+转发动作）
  pluginApi = api; // §2.2 维测批：api 对象方法（setRecallDebug 等）经 pluginApi 自引用
  api.bootDiag(); // 装配期坏 config.json 的 diag 补记（diag 就绪后一次性）
  return api;
}

// ==================== 宿主接线（灰度 2.1 G1/G4，2026-12-14）====================
// 形态照 fish-memory apply（活样本）+ docs/12 §1.1~1.2（apply 四步）：
//   inject 不含 webServer（可选服务，无界面 profile 记忆照常工作，设置页按需挂——硬依赖会让插件 pending）。
// ⚠ 装机教训全数照搬：disposer 是函数直接调（A2）；persona 走 section 保缓存、记忆走 context（A3）；
//   query=本轮真话优先（A5）；剥自身注入块（A6）；interpolate:false 防模板变量炸会话（A4）。
export const inject = ['systemPrompt', 'agents', 'tools', 'sessions', 'sessionTitle', 'llm'];

const 常驻提醒文本 =
  '【记忆】这一轮如果有值得长期记住的事（小主重要的话、约定、喜好、状态），直接调用 remember 工具记下来——**不用等小主提醒**。日常琐事（吃了什么、今天天气）不用记。**人称**：你自己是「我」，用户是「小主」，别人和别的 AI 直接写名字；也不要写「今天/昨天」，时间交给系统。';

export function apply(ctx, config = {}) {
  // F15-D13：真机载荷正文提取——inbox/assistant 条目正文在 content 数组
  // （[{type:'text', text:'…'}]，无 text 字段；取证见记录10 附-2 复核）。
  // 字符串形态兼容旧约定；其余形态一律归空串（绝不 String() 出 [object Object] 喂检索）。
  const normalizeInboxText = (entry) => {
    if (!entry) return '';
    if (typeof entry.text === 'string') return entry.text.trim();
    if (Array.isArray(entry.content)) {
      const out = entry.content
        .filter((p) => p && p.type === 'text' && typeof p.text === 'string')
        .map((p) => p.text)
        .join('\n')
        .trim();
      return out;
    }
    return '';
  };
  // F15-D20：本轮真话提取（fish-memory lastUserTextOf 同款）——从会话快照倒序找最近一条
  // user 真话（跳过 runtime 注入条目与空正文）；per-agent context text() 的主 query 供给口。
  const lastUserTextOf = (session) => {
    try {
      if (!session || typeof session.snapshotEvents !== 'function') return '';
      const ev = session.snapshotEvents() || [];
      for (let i = ev.length - 1; i >= 0; i--) {
        const e = ev[i];
        const type = String((e && (e.type || e.kind)) || '');
        if (type !== 'user' && type !== 'user/message') continue;
        const d = (e.payload !== undefined ? e.payload : e.data) || {};
        const src = d.source || e.source || {};
        // F15-D21 终判据（真机落盘 v4 实证 2026-12-20）：用户真话的 source 必带 rpcId+clientTimeZone；
        // 宿主程序化注入（agent-instructions/runtime-context/approval 通知）伪装 user 来源但无 rpcId。
        // 正向判据优先于一切黑名单猜测——「跳 reminder 前缀」防不完伪装形状。
        if (!src.rpcId) continue;
        const txt = normalizeInboxText(d.message ? d.message : d);
        if (txt && txt.trim()) return txt;
      }
    } catch { /* 快照不可用时回退 lastText 兜底口 */ }
    return '';
  };
  // F15-D02：cordis 对未声明 Config 的插件行给的是 Config 代理——直接取 config.DATA_DIR 会抛『cannot get property without inject』；
  // 处置=try 取值、异常即用缺省 ~/.dsh/xiaojing-mem（可配置面由 <DATA_DIR>/config.json 承担，V1 不声明 schema）
  let DATA_DIR = join(os.homedir(), '.dsh', 'xiaojing-mem');
  try { DATA_DIR = (config && config.DATA_DIR) || DATA_DIR; } catch { /* cordis config 代理触发 → 用缺省 */ }
  const nowClock = () => new Date();
  // F15-D16/D17：诊断日志入口（实现在 createPlugin 返回对象上，走 host.io；node:fs 收口不破）
  const diag = (msg) => { try { plugin.diag(msg); } catch { /* 最后防线不再抛 */ } };
  // 活跃会话名（写入 tag 用）：mountFor 每次会话挂载时刷新，写入瞬间取最近活跃会话；多开近似=最后活跃（lint tag 纠偏兜底）
  let activeTitle = 'default';
  const expander = async (text) => {
    // 装机扩词：走宿主 llm 服务补两个近义词；拿不到/失败 → null（写入不因扩词失败受阻）
    try {
      if (!ctx.llm || typeof ctx.llm.chat !== 'function') return null;
      const r = await ctx.llm.chat({
        messages: [
          { role: 'user', content: `给下面的记忆补两个近义检索词，只输出空格分隔的词，不要解释：\n${text}` },
        ],
      });
      const t = String(r && (r.text ?? r.content ?? '')).trim();
      return t ? t.split(/\s+/).filter(Boolean).slice(0, 2) : null;
    } catch {
      return null;
    }
  };
  const plugin = createPlugin({
    DATA_DIR,
    nowClock,
    tagSession: () => activeTitle,
    expander,
    // 实况会话软取（2026-12-30）：ctx.get(name,false) 缺服务回 undefined 不抛（dsh-xiaojing setup.ts 同款——
    // 真宿主 ctx 是严格 getter，裸读未注入服务会抛，必须走 get 口）
    optionalService: (name) => {
      const g = ctx?.get;
      return typeof g === 'function' ? g.call(ctx, name, false) : undefined;
    },
  });

  // ---- ① tools：remember + diary（全局注册，fish-memory 同款）----
  // §5.6 工具闸（可见但拒答口径，2026-12-30 小主拍板；restrict 升级经宿主真身查证降级——
  // toolFilter:ToolRestriction 仅存在于 SubagentDescriptor（子代理描述），主会话无 per-agent
  // 工具隐藏 API（dsh-agent.js 实证），挂账宿主增强）。execute 侧用全局活跃 sid 槽近似判闸
  // （与 activeTitle 写入 tag 同款单槽模式：工具调用紧跟用户消息，活跃槽几乎必为该会话）。
  // R11-6-D01（cc CR P1）：键名必须与 plugin.tools 真名一致——旧表写 memory_search/memory_delete 幽灵键，
  // 真实删除工具名是 forget，不在表内=零闸。apply⑧ 静态锁断言全体命中，防复发。
  const TOOL_CAP = { remember: 'memory', forget: 'memory', write_diary: 'memory', pearl: 'memory', persona_edit: 'persona' };
  const activeSidSlot = { sid: '' }; // 全局活跃会话 sid 槽（mountFor inbox 刷新；工具 execute 判闸用）
  const toolGate = (cap) => {
    // R11-6-D03：直接传宿主数组引用（isCapEnabled 收数组，haystack 归一做在函数内）——memo 按引用
    // 比对才能命中；每次调 new Set 会让 memo 恒落空。依赖宿主不原地改该数组。
    let arch = null;
    try {
      const g = ctx?.get;
      const reg0 = typeof g === 'function' ? g.call(ctx, 'workspaceRegistry', false) : undefined; // 软取：缺服务回 undefined 不抛
      if (reg0 && Array.isArray(reg0.archivedSessionIds)) arch = reg0.archivedSessionIds;
      else if (reg0 && reg0.archivedSessionIds !== undefined) diag('workspaceRegistry.archivedSessionIds 非数组——归档闸降级（登记制仍兜底）'); // R11-7-D10：undefined（可选属性）不刷屏
    } catch { /* 取不到名单：registry 缺席时归档不可判定，global=true 会放行（D05 边界已记 §5.6） */ }
    try {
      return isCapEnabled(plugin.sessionCapsSync(), cap, activeSidSlot.sid, '', arch);
    } catch {
      return false; // 闸判不许 fail-open：判定失败按禁用处理（工具拒答优于越权写入）
    }
  };
  const toolDisposers = [];
  if (ctx.tools && typeof ctx.tools.register === 'function') {
    for (const t of plugin.tools) {
      const cap = TOOL_CAP[t.name];
      const wrapped = cap
        ? {
            ...t,
            // R11-6-D02：execute+handler 双入口同包装（F15-D11 双字段惯例，漏一处=旁路）
            execute: async (args, exec) => {
              if (!toolGate(cap)) {
                return { ok: false, reason: `本会话未启用「${cap === 'persona' ? '人格' : '记忆'}」能力（或当前活跃会话未知）——可在设置页 小鯨记忆 → 常规 → 会话 矩阵勾选启用。` };
              }
              return t.execute(args, exec); // R11-6-D07：exec 透传（宿主若带会话上下文，后续接线可优先用它判闸，单槽降兜底——挂账查证）
            },
            handler: async (args, exec) => {
              if (!toolGate(cap)) {
                return { ok: false, reason: `本会话未启用「${cap === 'persona' ? '人格' : '记忆'}」能力（或当前活跃会话未知）——可在设置页 小鯨记忆 → 常规 → 会话 矩阵勾选启用。` };
              }
              return t.handler(args, exec);
            },
          }
        : t;
      // R11-7-D05：tools.register 返回值可能为函数或 {off} 对象——统一收口（卸载循环只认函数）
      const tOff = ctx.tools.register(wrapped);
      if (typeof tOff === 'function') toolDisposers.push(tOff);
      else if (tOff && typeof tOff.off === 'function') toolDisposers.push(() => tOff.off());
      else if (tOff) diag(`警告: tools.register 返回未知 disposer 形状（${typeof tOff}）——工具闸卸载可能泄漏`);
    }
  }

  // ---- ② systemPrompt：persona 整卡与常驻提醒均迁 per-agent section（§5.6 选项⑤，2026-12-30 双签）----
  // 旧全局 persona/hint section 已删——全局段无法感知会话，与按会话能力矩阵天然冲突；且全局段
  // + per-agent 段并存会双份注入。per-agent 注册=宿主 file-reference 官方姿势（agent.ctx.inject
  // 到 systemPrompt，text 闭包捕 agent 的 sid，每轮 assemble 求值：闸开注整卡/关返回空串=段消失，
  // 身份区位置与缓存承诺双保）。注册失败=该会话无人设/提醒+diag 警告，不做全局回退（隐性串话更伤）。
  // R11-6-D11：promptDisposers 与空块已删（全局段彻底退场，拆卸循环同步清理）。

  // ---- ③ chatEvents：agents 轮询 + agent/created，逐会话挂载（fish-memory mountFor 同款）----
  const mounted = new Map();
  function mountFor(agent, sid) {
    if (!agent || mounted.has(sid)) return;
    let lastText = '';
    let agentLastText = ''; // F15-D22：会话级「本轮真话」——inbox 事件先于请求组装到达，query 不再滞后一轮
    const title = () => {
      // F15-D16：0.3.0 真身——Session 对象无 title/name 字段，标题在 sessionTitle 快照服务里
      // （诊断报告 §三：ctx.sessions.get(id) → ctx.sessionTitle.get(session) → {title,...}）。
      try {
        const s = ctx.sessions && ctx.sessions.get ? ctx.sessions.get(String(sid)) : undefined;
        const snap = s && ctx.sessionTitle && ctx.sessionTitle.get ? ctx.sessionTitle.get(s) : undefined;
        return (snap && snap.title) || String(sid).slice(0, 12);
      } catch {
        return String(sid).slice(0, 12);
      }
    };
    // 挂载登记已废止（2026-12-30 C3-08/26）：清单来自 live 实况、登记=矩阵勾选行为；自动建行只会产出零信息量全 false 行（C3-01 遮蔽源）
    const disposers = [];
    // R11-7-D04：disposer 统一收口——裸引用丢 this 会 TypeError 且级联中断整个拆卸循环（批量泄漏）；
    // 箭头包一层保 this，对象型 {off} 同样包；null/形状不符安全跳过。
    const take = (d) => { const f = typeof d === 'function' ? d : d && typeof d.off === 'function' ? () => d.off() : null; if (f) disposers.push(f); };
    // §5.6 能力闸（会话级）：sid 双形态归一（R11-6-13）+ 归档名单 registry 直属属性（R11-6-01）。
    // capOn 每次调用现判（矩阵保存即生效，无缓存失效问题）；isCapEnabled 内部按引用 memo 化（R11-6-14）。
    const nSid = normSid(sid);
    const archOf = () => {
      try {
        const g = ctx?.get;
        const reg0 = typeof g === 'function' ? g.call(ctx, 'workspaceRegistry', false) : undefined; // 软取：缺服务回 undefined 不抛
        // R11-6-D03：直接传宿主数组引用（isCapEnabled 收数组，C4-03 归一在函数内做）——每次 new Set 会让
        // isCapEnabled 的 memo 恒落空（性能目标不兑现）；依赖宿主不原地改该数组。
        if (reg0 && Array.isArray(reg0.archivedSessionIds)) return reg0.archivedSessionIds;
        return null;
      } catch { return null; }
    };
    const capOn = (cap) => {
      try {
        // 传原 sid（isCapEnabled 内部做双形态归一双探：归档名单/登记行两侧都兼容 session-xxx 与裸 xxx）
        return isCapEnabled(plugin.sessionCapsSync(), cap, sid, '', archOf());
      } catch {
        return false; // fail-closed：闸判失败按禁用（注入缺席优于越权）
      }
    };
    try {
      disposers.push(
        agent.ctx.on('agent/inbox/inserted', (payload) => {
          const msg = payload && payload.message ? payload.message : payload;
          // F15-D13：只喂 source.kind==='user' 的真话——runtime-context/time-context/
          // ptc-mode/agent-instructions 等运行时注入条目也走 inbox/inserted，
          // 不能进检索与说话尺（防说话尺学成宿主腔调）。
          const kind = msg && msg.source && msg.source.kind;
          const txt = normalizeInboxText(msg);
          // F15-D21：真机实测 runtime 注入条目可能缺 source.kind（undefined 漏过旧过滤）——
          // 双保险：kind 白名单 + 系统提醒文本特征。真话两关都过才进 lastText/说话尺/旁听。
          if (kind !== 'user' || txt.startsWith('<system-reminder>')) {
            diag(`inbox 滤掉非用户条目 kind=${kind ?? '(无)'}${txt.startsWith('<system-reminder>') ? ' [系统提醒]' : ''}`); // 被滤也可观测
            return;
          }
          if (!txt) return;
          lastText = txt; // A5：本轮真话优先，检索兜底用（闸关也更新——UI/兜底口无副作用）
          agentLastText = txt; // F15-D22：本轮真话（事件先于请求组装到达）——query 首选，不再滞后一轮
          activeTitle = title();
          activeSidSlot.sid = nSid; // §5.6：全局活跃 sid 槽（工具 execute 判闸用，与 activeTitle 同款单槽模式）
          if (!capOn('memory')) return; // §5.6 memory 闸：关→不喂说话尺/旁听/晚安线（写入侧全链静默，不脏库）
          plugin.lexicon.feed(txt); // 喂说话尺
          // L3 旁听（F15-D18 接线修复）：用户侧真话进旁听流；observe 自含 try/catch，失败不反伤主流程
          try { plugin.observe({ role: 'user', text: txt, session: activeTitle }); } catch {}
          // 晚安线：本轮最后一句命中晚安词 → 递纸条（记信号，注入提醒大脑写日记；不替大脑写）
          try {
            if (plugin.distill.onGoodnightSignal(txt, true)) plugin.goodnightSignalAt = nowClock().toISOString();
          } catch {}
        }),
      );
      disposers.push(
        agent.ctx.on('agent/turn-stopping', () => {
          // 消费回温：取本轮回复，找 assembled 记忆做词面重合判定
          try {
            const ev = (agent.session && agent.session.snapshotEvents ? agent.session.snapshotEvents() : []) || [];
            let reply = '';
            for (let i = ev.length - 1; i >= 0; i--) {
              const e = ev[i];
              if (e && e.type === 'assistant/message') {
                // F15-D13：回复正文同样在 content 数组（与 inbox 同款形状）
                reply = normalizeInboxText(e.data && e.data.message);
                break;
              }
            }
            if (reply) {
              if (!capOn('memory')) return; // §5.6 memory 闸：关→回温/旁听/观测全跳（与写入侧同口径）
              // §2.2 维测批修复（CR 前自查发现的真 bug）：markConsumed 真签名是 (query, replyText)——
              // 旧代码只传 reply 一个参，replyText 恒 undefined 直接 return，回温回路（assembled→consumed）
              // 从未跑通、B3 consumed 率恒 0。query=本轮真话（agentLastText 优先，与注入同源）。
              plugin.recall.markConsumed(agentLastText || lastText || plugin.lastQuery, reply);
              // L3 旁听（F15-D18 接线修复）：assistant 回复也进旁听流（补本批对话另一半）
              try { plugin.observe({ role: 'assistant', text: reply, session: activeTitle }); } catch {}
            }
            // §2.2 维测批：回复正文到站 → 与待配对轮合写轮块（观测失败不反伤回温）
            try { if (capOn('memory')) plugin.debugFlushReply({ reply, session: sid }); } catch {}
          } catch {}
        }),
      );
      mounted.set(sid, {
        off() {
          for (const d of disposers) {
            if (typeof d === 'function') d(); // A2：disposer 是函数就直接调，绝不看 .off
          }
          if (activeSidSlot.sid === nSid) activeSidSlot.sid = ''; // §5.6：卸载清活跃槽（防残留 sid 误放行工具）
        },
        text: () => lastText, // A5：context 检索兜底口（per-agent text() 主用快照，此口仅内部兜底）
      });
      // §5.6 选项⑤（2026-12-30 双签）：per-agent persona/hint section——宿主 file-reference 官方姿势。
      // text 闭包捕本会话 nSid，每轮 assemble 求值：闸开注整卡/关返回空串=该会话段消失；身份区
      // 位置（order 800）与缓存承诺双保；归档在 capOn 内每轮现判。与全局段永不并存（全局段已删）。
      try {
        if (agent.ctx && agent.ctx.systemPrompt && typeof agent.ctx.systemPrompt.section === 'function') {
          // R11-7-D04：take 统一收口（定义在 mountFor 顶部，本 try 与 memory context try 共用）
          const offPs = agent.ctx.systemPrompt.section({
            name: `xiaojing-persona:${nSid}`, // R11-6-D06：按会话唯一（与 memory context :sid 同规——N 会话 N 段同名会互相顶掉）
            order: 800, // 人设先于记忆，排在宿主段之后、记忆之前
            interpolate: false, // A4：纯文本，防 {{var}} 炸会话
            text: () => (capOn('persona') ? plugin.getPersonaCard() : ''),
          });
          take(offPs);
          const offPh = agent.ctx.systemPrompt.section({
            name: `xiaojing-hint:${nSid}`,
            order: 89990, // 排宿主段之后（A3：前面的 section 保缓存）
            interpolate: false,
            text: () => (capOn('memory') ? 常驻提醒文本 : ''), // R11-6-06：hint 跟 memory 闸（关→不提示记忆工具）
          });
          take(offPh);
          diag(`per-agent persona/hint section 注册成功 sid=${sid}`);
        } else {
          diag(`警告 sid=${sid}: agent.ctx.systemPrompt 不可用——该会话无人设/提醒注入（不做全局回退，防串话）`);
        }
      } catch (e) {
        diag(`per-agent persona/hint section 注册失败 sid=${sid}: ${e && e.stack ? e.stack : e}`); // D17
      }
      // F15-D20：per-agent 注入注册（fish-memory 形态）——每个会话自己的 context，
      // text() 闭包绑 agent.session：query=本轮真话（快照）→ lastText 兜底，会话间永不串台。
      // §5.6：text() 入口先过 memory 闸——关→返回空串（不检索、不落 trace、不 debugObserve）。
      try {
        if (agent.ctx && agent.ctx.systemPrompt && typeof agent.ctx.systemPrompt.context === 'function') {
          const offPa = agent.ctx.systemPrompt.context({
            name: `xiaojing-mem:${nSid}`, // R11-7-D12：三处统一 nSid（memory 原用裸 sid——双形态挂载会双份注入）
            order: 900,
            interpolate: false, // A4
            text: () => {
              if (!capOn('memory')) return ''; // §5.6 memory 闸：关→零注入零痕迹（含归档会话）
              // F15-D22：query 取值顺序——agentLastText（本轮真话，inbox 事件先到）优先，
              // 快照提取兜底；两者皆空=真空窗。修复「query 恒滞后一轮」（text() 求值时本轮
              // 真话可能尚未落快照，lastUserTextOf 提到的是上一轮）。
              const q = agentLastText || lastUserTextOf(agent.session) || '';
              if (!q) return ''; // 开场空窗（D13 口径）：省一次无效检索
              const injected = plugin.recall.assembleContext(String(q));
              // §2.2 维测批：注入观测（recallDebug 开启时记录 query+注入全文+命中条，等回复正文合写轮块）
              try { plugin.debugObserve({ query: String(q), injected, session: sid }); } catch {}
              return injected;
            },
          });
          take(offPa); // R11-7-D05：memory context 同走统一收口（对象型不再静默丢弃）
          diag(`per-agent context 注册成功 sid=${sid}`);
        } else {
          diag(`警告 sid=${sid}: agent.ctx.systemPrompt 不可用——该会话无记忆注入（不做全局回退，防串话）`);
        }
      } catch (e) {
        diag(`per-agent context 注册失败 sid=${sid}: ${e && e.stack ? e.stack : e}`); // D17
      }
      diag(`mountFor 挂载成功 sid=${sid}`);
    } catch (e) {
      diag(`mountFor 失败（静默吞错已废除）: ${e && e.stack ? e.stack : e}`); // D17
    }
  }
  try {
    for (const a of (ctx.agents && ctx.agents.list ? ctx.agents.list() : []) || []) {
      // F15-D17：sid 用 Session.id——String(a.session) 是 [object Object] 脏 key（诊断 §5.3-1）
      mountFor(a, String(a && a.session && a.session.id ? a.session.id : a && a.sid ? a.sid : `unknown-${Math.random().toString(36).slice(2, 8)}`));
    }
  } catch (e) {
    diag(`agents 枚举失败: ${e && e.stack ? e.stack : e}`); // D17
  }
  try {
    ctx.on('agent/created', (payload) => {
      try {
        const a = payload && payload.agent;
        if (a) mountFor(a, String(a.session && a.session.id ? a.session.id : a && a.sid ? a.sid : `unknown-${Math.random().toString(36).slice(2, 8)}`));
      } catch (e) {
        diag(`agent/created 处理失败: ${e && e.stack ? e.stack : e}`); // D17
      }
    });
  } catch (e) {
    diag(`agent/created 挂载失败: ${e && e.stack ? e.stack : e}`); // D17
  }

  // query 兜底：活跃会话的 lastText（正文注入 text() 用）
  plugin.lastQuery = '';
  Object.defineProperty(plugin, 'lastQuery', {
    get() {
      for (const v of mounted.values()) if (v.text()) return v.text();
      return '';
    },
  });

  // ---- ④ webServer：按需挂设置页路由（可选服务；全部 exact 路由转 web.handle）----
  // W6B4c 真凶修复（前线小鲸查证 docs/subsystems/web-server.zh.md）：宿主 exact 路由不分
  // method、按 path 去重，重复 (kind,path) 注册直接抛异常——旧写法 GET+POST 各注册一条，
  // 同 path 第二条被拒且异常被 try{}catch{} 吞掉（静默 catch{} 家族复发），路径上活着的是
  // GET 闭包 → 真机 POST 永远收不到 body（enabled 恒 undefined）。改为每条唯一 path 只注册
  // 一次，handler 内按 req.method 分流；顺手补 req.on('error')（流错误不再挂死 Promise）。
  const routePaths = [
    '/xiaojing-mem/state',
    '/xiaojing-mem/overview',
    '/xiaojing-mem/diary-dir', // R11-15：查看日记兜底路由（/overview 投影丢字段前科）
    '/xiaojing-mem/lint',
    '/xiaojing-mem/backup/export',
    '/xiaojing-mem/backup/import',
    '/xiaojing-mem/backup/rollback',
    '/xiaojing-mem/legacy/inspect',
    '/xiaojing-mem/legacy/import',
    '/xiaojing-mem/freeze/arm', // F15-U-D04：unfreeze 直解路由改 armed 待解冻（下一次写入自动恢复）
    '/xiaojing-mem/persona/generate', // §2a 一键生成（2026-12-27 cc 审查定案：状态位磁盘派生后手动入口复活）
    '/xiaojing-mem/persona/source', // §4.4 强语义人格页：GET 读半区 / （save/reset 同 path 不用——exact 唯一）
    '/xiaojing-mem/persona/save', // §4.4 半区保存
    '/xiaojing-mem/persona/reset', // §4.4 半区恢复默认
    '/xiaojing-mem/persona/default',
    // F15-D10（cc 黑盒评审 P1-3）：以下路由 web.handle 早已支持但宿主未注册——真宿主 404
    '/xiaojing-mem/archive',
    '/xiaojing-mem/archive/restore',
    '/xiaojing-mem/archive/purge',
    '/xiaojing-mem/memory/delete',
    '/xiaojing-mem/memory/list', // §六 三维检索列表（2027-01-01）
    '/xiaojing-mem/memory/update', // §六 单条修改
    // 动态报告路由降级为固定名（webServer.register 只用 exact，fish-memory 同款；/reports/last 由 handler 取台账 lastReport 转发）
    '/xiaojing-mem/reports/last',
    // §2.2 维测批：召回观测开关 + 在线指标度量（维测页签）
    '/xiaojing-mem/debug/recall',
    '/xiaojing-mem/debug/metrics',
    // §5.3 会话管理矩阵（真机 404 空 body 定谳：web.handle 分支早已写好，routes 表漏注册——
    // 前线小鲸 Node 直打对照实证：session-caps 与乱造路径同为 404 空 body 未过 auth，2026-12-30）
    '/xiaojing-mem/session-caps',
    '/xiaojing-mem/plugin-info', // 常规页插件说明卡（版本号）——2026-12-31
  ];
  try {
    // F15-D03：webServer 不在 inject 列表，裸访问 ctx.webServer 会触发 cordis proxy
    // get trap（cannot get property without inject）——只走 ctx.inject(['webServer'], cb)
    // 按需挂（fish-memory 同款）；ctx.inject 不存在时跳过路由（无网页服务 profile 不 pending）。
    if (typeof ctx.inject !== 'function') {
      plugin.dispose();
      for (const d of [...toolDisposers]) { try { d(); } catch (e) { diag(`toolDisposer 卸载异常: ${e && e.message ? e.message : e}`); } } // R11-7-D05：早退分支也要释放工具闸
      for (const v of mounted.values()) v.off();
      mounted.clear();
      return () => {};
    }
    const mroute = (path, handler) =>
      ctx.inject(['webServer'], (c) => c.effect(() => c.webServer.register({ kind: 'exact', path, handler })));
    for (const path of routePaths) {
      mroute(path, async (req, res) => {
        const method = (req.method || 'GET').toUpperCase(); // W6B4c：handler 内按真 req.method 分流（宿主按 path 派发，不认注册时的 method）
        let body = {};
        try {
          if (method === 'POST') {
            body = await new Promise((ok) => {
              let raw = '';
              req.on('data', (c) => (raw += c));
              req.on('error', () => ok({})); // W6B4c：流错误兜空 body，不再挂死 Promise
              req.on('end', () => { try { ok(raw ? JSON.parse(raw) : {}); } catch { ok({}); } }); // 坏 JSON 兜空
            });
          }
        } catch {}
        const inner = path === '/xiaojing-mem/reports/last'
          ? (() => {
              // F15-D10：动态报告路由降级固定名——台账 lastReport 拼真实文件名转发
              const last = plugin.readLedger()?.lint?.lastReport?.split(/[\\/]/).pop();
              return { method, path: last ? `/reports/${last}` : '/reports/__none__' };
            })()
          : { method, path: path.replace('/xiaojing-mem', '') };
        const r = plugin.web.handle(inner.method, inner.path, body, req.headers || {});
        const done = await Promise.resolve(r).catch((e) => ({ status: 500, ok: false, error: `处理失败：${e?.message ?? e}` })); // F15-D28（复审⑥终修）：ok:false 缺省会让前端把 500 显示成「成功」
        res.writeHead(done.status ?? 200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify('content' in done ? done : { ok: done.ok ?? true, ...done }));
      });
    }
  } catch {}

  // 逆序拆卸（A2 铁律：disposer 是函数直接调）
  return () => {
    for (const v of mounted.values()) v.off();
    mounted.clear();
    for (const d of [...toolDisposers]) { // R11-7-D04：per-disposer try/catch——单个抛错不再级联中断（批量泄漏）
      try { d(); } catch (e) { diag(`toolDisposer 卸载异常: ${e && e.message ? e.message : e}`); }
    }
    plugin.dispose();
  };
}

// F15 真凶修复（本机复现证实）：default 导出与 apply 混用时 cordis 把 default 当 service 工厂经 Proxy invoke，config 变 undefined → createPlugin 解构炸。host-plugin.md 明文「do not mix forms」。只保留 apply 形态。