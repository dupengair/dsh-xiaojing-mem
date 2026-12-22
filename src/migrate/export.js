// src/migrate/export.js —— 手动导出/导入（F9-B，docs/12 §13）
// 「伪 zip」=带 manifest 的导出文件夹（gzip 各层+manifest.json，零依赖——#14 真 zip 挂 V2 台账）。
// 分权铁律：打包/预检/留底/统计归本文件；吸收判定归 write.addMemory 同一门（export 不重复 dedupe）。
import zlib from 'node:zlib';
import path from 'path';
import * as LEDGER from '../store/store-ledger.js';
import createStoreCommon from '../store/store-common.js';

const LS = ['l0', 'l1', 'l2', 'l3'];
const ENTRY_LAYERS = ['l1']; // 条目层（可 merge）；文档层 l0/l2/l3 只支持 replace

export default function createExport({
  fs, now, root, layers, hash, addMemory, pluginName = 'dsh-xiaojing-mem', pathOverrides = {}, pruneSnapshots,
}) {
  const sc = createStoreCommon({ fs, now, root, layers, hash, pathOverrides }); // F15-D27（复审②/BK-D05 补全）：内部 sc 必须接同表 pathOverrides——否则 l0 覆盖写幻影 main.json、真身 persona.source.md 不动（cc 修复复审 BLOCK 项）

  // ---- 小工具 ----
  // F15-D19（2026-12-20 小主定）：磁盘布局=层+语义混合名（l0_persona/…），与 store-common DIR_OF 同口径
  // （改布局两处同步）；pathOverrides 与 index.js 装配传的同一张表（l0→persona.source.md、台账→ledger/）
  const D = { l0: 'l0_persona', l1: 'l1_memory', l2: 'l2_diary', l3: 'l3_session' };
  const MAIN_NAME = (l) => ({ l1: 'l1.json', l2: 'main.md', l3: 'l3.json' }[l] ?? 'main.json');
  const pMain = (l) => pathOverrides[l]?.main ?? path.join(root, D[l], MAIN_NAME(l));
  // F15-D15 包内文件名与内容一致：JSON 层叫 .json.gz、markdown 层叫 .md.gz（打包/预检/导入同一张表，不认旧名）
  const ENTRY = { l0: 'l0.md.gz', l1: 'l1.json.gz', l2: 'l2.md.gz', l3: 'l3.json.gz' };
  const pSig = (l) => pathOverrides[l]?.sig ?? path.join(root, D[l], `${l}.sig`);
  const pQuar = (l) => pathOverrides[l]?.quar ?? path.join(root, D[l], 'quar');
  const pPersonaSource = () => path.join(root, 'l0_persona', 'persona.source.md'); // C-2 人设卡随包迁移（PF14 #4；F15-D19 归队 l0_persona/）
  const pPersonaCard = () => path.join(root, 'persona.md');
  const stamp = (d) => d.toISOString().replace(/[:.]/g, '-').slice(0, 23); // F15-D25（BK-D01）：毫秒级——秒级连续销毁撞名互覆（fish-memory 9-23 教训），与 archive.js 同款格式
  const gzPut = (dir, name, text) => atomicPutRaw(path.join(dir, name), zlib.gzipSync(Buffer.from(text, 'utf8'))); // F14-R1-D22：临时文件+改名（与 atomicPut 同规格）
  const atomicPutRaw = (p, buf) => { const tmp = `${p}.tmp-${Math.random().toString(36).slice(2, 8)}`; fs.writeFileSync(tmp, buf); fs.renameSync(tmp, p); };
  const gzGet = (dir, name) => zlib.gunzipSync(fs.readFileSync(path.join(dir, name))).toString('utf8');
  // 原子写（临时文件完整写 → 改名；留底文件与主文件同规格）
  const atomicPut = (p, text) => {
    const tmp = `${p}.tmp-${Math.random().toString(36).slice(2, 8)}`;
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, p);
  };
  // 白名单打包清单：主文件+sig 侧车+台账（milestone/、reports/ 天然不在——E-03）
  const packNames = () => [
    ...LS.flatMap((l) => [ENTRY[l], `${l}.sig.gz`]),
    'ledger.json.gz',
  ];
  // 层条数：Array 记 length，对象记 1，解析失败记 -1（宁可 manifest 不漂亮不撒谎）
  const countOf = (l, text) => {
    try {
      const body = layers[l].fromFile(text);
      return Array.isArray(body) ? body.length : 1;
    } catch { return -1; }
  };

  /** ① exportZip(outDir)：四层+sig+台账打包 → 单文件夹（伪 zip） */
  function exportZip(outDir, pickLayers) { // F15-D30（P-10）：可选层过滤（缺省=全部 LS）
    outDir = outDir || path.join(root, 'export'); // F14-R1-D22：缺省落库根 export/ 子目录（不向任意路径写固定名文件）
    fs.mkdirSync(outDir, { recursive: true });
    const t = now();
    const files = [];
    const layerCounts = {};
    const packLayers = Array.isArray(pickLayers) && pickLayers.length > 0 ? LS.filter((l) => pickLayers.includes(l)) : LS;
    for (const l of packLayers) {
      // F11 集成补：空层（从未写入）不炸打包——空层（从未写入）不炸打包——跳过该层，manifest 记 -1（宁可清单不漂亮不撒谎）
      if (!fs.existsSync(pMain(l))) { layerCounts[l] = -1; continue; }
      const text = fs.readFileSync(pMain(l), 'utf8');
      gzPut(outDir, ENTRY[l], text);
      files.push({ name: ENTRY[l], sha256: hash(zlib.gzipSync(Buffer.from(text, 'utf8'))) });
      layerCounts[l] = countOf(l, text);
      const sigPath = pSig(l);
      if (fs.existsSync(sigPath)) {
        const sig = fs.readFileSync(sigPath, 'utf8');
        gzPut(outDir, `${l}.sig.gz`, sig);
        files.push({ name: `${l}.sig.gz`, sha256: hash(zlib.gzipSync(Buffer.from(sig, 'utf8'))) });
      }
    }
    const ledPath = path.join(root, 'ledger', 'ledger.json'); // F15-D19：台账收 ledger/
    if (fs.existsSync(ledPath)) {
      const led = fs.readFileSync(ledPath, 'utf8');
      gzPut(outDir, 'ledger.json.gz', led);
      files.push({ name: 'ledger.json.gz', sha256: hash(zlib.gzipSync(Buffer.from(led, 'utf8'))) });
      // F14-D-03：台账 sig 随包（异地恢复无 sig=台账冻结链）
      const ledSigPath = path.join(root, 'ledger', 'ledger.sig');
      if (fs.existsSync(ledSigPath)) {
        const lsig = fs.readFileSync(ledSigPath, 'utf8');
        gzPut(outDir, 'ledger.sig.gz', lsig);
        files.push({ name: 'ledger.sig.gz', sha256: hash(zlib.gzipSync(Buffer.from(lsig, 'utf8'))) });
      }
    }
    // C-2 人设卡随包迁移：persona.source.md + persona.md 在包则打包（架构 2.8 承诺）
    const personaFiles = [[pPersonaSource(), 'persona.source.md.gz'], [pPersonaCard(), 'persona.md.gz']];
    for (const [src, name] of personaFiles) {
      if (!fs.existsSync(src)) continue;
      const text = fs.readFileSync(src, 'utf8');
      gzPut(outDir, name, text);
      files.push({ name, sha256: hash(zlib.gzipSync(Buffer.from(text, 'utf8'))) });
    }
    const manifest = {
      plugin: pluginName,
      exportedAt: t.toISOString(),
      layers: layerCounts,
      files, // 逐文件 sha256（对 gz 字节本身），inspectZip 复核
    };
    fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
    return { ok: true, outDir, layers: layerCounts };
  }

  /** ② inspectZip(dir)：预检——manifest 在/身份对/逐文件 hash 复核，任一不过整包拒收 */
  function inspectZip(dir) {
    const mPath = path.join(dir, 'manifest.json');
    if (!fs.existsSync(mPath)) return { valid: false, reason: 'manifest.json 缺失：不是本插件的备份包' };
    let m;
    try { m = JSON.parse(fs.readFileSync(mPath, 'utf8')); } catch { return { valid: false, reason: 'manifest.json 解析失败' }; }
    if (m.plugin !== pluginName) return { valid: false, reason: `非本插件备份包（plugin=${m.plugin}）` };
    if (!Array.isArray(m.files)) return { valid: false, reason: 'manifest 缺 files 清单' };
    // F15-D15：旧格式包（L1/L3 主文件曾穿 .md 马甲，内容其实是 JSON）——不兼容，但要认出来说清楚，
    // 别走到后面误报成「缺层文件」。只看文件名，不读旧包内容。
    const legacy = m.files.map((f) => f?.name).filter((n) => /^l[13]\.md\.gz$/.test(String(n)));
    if (legacy.length > 0) return { valid: false, reason: `旧格式备份包（${legacy.join('、')}）：文件名与内容不符的早期格式，当前版本不兼容，请用当前版本重新导出` };
    for (const f of m.files) {
      const p = path.join(dir, f.name);
      if (!fs.existsSync(p)) return { valid: false, reason: `包内缺文件：${f.name}` };
      const actual = hash(fs.readFileSync(p));
      if (actual !== f.sha256) return { valid: false, reason: `文件校验不过：${f.name}（内容与 manifest 不符，整包不可信）` };
    }
    return { valid: true, exportedAt: m.exportedAt, layers: m.layers };
  }

  /** ③ importZip(dir, {layers, mode})：replace=留底+整层覆盖；merge=仅条目层走业务门 */
  async function importZip(dir, { layers: want, mode = 'replace' } = {}) {
    const ins = inspectZip(dir);
    if (!ins.valid) return { ok: false, reason: ins.reason };
    const pick = (want ?? LS).filter((l) => LS.includes(l));
    if (pick.length === 0) return { ok: false, reason: '未勾选任何层' };

    // merge 只有条目层语义；文档层（l0 画像/l2 日记/l3 旁听）无条目，硬 merge=内容打架
    if (mode === 'merge') {
      const bad = pick.filter((l) => !ENTRY_LAYERS.includes(l));
      if (bad.length > 0) return { ok: false, reason: `merge 仅支持条目层（${ENTRY_LAYERS.join('/')}），${bad.join('/')} 请用 replace（会留底）` };
      if (typeof addMemory !== 'function') return { ok: false, reason: 'merge 需要业务门 addMemory（宿主组装时注入）' };
      const entries = layers.l1.fromFile(gzGet(dir, ENTRY.l1)); // 包内文本是 toFile 产物，格式归 store-l1 解
      // F14-D-04：只导活跃条（replaced 旧值不得复活）；逐条容错，失败单列 failed 不冒泡不混账
      const list = Array.isArray(entries) ? entries : [];
      const active = list.filter((e) => (e.status ?? 'active') === 'active');
      let absorbed = 0; let added = 0; let failed = 0;
      for (const e of active) {
        try {
          const r = await addMemory(e, { skipEnrich: true }); // 同一门；批量导入不逐条扩词（批量扩词归 import-legacy 流水）
          if (r && r.ok === false) failed += 1;
          else if (r?.kind === 'reinforced') absorbed += 1;
          else added += 1;
        } catch { failed += 1; }
      }
      return { ok: true, mode, layers: ['l1'], added, absorbed, failed, skippedReplaced: list.length - active.length };
    }

    // replace：先留底（snapshot/<戳>-import-replace/ 永久留底，不被 loop 池 5 份轮转挤掉——2026-12-21 根级 quar/ 定名 snapshot/）→ 整层覆盖
    const t = stamp(now());
    const imported = [];
    const skipped = [];
    // F14-D-05：空层守卫——manifest -1=合法空层跳过注明；manifest 记值但包缺文件=整包拒收指名缺层
    for (const l of pick) {
      if (ins.layers?.[l] === -1) { skipped.push(l); continue; }
      if (!fs.existsSync(path.join(dir, ENTRY[l]))) {
        return { ok: false, reason: `备份包缺层文件：${ENTRY[l]}（manifest 记录与包内容不符，整包拒收）` };
      }
    }
    for (const l of pick) {
      if (skipped.includes(l)) continue;
      let qDir = null; // F15-D27（复审①）：声明提升出 if 块——175 行失败文案引用它时必须在作用域内（覆盖失败恰恰发生在冻结层等灾后恢复路径）
      const old = fs.existsSync(pMain(l)) ? fs.readFileSync(pMain(l), 'utf8') : null;
      if (old !== null) {
        qDir = path.join(pQuar(l), `${t}-import-replace`);
        fs.mkdirSync(qDir, { recursive: true });
        atomicPut(path.join(qDir, path.basename(pMain(l))), old); // F15-D28（复审⑦）：留底名=权威名 basename（l0=persona.source.md，不再混用 main.json）
        if (fs.existsSync(pSig(l))) atomicPut(path.join(qDir, path.basename(pSig(l))), fs.readFileSync(pSig(l), 'utf8'));
      }
      const text = gzGet(dir, ENTRY[l]);
      const r = sc.writeGuarded(l, text); // 唯一门：原子写/memSig/写后自检/恢复链全套
      if (!r.ok) return { ok: false, reason: `${l} 覆盖失败：${r.reason}（${qDir ? `该层底片已在 ${qDir}` : '该层原为空、无留底'}，恢复方式见灰度手册运维章）` }; // F15-D25（BK-D04）：底片位置如实指路（F15-D27：无留底时如实说无）
      imported.push(l);
    }
    // 台账随全层 replace 恢复（同样留底）；merge 不动台账
    const ledPath = path.join(root, 'ledger', 'ledger.json'); // F15-D19：台账收 ledger/
    if (pick.length === LS.length && fs.existsSync(path.join(dir, 'ledger.json.gz'))) {
      // F15-D19：新机净装首导时 ledger/ 目录尚不存在，原子写前先建（原子写不自带 mkdirp）
      fs.mkdirSync(path.dirname(ledPath), { recursive: true });
      if (fs.existsSync(ledPath)) {
        const qDir = path.join(root, 'snapshot', `${t}-import-replace`);
        fs.mkdirSync(qDir, { recursive: true });
        atomicPut(path.join(qDir, 'ledger.json'), fs.readFileSync(ledPath, 'utf8'));
      }
      atomicPut(ledPath, gzGet(dir, 'ledger.json.gz'));
      // F14-D-03：台账 sig 必须同步恢复——包带 sig.gz 用包的，没带就按内容现算（否则 sig 失配→台账冻结→记账全断）
      const ledSigPath = path.join(root, 'ledger', 'ledger.sig');
      const sigGz = path.join(dir, 'ledger.sig.gz');
      atomicPut(ledSigPath, fs.existsSync(sigGz) ? gzGet(dir, 'ledger.sig.gz') : hash(gzGet(dir, 'ledger.json.gz')));
    }
    // C-2 人设卡随包迁移：全层 replace 时 persona 双文件同样恢复（漂移留底）；部分层/merge 不动
    if (pick.length === LS.length) {
      for (const [name, dest] of [['persona.source.md.gz', pPersonaSource()], ['persona.md.gz', pPersonaCard()]]) {
        const p = path.join(dir, name);
        if (!fs.existsSync(p)) continue;
        fs.mkdirSync(path.dirname(dest), { recursive: true }); // F15-D19：新机净装 l0_persona/ 可能不存在
        if (fs.existsSync(dest)) {
          const qDir = path.join(root, 'snapshot', `${t}-import-replace`);
          fs.mkdirSync(qDir, { recursive: true });
          atomicPut(path.join(qDir, path.basename(dest)), fs.readFileSync(dest, 'utf8'));
        }
        atomicPut(dest, gzGet(dir, name));
      }
    }
    // F15-D28（复审③）：修剪放函数末尾——所有留底（各层 quar+台账+人设 snapshot）都落完再剪，本次自产留底不被漏剪
    if (mode === 'replace' && typeof pruneSnapshots === 'function') { try { pruneSnapshots(); } catch { /* 修剪失败不影响导入本体 */ } }
    return { ok: true, mode, layers: imported, skipped };
  }

  return { exportZip, inspectZip, importZip, _sc: sc, packNames };
}
