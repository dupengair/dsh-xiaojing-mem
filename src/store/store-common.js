// F5 store-common 安全基座 —— docs/12 §11
// 职责：备份恢复全在这。四个 store-l* 只管格式转换（toFile/fromFile），
// 一切安全动作（备份/自检/判定/恢复/熔断/冻结）都走本模块。
// 依赖全注入：fs（可换假 fs 做测试）、now（时间源）、hash（指纹算法）、layers（parse 适配器）。
// 注意：rename/exists/mkdir 也必须走注入 fs（测试用假 fs，不得碰真磁盘）。
//
// R1 评审修复（2026-12-10，详见 work/docs/小鯨记忆开发记录 - CR 执行.md R1.5）：
// - F-01 备份同样走 tmp+原子改名（备份目录永不出现半截文件）
// - F-02/F-08 时间戳到秒级 + 撞名自动加序号（_2、_3…）
// - F-03 memSig 未变更不备份（变更才备）
// - F-04 daily 池 14 天修剪
// - F-07 quarantine 事故保全整体 try 包裹（保全失败不炸恢复链）
// - F-09 写前 ensureDir 兜底（不赌外部建好目录）
// - F-10 writeGuarded 恢复成功清零 restoreFails
// - F-11 熔断解除只由 unfreeze 手动（文档同步 docs/12 §11.6）
// - F-12 freeze/circuit 状态持久化进 sig 侧车（重启读 sig 恢复，不清零）

