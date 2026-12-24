// src/migrate/export.js —— 手动导出/导入（F9-B，docs/12 §13）
// 「伪 zip」=带 manifest 的导出文件夹（gzip 各层+manifest.json，零依赖——#14 真 zip 挂 V2 台账）。
// 分权铁律：打包/预检/留底/统计归本文件；吸收判定归 write.addMemory 同一门（export 不重复 dedupe）。
import zlib from 'node:zlib';
import path from 'path';
import createStoreCommon from '../store/store-common.js';

const LS = ['l0', 'l1', 'l2', 'l3'];
const ENTRY_LAYERS = ['l1']; // 条目层（可 merge）；文档层 l0/l2/l3 只支持 replace

export default function createExport({
  fs, now, root, layers, hash, addMemory, pluginName = 'dsh-xiaojing-mem', pathOverrides = {}, pruneSnapshots, rebuildLedger,
}) {
  const sc = createStoreCommon({ fs, now, root, layers, hash, pathOverrides }); // F15-D27（复审②/BK-D05 补全）：内部 sc 必须接同表 pathOverrides——否则 l0 覆盖写幻影 main.json、真身 persona.source.md 不动（cc 修复复审 BLOCK 项）

  // ---- 小工具 ----
  // F15-D19（2026-12-20 小主定）：磁盘布局=层+语义混合名（l0_persona/…），与 store-common DIR_OF 同口径
  // （改布局两处同步）；pathOverrides 与 index.js 装配传的同一张表（l0→persona.source.md、台账→ledger/）
  const D = { l0: 'l0_persona', l1: 'l1_memory', l2: 'l2_diary', l3: 'l3_session' };
  const MAIN_NAME = (l) => ({ l1: 'l1.json', l2: 'main.md', l3: 'l3.json' }[l] ?? 'main.json');
  const pMain = (l) => pathOverrides[l]?.main ?? path.join(root, D[l], MAIN_NAME(l));
  // F15-D15 包内文件名与内容一致：JSON 层叫 .json.gz、markdown 层叫 .md.gz（打包/预检/导入同一张表，不认旧名）
  // F15-D35（2026-12-24 小主批复·讨论B）：l0 主文件=D19 布局后的 persona.source.md，包内直接叫 persona.source.md.gz
  // （名字与内容一致，废止旧的 l0.md.gz 双份拷贝；旧名包由 inspectZip 识别为旧格式拒收）
  const ENTRY = { l0: 'persona.source.md.gz', l1: 'l1.json.gz', l2: 'l2.md.gz', l3: 'l3.json.gz' };
  const pSig = (l) => pathOverrides[l]?.sig ?? path.join(root, D[l], `${l}.sig`);
  const pQuar = (l) => pathOverrides[l]?.quar ?? path.join(root, D[l], 'quar');
  // F15-D35：persona.md.gz（库根人设成品随包迁移）废止——产物 l0.md=自动生成缓存（可重建），
  // 导出只针对源 persona.source.md（随 l0 层文件）；包内不再出现任何 persona 成品文件。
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
  // 白名单打包清单：主文件+sig 侧车（F15-D34：台账不进导出包——可重建缓存，导入后 rebuildLedger）
  // F15-U-D06：sig 名跟主文件基名走（去扩展基名：l0 主文件=persona.source.md → sig=persona.source.sig.gz，
  // 废止旧 l0.sig.gz——包内名与盘上 sig 文件名对得上；l1.json→l1.sig.gz 等维持原名不变）
  const sigEntryOf = (l) => `${String(ENTRY[l]).replace(/\.gz$/, '').replace(/\.[^.]+$/, '')}.sig.gz`;
  const packNames = () => [
    ...LS.flatMap((l) => [ENTRY[l], sigEntryOf(l)]),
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
    const isDefault = !outDir; // F15-U-D07：留空=默认 export/ 目录，自动创建；手填路径必须已存在
    outDir = outDir || path.join(root, 'export'); // F14-R1-D22：缺省落库根 export/ 子目录（不向任意路径写固定名文件）
    if (!isDefault && !fs.existsSync(outDir)) {
      // F15-U-W2③（2026-12-25 复测小主定）：目录不存在一律拒——不再自动建（上一版「父目录存在就建末级」
      // 实测 xsfe 这种随手目录照样被建出来，防手滑失效）。要按日期分目录请先建好，或留空用默认 export/
      return { ok: false, reason: `路径不存在：${outDir}（导出不会自动创建目录——请先建好该目录，或留空使用默认导出目录）` };
    }
    fs.mkdirSync(outDir, { recursive: true });
    const t = now();
    const files = [];
    const layerCounts = {};
    const explicit = Array.isArray(pickLayers) && pickLayers.length > 0;
    const packLayers = explicit ? LS.filter((l) => pickLayers.includes(l)) : LS;
    // F15-U-D09（2026-12-25 小主上机实证）：显式勾选了不存在的层 → 整单拒收（废止「只出一个 manifest 让人误以为成功」）；
    // 未勾选（全量口径）保持宽容：从未写入的空层跳过记 -1（如新装库 l3 无旁听，全量导出不炸）
    const missing = packLayers.filter((l) => !fs.existsSync(pMain(l)));
    if (explicit && missing.length > 0) {
      return { ok: false, reason: `导出失败：${missing.join('、')} 不存在（该层从未写入，无内容可导出；请取消勾选或先产生内容）` };
    }
    for (const l of packLayers) {
      if (!fs.existsSync(pMain(l))) { layerCounts[l] = -1; continue; } // 全量口径的空层跳过
      const text = fs.readFileSync(pMain(l), 'utf8');
      gzPut(outDir, ENTRY[l], text);
      files.push({ name: ENTRY[l], sha256: hash(zlib.gzipSync(Buffer.from(text, 'utf8'))) });
      layerCounts[l] = countOf(l, text);
      const sigPath = pSig(l);
      if (fs.existsSync(sigPath)) {
        const sig = fs.readFileSync(sigPath, 'utf8');
        gzPut(outDir, sigEntryOf(l), sig);
        files.push({ name: sigEntryOf(l), sha256: hash(zlib.gzipSync(Buffer.from(sig, 'utf8'))) });
      }
    }
    // F15-D34：台账不进导出包（可重建缓存）——ledger.json.gz / ledger.sig.gz 打包废止
    // F15-D35：persona.md.gz 打包废止（同口径：产物=可重建缓存，源 persona.source.md 已随 l0 层进包）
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
    // 别走到后面误报成「缺层文件」。只看文件名，不读旧包内容。（2026-12-24 小主：l0.md.gz 不加识别——插件未上线无旧包，缺文件自然拒收）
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
      // F15-D34：台账=可重建缓存——merge 后强制重建（不再随导入恢复旧台账）
      if (typeof rebuildLedger === 'function') { try { rebuildLedger(); } catch { /* 重建失败=台账首用再触发，不阻塞导入 */ } }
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
      const r = sc.writeGuarded(l, text, { gate: false }); // 唯一门：原子写/memSig/写后自检/恢复链全套。W3-05：导入 replace 是用户明确要求的覆盖，盘上 sig 与包内容不符是预期——跳过门口预检
      if (!r.ok) return { ok: false, reason: `${l} 覆盖失败：${r.reason === 'frozen' ? '该层处于冻结保护——请先到总览确认内容并解冻，再重试覆盖恢复；' : ''}${r.reason}（${qDir ? `该层底片已在 ${qDir}` : '该层原为空、无留底'}，恢复方式见灰度手册运维章）` }; // F15-D25（BK-D04）：底片位置如实指路（F15-D27：无留底时如实说无）；R11-F5：冻结态先指路解冻
      imported.push(l);
    }
    // F15-D34：台账恢复段废止——replace 覆盖 l1/l2 后旧台账全部作废，末尾统一 rebuildLedger 重建
    // F15-D35：persona.md.gz 恢复段废止（产物=可重建缓存，导入后由装配期 ensurePersonaCard 按源重生成）
    // F15-D28（复审③）：修剪放函数末尾——所有留底（各层 quar）都落完再剪，本次自产留底不被漏剪
    if (mode === 'replace' && typeof pruneSnapshots === 'function') { try { pruneSnapshots(); } catch { /* 修剪失败不影响导入本体 */ } }
    // F15-D34（2026-12-22 小主拍板）：导入后强制重建台账——replace 覆盖了 l1/l2 底料，merge 也动了 l1；
    // 重建失败不阻塞导入本体（台账首用时 readLedger 会再触发）
    if (typeof rebuildLedger === 'function') { try { rebuildLedger(); } catch { /* 同上 */ } }
    return { ok: true, mode, layers: imported, skipped };
  }

  return { exportZip, inspectZip, importZip, _sc: sc, packNames };
}
