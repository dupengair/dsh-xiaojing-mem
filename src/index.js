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
import { createLexicon } from './engine/lexicon.js';
import * as decay from './engine/decay.js';
import { createWrite } from './engine/write.js';
import { createRecall } from './engine/recall.js';
import { createDistill } from './engine/distill.js';
import { fromFile as configFromFile } from './store/store-config.js'; // F14-D-10：config.json 接线
import { createArchive } from './store/archive.js';
import { createImportLegacy } from './migrate/import-legacy.js';
import createExport from './migrate/export.js';
import { createWeb } from './web.js';
import crypto from 'node:crypto';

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
}) {
  const host = createHost({ root: DATA_DIR });
  const P = host.paths();
  const layers = {
    l0: { toFile: L0.toFileSource, fromFile: L0.fromFileSource },
    l1: { toFile: L1.toFile, fromFile: L1.fromFile },
    l2: { toFile: L2.toFile, fromFile: L2.fromFile },
    l3: { toFile: L3.toFile, fromFile: L3.fromFile },
    ledger: { toFile: LEDGER.toFile, fromFile: LEDGER.fromFile }, // C-13：台账=第五受保护对象
  };

  // 词表文本（定案①：随插件资源；测试可覆盖）——createLexicon 延迟到 getMemories 就绪后
  // （库 IDF 三把尺之一现算，缺 getMemories 会让 s=idf*speechRarity 恒 0 → C=0 全拦）
  const freqText = lexiconTexts?.freq ?? readLexiconResource(host, '词频.txt');
  const dictText = lexiconTexts?.dict ?? readLexiconResource(host, '词典.txt');
  const toLines = (t) => (t ? t.split('\n') : undefined); // undefined → 空表兜底

  // F14-D-10：config.json 装配期读取（缺文件=默认围栏；坏 JSON=装配期抛错早暴露，绝不带病上线）
  // V1 消费面：quota（write 配额）+waterline（lint/web 水位）；layers 开关 V1 明确不消费（文档已定）
  const config = configFromFile(host.readText(`${DATA_DIR}/config.json`) ?? '');

  // 安全基座（host 的 fs api 注入；store-common 的 now 口径=Date，引擎口径=毫秒）
  // pathOverrides（PF14.5b 疑点①定案）：台账主文件布局不变（根级 ledger.json），保险目录根级平级
  const sc = createStoreCommon({
    fs: host.fs, now: nowClock, root: DATA_DIR, layers, hash: sha,
    pathOverrides: {
      ledger: {
        main: P.ledger,
        sig: `${DATA_DIR}/ledger.sig`,
        loop: `${DATA_DIR}/ledger-loop`,
        daily: `${DATA_DIR}/ledger-daily`,
        quar: `${DATA_DIR}/ledger-quar`,
      },
    },
  });

  // 数据源（C-13：readLedger/saveLedger 走安全通道——读带指纹校验+自动恢复，写带备份池+冻结门）
  const readLedger = () => {
    const r = sc.readGuarded('ledger');
    return r?.body ?? { ...LEDGER.DEFAULT_LEDGER };
  };
  const saveLedger = (obj) => sc.writeGuarded('ledger', LEDGER.toFile(obj));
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
  // P4/L-02：墓碑冷宫（archive/<yyyy-mm>.jsonl；不进五保险，原子写直落——批复②；host 能力已含 remove）
  const archive = createArchive({
    root: DATA_DIR,
    io: { readText: host.readText, writeTextAtomic: host.writeTextAtomic, exists: host.exists, readdir: host.readdir, mkdirp: host.mkdirp, remove: host.remove },
  });

  const write = createWrite({
    getMemories, lexicon, decay, toL1File: L1.toFile, writeGuarded: sc.writeGuarded,
    readLedger, saveLedger, now: () => nowClock().getTime(), rng, sessionName: tagSession, expander,
    archive, // P4/L-02：墓碑冷宫
    quotaPerDay: config.quota, // F14-D-10：config.json 接线
  });
  const recall = createRecall({    getMemories, lexicon, decay,
    readTraces: () => {
      const t = host.readText(`${DATA_DIR}/traces.json`);
      try { return t ? JSON.parse(t) : []; } catch { return []; }
    },
    saveTraces: (rows) => host.writeTextAtomic(`${DATA_DIR}/traces.json`, JSON.stringify(rows)),
    writeGuarded: sc.writeGuarded, toL1File: L1.toFile, now: () => nowClock().getTime(),
  });
  const distill = createDistill({
    waterline: config.waterline, // F14-D-10：config.json 接线（透传 lint）
    writeGuarded: sc.writeGuarded, readLedger, saveLedger, now: nowClock,
    addMemory: write.addMemory,
    getMemories, lexicon: toLines(dictText) ?? [], // lint 要词典词数组（生词提案比对），不是词表对象
    checkIntegrity: (l) => sc.checkIntegrity(l ?? 'l1'),
    freezeLayer: (l, reason) => sc.freeze(l, reason),
    archiveStats: () => archive.stats(), // P4/L-02：lint 顺带报冷宫体量
    saveReport: (rel, content) => host.writeTextAtomic(join(DATA_DIR, rel), content),
    // F14-D-07：lint 的 diaryIo 接线（#16 入网锁——日记清点核对；缺省=装配未接，lint 跳过不谎报）
    diaryIo: {
      list: () => (host.fs.existsSync(join(DATA_DIR, 'diary')) ? host.fs.readdirSync(join(DATA_DIR, 'diary')) : []).filter((f) => f.endsWith('.md')),
      read: (name) => host.readText(join(DATA_DIR, 'diary', name)) ?? '',
    },
    // #16 双写：日记正本独立目录 <DATA_DIR>/diary/，writeAtomic 自含 mkdirp（定案三道锁之一）
    diaryDir: join(DATA_DIR, 'diary'),
    io: {
      writeAtomic: (full, content) => {
        host.fs.mkdirSync(dirname(full), { recursive: true });
        host.writeTextAtomic(full, content);
      },
      listDiary: () => host.fs.readdirSync(join(DATA_DIR, 'diary')).filter((f) => f.endsWith('.md')),
      readDiary: (name) => host.readText(join(DATA_DIR, 'diary', name)) ?? '',
    },
  });

  // 迁移桥 + 导出导入
  const importer = createImportLegacy({
    addMemory: write.addMemory, getMemories, toL1File: L1.toFile, writeGuarded: sc.writeGuarded,
    flushEnrich: write.flushEnrich, expanderBatch,
    readLedger, saveLedger, now: () => nowClock().getTime(),
    io: { exists: host.exists, readdir: host.readdir, readFile: (p) => host.readText(p) ?? '' },
  });
  const exporter = createExport({ fs: host.fs, now: nowClock, root: DATA_DIR, layers, hash: sha, addMemory: write.addMemory });

  // L3 旁听接线（P3/L-01，PF14.5c 批复：observe / 2000 条或 1MB 先到先滚 / l3/stream/l3.00N.jsonl）
  // 两段接力：本批=插件侧入口+滚动；宿主 chatEvents(agent/inbox/inserted) 挂载=装机实测阶段（详设 apply 第四步）。
  const L3_CAP_ROWS = 2000;
  const L3_CAP_BYTES = 1024 * 1024;
  const l3StreamDir = () => `${DATA_DIR}/l3/stream`;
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

  const api = {
    config, // F14-D-10：web /overview 水位阈值取用
    host, paths: P, lexicon, sc, write, recall, distill, importer, exporter,
    readLedger, saveLedger, getMemories, observe, l3Stats,
    nowClock, // F14-R2-D01：整机暴露时钟（web 缺省与插件同源，daysSinceLint 不随真时钟漂移）
    addMemory: write.addMemory,
    deleteMemory: write.deleteMemory, // P4/L-02
    restore: write.restore,
    archiveList: () => archive.listAll(),
    archivePurge: ({ confirm } = {}) => (confirm === true ? archive.purge() : { ok: false, reason: '彻底清除需二次确认：{confirm:true}' }),
    // R8 防穿越（F14 白盒补红抓出）：与 web /reports/ 同口径——只收文件名，且仅限 reports/ 目录
    reportIo: { read: (rel) => {
      const name = String(rel ?? '').split(/[\\/]/).pop();
      if (!/^[\w.\-]+$/.test(name)) return null; // 空/带路径段/绝对路径一律拒读
      return host.readText(join(DATA_DIR, 'reports', name));
    } },
    tools: [write.makeRememberTool(), diaryTool],
    onNewDayCheck: distill.onNewDayCheck,
    sessionState,
    runLint: distill.runLint,
    dispose: () => {
      // 架-4 逆序拆卸占位（PF14 处置表 #6）：V1 全同步、无长生命周期资源（定时器/句柄），
      // 拆卸时无需清理；V2 引入异步写队列（#7）与宿主节拍（C-05）后在此挂真清理。
    },
  };
  api.web = createWeb(api, { now: nowClock }); // F12：整机对象喂给设置页数据面（web 只读状态+转发动作）
  return api;
}

export default createPlugin;