export default function createStoreCommon({ fs, now, root, layers, hash, pathOverrides = {} }) {
  const st = new Map(); // layer -> { mode:'normal'|'frozen'|'circuit-broken', restoreFails, freezeReason, armed }
  const ensured = new Set();

  const dirname = (p) => p.slice(0, p.lastIndexOf('/'));
  const ensureDir = (d) => {
    if (ensured.has(d)) return;
    fs.mkdirSync(d, { recursive: true });
    ensured.add(d);
  };

  // 路径口（P2/C-13 参数化）：受保护对象默认=层目录形态 <root>/<层目录>/…；
  // 台账 ledger 经 pathOverrides.ledger 覆盖五条路径接入同一套保险
  const OV = (l) => pathOverrides[l];
  // F15-D19（2026-12-20 小主定）：磁盘目录=层+语义混合名（l0_persona/l1_memory/l2_diary/l3_session），
  // 层 ID（'l0'~'l3'）是代码内部标识不变——只动磁盘目录名，一处收敛
  const DIR_OF = { l0: 'l0_persona', l1: 'l1_memory', l2: 'l2_diary', l3: 'l3_session' };
  const dirOf = (l) => DIR_OF[l] ?? l;
  // F15-D15（装机实证 2026-12-19）：主文件名按层名实相符——l1/l3 内容是 JSON 外壳 → *.json；
  // l2 是日记 markdown 镜像 → 保持 main.md。原「各层统一 main.md」为开发期命名滑坡
  //（三份设计文档均无此定稿，fish-memory 同位文件皆 .json），装机实测由小主肉眼发现。
  const MAIN_NAMES = { l1: 'l1.json', l2: 'main.md', l3: 'l3.json' };
  const pMain = (l) => OV(l)?.main ?? `${root}/${dirOf(l)}/${MAIN_NAMES[l] ?? 'main.json'}`;
  // F15-U-W2⑤：给界面展示的真实主文件路径——l0 主文件真身是 persona.source.md（pMain 的 main.json 默认名
  // 只服务 sig/写护栏链路），回滚提示带真身才不误导
  const REAL_MAIN = { l0: 'persona.source.md', l1: 'l1.json', l2: 'main.md', l3: 'l3.json' };
  const realMainPath = (l) => OV(l)?.main ?? `${root}/${dirOf(l)}/${REAL_MAIN[l] ?? 'main.json'}`;
  const pSig = (l) => OV(l)?.sig ?? `${root}/${dirOf(l)}/${l}.sig`;
  const pLoop = (l) => OV(l)?.loop ?? `${root}/${dirOf(l)}/loop`;
  const pDaily = (l) => OV(l)?.daily ?? `${root}/${dirOf(l)}/daily`;
  const pQuar = (l) => OV(l)?.quar ?? `${root}/${dirOf(l)}/quar`;

  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const stampOf = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`; // F-02 秒级
  const dateOf = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;

  // ---- sig 侧车读写（F-12：第一行=指纹，后续行可为 frozen/circuit/armed 状态）----
  function parseSig(text) {
    const lines = String(text).split('\n');
    const val = (key) => {
      const hit = lines.find((x) => x.startsWith(`${key} `));
      return hit ? hit.slice(key.length + 1) : undefined;
    };
    return { h: lines[0], frozen: val('frozen'), circuit: val('circuit'), armed: val('armed') };
  }
  const serializeSig = ({ h, frozen, circuit, armed }) =>
    h + (frozen !== undefined ? `\nfrozen ${frozen}` : '') + (circuit !== undefined ? `\ncircuit ${circuit}` : '') + (armed !== undefined ? `\narmed ${armed}` : '');

  function readSigPath(path) {
    try { return parseSig(fs.readFileSync(path, 'utf8')); } catch { return null; }
  }
  const readSigFile = (l) => readSigPath(pSig(l));
  function writeSigFile(l, obj) { atomicPut(pSig(l), serializeSig(obj)); }

  // 状态持久化：把内存 mode 写回 sig 侧车（保留指纹行）
  function persistState(l) {
    const s = stateOf(l);
    const cur = readSigFile(l);
    writeSigFile(l, {
      h: cur ? cur.h : '',
      frozen: s.mode === 'frozen' ? (s.freezeReason ?? '') : undefined,
      circuit: s.mode === 'circuit-broken' ? (s.freezeReason ?? '') : undefined,
      armed: s.armed ? '1' : undefined, // F15-U-D04：armed 待解冻也持久化（重启不丢）
    });
  }

  function stateOf(l) {
    if (!st.has(l)) {
      const rec = { mode: 'normal', restoreFails: 0, freezeReason: undefined, armed: false };
      const sig = readSigFile(l); // F-12 重启恢复：sig 里有状态就认
      if (sig) {
        if (sig.circuit !== undefined) { rec.mode = 'circuit-broken'; rec.freezeReason = sig.circuit; }
        else if (sig.frozen !== undefined) { rec.mode = 'frozen'; rec.freezeReason = sig.frozen; }
        rec.armed = sig.armed === '1';
      }
      st.set(l, rec);
    }
    return st.get(l);
  }

  // parse 败则原样包 raw（frozen/熔断直读用——读取照常的字面义）
  const parseOrRaw = (l, text) => { try { return layers[l].fromFile(text); } catch { return { raw: text }; } };
  const readRaw = (l) => {
    try { return fs.readFileSync(pMain(l), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  };

  // 原子写任意文件：临时文件完整写 → 原子改名（F-01：备份/sig/主文件一律如此；F-09：写前 ensureDir）
  function atomicPut(path, content) {
    ensureDir(dirname(path));
    fs.writeFileSync(`${path}.tmp`, content);
    fs.renameSync(`${path}.tmp`, path);
  }

  // F-02 撞名加序号：base.ext 已存在则试 base_2.ext、base_3.ext…
  // F-16（R1 复审）：分隔符必须用 `_`（0x5F）不能用 `-`（0x2D）——`-` 排在 `.` 前，
  // 序号文件会反排在原名前，恢复链倒序/轮转会拿旧弃新、删新留旧。
  function uniquePath(dir, base, ext) {
    let p = `${dir}/${base}${ext}`;
    for (let n = 2; fs.existsSync(p); n++) p = `${dir}/${base}_${n}${ext}`;
    return p;
  }

  // F-04 daily 池修剪：删 14 天前的 <层>.<日期>.bak（连伴随 sig）
  function pruneDaily(l, t) {
    const cutoff = new Date(t.getTime() - 14 * 24 * 60 * 60 * 1000);
    const cutStr = dateOf(cutoff);
    let names = [];
    try { names = fs.readdirSync(pDaily(l)); } catch { return; }
    for (const f of names) {
      const m = f.match(new RegExp(`^${l}\\.(\\d{8})\\.bak$`)); // 文件名带层名前缀 <层>.<日期>.bak
      if (m && m[1] < cutStr) {
        try { fs.unlinkSync(`${pDaily(l)}/${f}`); } catch { /* 已不存在 */ }
        try { fs.unlinkSync(`${pDaily(l)}/${f}.sig`); } catch { /* 无伴随指纹 */ }
      }
    }
  }

  // 恢复链（docs/12 §11.6）：quar 事故保全 → loop 倒序逐份验 → daily 接续 → 只写主文件
  function restoreChain(l) {
    const cur = readRaw(l);
    if (cur !== null) {
      try { // F-07 事故保全整体 try：保全失败不炸恢复链
        const stamp = stampOf(now());
        const qp = uniquePath(pQuar(l), `${l}.${stamp}`, '.quar'); // F-08 同秒撞名加序号
        atomicPut(qp, cur);
        try { atomicPut(`${qp}.sig`, fs.readFileSync(pSig(l), 'utf8')); } catch { /* sig 也坏则不保全指纹 */ }
      } catch { /* quar 目录不可写等：放弃保全，继续救人 */ }
    }
    const candidates = [];
    for (const dir of [pLoop(l), pDaily(l)]) {
      let names = [];
      try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.bak')); } catch { /* 目录不存在 */ }
      candidates.push(...names.sort().reverse().map((f) => `${dir}/${f}`));
    }
    for (const bak of candidates) {
      let text, bakSig;
      try {
        text = fs.readFileSync(bak, 'utf8');
        bakSig = readSigPath(`${bak}.sig`);
      } catch { continue; }
      if (!bakSig || bakSig.h !== hash(text)) continue;       // 指纹链不完整 → 不可信
      try { layers[l].fromFile(text); } catch { continue; }   // parse 不过 → 不可信
      atomicPut(pMain(l), text);                               // 恢复只写主文件，不动备份池
      // O 口径：复制所选备份的 sig，不重算；F-17（R1 复审）：状态行按当前内存态合并——
      // 否则恢复成功重写 sig 会抹掉 frozen/circuit 行，重启后 stateOf 读 sig 漏判为 normal
      const st0 = stateOf(l);
      writeSigFile(l, {
        h: bakSig.h,
        frozen: st0.mode === 'frozen' ? (st0.freezeReason ?? '') : undefined,
        circuit: st0.mode === 'circuit-broken' ? (st0.freezeReason ?? '') : undefined,
        armed: st0.armed ? '1' : undefined, // F15-U-D04：armed 不被恢复链抹掉
      });
      return text;
    }
    return null;
  }

  function noteRestoreFail(l) {
    const s = stateOf(l);
    s.restoreFails += 1;
    if (s.restoreFails >= 2 && s.mode !== 'circuit-broken') {
      s.mode = 'circuit-broken'; // 熔断：连续 2 次恢复仍坏；解除只由 unfreeze 手动（F-11）
      persistState(l);           // F-12 熔断态落 sig，重启不清零
    }
  }

  // 自检 ④：回读 → hash 对 + parse 过
  function selfCheck(l) {
    const text = fs.readFileSync(pMain(l), 'utf8');
    const sig = readSigFile(l);
    const sigOk = sig !== null && sig.h === hash(text);
    let parseOk = true;
    try { layers[l].fromFile(text); } catch { parseOk = false; }
    return { text, sigOk, parseOk };
  }

  // 判定 + 动作（docs/12 §11.5）
  function judge(l, text) {
    // D02（2026-12-27 cc 设计审查，小主批复）+ CR P1-2 收口：仅「无 sig 指纹」的 l0 空文件
    // 才算未初始化（手建空文件正等一键生成，按未锚定放行，首次写入自动锚定）；
    // sig 有指纹=曾有过真身，被截空属损坏 → 掉到原流程走恢复链救回，不许默认模板顶掉。
    // CR P2-6：剥 BOM（Windows 记事本「UTF-8 with BOM」空文件=\uFEFF，trim 不剥，win32 不冷门）。
    if (l === 'l0' && !String(text ?? '').replace(/^\uFEFF/, '').trim()) {
      const sig0 = readSigFile(l);
      if (sig0 === null || !sig0.h) {
        return { kind: 'unanchored', parseOk: false, hashBad: true, sigMissing: true };
      }
    }
    const sig = readSigFile(l);
    // F-15 边界 v2（2026-12-23 小主批复）：sig 丢失/指纹行空 = 未锚定（放行不冻结，
    // 首次写入自动锚定）；「指纹存在但失配」仍是说不清 → freeze 保护。
    const sigMissing = sig === null || !sig.h;
    const hashBad = sigMissing || sig.h !== hash(text);
    let parseOk = true;
    try { layers[l].fromFile(text); } catch { parseOk = false; }
    if (parseOk && !hashBad) return { kind: 'ok', parseOk, hashBad, sigMissing };
    if (parseOk && sigMissing) return { kind: 'unanchored', parseOk, hashBad, sigMissing }; // 未锚定 → 放行
    if (parseOk && hashBad) return { kind: 'unclear', parseOk, hashBad, sigMissing };      // 说不清 → freeze
    if (!parseOk && hashBad) return { kind: 'corrupt', parseOk, hashBad, sigMissing };     // 实锤 → 自动恢复（parse 败与锚无关）
    return { kind: 'unclear', parseOk, hashBad, sigMissing };                              // hash 对 + parse 败 = 理论不可能 → 说不清
  }

  return {
    // 每次落盘的全套动作（§11.3 六步）
    writeGuarded(l, content, { gate = true } = {}) { // W3-05：gate=false 供导入 replace 等明确覆盖场景跳过门口预检（其余六步不跳）
      const s = stateOf(l);
      // F15-U-D04（2026-12-25 小主定）：armed=用户已在设置页确认「内容完好」——
      // 下一次写入自动解冻放行（frozen/circuit-broken 都解），armed 随本次写入成功消费清除；
      // 写入若中途失败，armed 保留（sig 里仍在），下次写入继续尝试。
      // cc-R11-2（P1，2026-12-28 人格页实证）：原来只认 mode!=='normal'——modified（手改未冻结）
      // 时 arm 是空转：门口预检照跑 → unclear → 就地冻结拒写，前端还谎报「现在可以保存了」。
      // 语义本来就是「用户确认过内容，下一次写入放行+重锚」，normal 态同样成立。
      if (s.armed) {
        if (s.mode !== 'normal') {
          s.mode = 'normal';
          s.restoreFails = 0;
          s.freezeReason = undefined;
        }
        s.armed = false; // 消费即清（内存与 sig 同步落盘）
        s.defrost = true; // W3-05：armed=用户确认过内容，本次写入同享门口预检豁免（语义同 unfreeze）
        persistState(l);
      }
      if (s.mode === 'frozen') return { ok: false, reason: 'frozen' };
      if (s.mode === 'circuit-broken') return { ok: false, reason: 'circuit-broken' };

      // F15-U-W3-05（2026-12-25 复测小主定）：门口预检盘上现状——外部改坏 l1.json 不能靠
      // 「本轮先写入成功、下轮读时才冻结」绕过。unclear→就地冻结拒写；实锤损坏→先走恢复链
      // （与 readLayer 同口径），救回才许继续写。defrost=刚手动解冻（小主确认过内容），跳过一次
      if (gate && s.mode === 'normal' && !s.defrost) {
        const cur = readRaw(l);
        if (cur !== null) {
          const j = judge(l, cur);
          if (j.kind === 'unclear') {
            s.mode = 'frozen';
            s.freezeReason = '判定说不清';
            persistState(l);
            return { ok: false, reason: 'frozen' };
          }
          if (j.kind !== 'ok' && j.kind !== 'unanchored') {
            const saved = restoreChain(l);
            if (saved === null) { noteRestoreFail(l); return { ok: false, reason: 'restore-failed' }; }
            s.restoreFails = 0;
          }
        }
      } else if (s.defrost) { s.defrost = false; persistState(l); } // 消费一次性豁免

      // F-09 探路兜底：本层目录不赌外部建好。
      // F15-D26（BK-D08）：l3 退出 loop——ensureDir 不再建 l3_session/loop/（分层后该目录永不使用；
      // 存量安装升级前的旧 l3 loop .bak 不写不删，惰性留存，恢复链仍可消费，见 docs/12 §11.3a 申报）
      const ensureTargets = l === 'l3'
        ? [dirname(pMain(l)), pDaily(l), pQuar(l)]
        : [dirname(pMain(l)), pLoop(l), pDaily(l), pQuar(l)];
      for (const d of ensureTargets) ensureDir(d);

      // ① 备份旧内容（F-03 修正案口径（2026-12-10 小主拍板）：变更判断基准=本次写入内容 vs 盘上内容——
      //    content===old（重复写同内容）跳过备份（评审动机：不挤槽稀释历史）；content≠old 备份 old
      //    （外部改坏时 old 是脱管现状，更要备）。注意不能比 hash(old) 与 sig：sig 记的就是上次写入=old，
      //    恒等，会导致备份永不发生（R1 复审实证）。F-01 原子写；loop 轮转 5 份；daily 每日首份）
      const old = readRaw(l);
      // CR P2-3：l0 空白旧文件不备份（empty 态一键生成会落一份空 .bak 占 loop 槽=噪音）
      if (old !== null && old !== content && !(l === 'l0' && !old.trim())) {
        const t = now(); // 一次取时：备份戳与 daily 判定用同一时刻
        const oldHash = hash(old);
        // F15-D24 备份分层（2026-12-21 小主批复）：l3 旁听=可再生日志且每轮高频写（2~4 次），
        //   留在 loop 会瞬间冲掉 l1/l2 的备份位——l3 退出 loop 滚动，仅保留 daily×14+封存卷天然历史
        if (l !== 'l3') {
          const bakPath = uniquePath(pLoop(l), `${l}.${stampOf(t)}`, '.bak'); // F-02 撞名加序号
          atomicPut(bakPath, old);
          atomicPut(`${bakPath}.sig`, oldHash);
        }
        const dailyPath = uniquePath(pDaily(l), `${l}.${dateOf(t)}`, '.bak');
        if (dailyPath === `${pDaily(l)}/${l}.${dateOf(t)}.bak`) { // 未撞名 = 当日首份
          atomicPut(dailyPath, old);
          atomicPut(`${dailyPath}.sig`, oldHash);
        }
        const baks = l === 'l3' ? [] : fs.readdirSync(pLoop(l)).filter((f) => f.endsWith('.bak')).sort();
        while (baks.length > 5) { // 超 5 删最旧
          const oldest = baks.shift();
          fs.unlinkSync(`${pLoop(l)}/${oldest}`);
          try { fs.unlinkSync(`${pLoop(l)}/${oldest}.sig`); } catch { /* 无伴随指纹则跳过 */ }
        }
        pruneDaily(l, t); // F-04 daily 14 天修剪
      }

      // ② 写新内容 + ③ 更新 memSig 侧车（写入态必为 normal：frozen/circuit 已在门口拒掉）
      atomicPut(pMain(l), content);
      writeSigFile(l, { h: hash(content) });

      // ④ 回读自检；⑤ 不过 → 重试 1 次 → 仍不过 → 恢复链
      let chk = selfCheck(l);
      if (!(chk.sigOk && chk.parseOk)) {
        atomicPut(pMain(l), content);
        writeSigFile(l, { h: hash(content) });
        chk = selfCheck(l);
        if (!(chk.sigOk && chk.parseOk)) {
          const saved = restoreChain(l);
          if (saved !== null) {
            s.restoreFails = 0; // F-10 恢复成功清零
            // F14-D-06：救回的是旧备份，本次新内容已丢——不得谎报 ok:true（否则调用方照常记账=记了账没落盘）
            return { ok: false, reason: 'self-check-failed', recovered: true };
          }
          noteRestoreFail(l);
          return { ok: false, reason: 'restore-failed' };
        }
      }
      // ⑥ 全过
      return { ok: true };
    },

    // 读文件 + parse + 顺手校验 memSig（§11.2）
    readLayer(l) {
      const s = stateOf(l);
      const text = readRaw(l);
      if (text === null) return { body: null };
      if (s.mode === 'circuit-broken') { // 只读安全模式：直读直返，不再校验恢复
        return { body: parseOrRaw(l, text) };
      }
      const j = judge(l, text);
      if (j.kind === 'ok') return { body: layers[l].fromFile(text) };
      if (j.kind === 'unanchored') { // F-15 v2：sig 丢失=未锚定，放行不冻结；首次写入自动锚定
        // CR P1-1：§2a 特判的 l0 空文件也走本分支（parseOk=false）——fromFile 会抛，
        // 无保护读口（export.js 自建 sc、未来 lint 读源）一接上就崩；降级 parseOrRaw
        return { body: j.parseOk ? layers[l].fromFile(text) : parseOrRaw(l, text), unanchored: true };
      }
      if (j.kind === 'unclear') { // 先问：freeze 该层（写入拒、读取照常），解冻只由设置页手动
        if (s.mode === 'normal') { s.mode = 'frozen'; s.freezeReason = '判定说不清'; persistState(l); }
        return { body: parseOrRaw(l, text), frozen: true };
      }
      // 实锤损坏 → 自动恢复（quar→倒序回退→熔断计数）
      const saved = restoreChain(l);
      if (saved !== null) {
        s.restoreFails = 0;
        return { body: layers[l].fromFile(saved), recovered: true };
      }
      noteRestoreFail(l);
      return { body: parseOrRaw(l, text), restoreFailed: true };
    },

    readGuarded(l) { return this.readLayer(l); }, // 组装口别名（F11 壳用；读路同一套保险）

    // Lint 全层体检用：只报告不自动恢复，结果交 lint.js 处置
    checkIntegrity(l) {
      const text = readRaw(l);
      if (text === null) return { ok: true, empty: true }; // F-15 边界：空库
      const j = judge(l, text);
      // F-15 v2：未锚定（sig 丢失）内容 parse 过，不算损坏；unanchored 标志交 lint 报告
      return { ok: j.kind === 'ok' || j.kind === 'unanchored', hashBad: j.hashBad, parseOk: j.parseOk, unanchored: j.sigMissing };
    },

    restore(l) {
      const saved = restoreChain(l);
      const s = stateOf(l);
      if (saved === null) { noteRestoreFail(l); return { ok: false }; }
      s.restoreFails = 0;
      if (s.mode === 'frozen') { s.mode = 'normal'; s.freezeReason = undefined; persistState(l); }
      return { ok: true, text: saved };
    },

    freeze(l, 原因) {
      const s = stateOf(l);
      if (s.mode === 'normal') s.mode = 'frozen';
      // F-19（R1 复审）：原因清洗为单行——sig 按行解析状态，含换行的原因可注入伪造 frozen/circuit 行
      s.freezeReason = String(原因).replace(/\r?\n/g, ' ');
      // 2026-12-28 真机 bug 修：armed 持久化在 sig，旧 arm 后无写入消费会一直挂着——
      // 新冻结=内容又变了，旧武装确认（arm 语义=「确认过当时内容完好」）不可沿用，必须作废，
      // 否则前端 W2② 按 armed 隐藏解冻按钮，用户面对新冻结反而无路可解（真机实证）
      s.armed = false;
      persistState(l); // F-12
    },

    arm(l) { // F15-U-D04：武装待解冻——用户在设置页确认内容完好后调用，下一次写入自动放行
      const s = stateOf(l);
      s.armed = true;
      persistState(l);
    },

    unfreeze(l) { // 解冻只由设置页手动（小主拍板过才解）；熔断同样只由此解除（F-11）
      const s = stateOf(l);
      if (s.mode === 'frozen' || s.mode === 'circuit-broken') s.mode = 'normal';
      s.restoreFails = 0;
      s.freezeReason = undefined;
      s.defrost = true; // W3-05 配套：解冻=小主对当前内容的人为确认，下一次写入跳过门口预检（F15-U-D04 口径：写入放行并重锚定）；写入即消费
      persistState(l); // F-12 清状态行
    },

    status(l) {
      const s = stateOf(l);
      return { mode: s.mode, restoreFails: s.restoreFails, freezeReason: s.freezeReason, armed: s.armed };
    },

    // 受保护主文件路径（P3/L-01 旁听归档要按字节原样搬当前文件；唯一权威=store-common 的路径口径）
    mainPath: pMain,
    realMainPath, // F15-U-W2⑤：界面展示用真实主文件路径（l0=persona.source.md）
  };
}
