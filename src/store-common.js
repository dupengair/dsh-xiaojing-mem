// F5 store-common 安全基座 —— docs/12 §11
// 职责：备份恢复全在这。四个 store-l* 只管格式转换（toFile/fromFile），
// 一切安全动作（备份/自检/判定/恢复/熔断/冻结）都走本模块。
// 依赖全注入：fs（可换假 fs 做测试）、now（时间源）、hash（指纹算法）、layers（parse 适配器）。
// 注意：rename/exists 也必须走注入 fs（测试用假 fs，不得碰真磁盘）。

export default function createStoreCommon({ fs, now, root, layers, hash }) {
  const st = new Map(); // layer -> { mode:'normal'|'frozen'|'circuit-broken', restoreFails }
  const stateOf = (l) => {
    if (!st.has(l)) st.set(l, { mode: 'normal', restoreFails: 0 });
    return st.get(l);
  };

  const pMain = (l) => `${root}/${l}/main.md`;
  const pSig = (l) => `${root}/${l}/${l}.sig`;
  const pLoop = (l) => `${root}/${l}/loop`;
  const pDaily = (l) => `${root}/${l}/daily`;
  const pQuar = (l) => `${root}/${l}/quar`;
  const pTmp = (l) => `${pMain(l)}.tmp`;

  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const stampOf = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}`;
  const dateOf = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;


  // parse 败则原样包 raw（frozen/熔断直读用——读取照常的字面义）
  const parseOrRaw = (l, text) => { try { return layers[l].fromFile(text); } catch { return { raw: text }; } };
  const readRaw = (l) => {
    try { return fs.readFileSync(pMain(l)); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  };

  // 原子写主文件：临时文件完整写 → 原子改名（目录里永远没有半截文件）
  const atomicWrite = (l, content) => {
    fs.writeFileSync(pTmp(l), content);
    fs.renameSync(pTmp(l), pMain(l));
  };

  // 恢复链（docs/12 §11.6）：quarantine 事故保全 → loop 倒序逐份验 → daily 接续 → 只写主文件
  function restoreChain(l) {
    const cur = readRaw(l);
    if (cur !== null) {
      const stamp = stampOf(now());
      fs.writeFileSync(`${pQuar(l)}/${l}.${stamp}.quar`, cur);
      try { fs.writeFileSync(`${pQuar(l)}/${l}.${stamp}.quar.sig`, fs.readFileSync(pSig(l))); } catch { /* sig 也坏则不保全指纹 */ }
    }
    const candidates = [];
    for (const dir of [pLoop(l), pDaily(l)]) {
      let names = [];
      try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.bak')); } catch { /* 目录不存在 */ }
      candidates.push(...names.sort().reverse().map((f) => `${dir}/${f}`));
    }
    for (const bak of candidates) {
      let text, sig;
      try {
        text = fs.readFileSync(bak);
        sig = fs.readFileSync(`${bak}.sig`);
      } catch { continue; }
      if (hash(text) !== sig) continue;          // 指纹链不完整 → 不可信
      try { layers[l].fromFile(text); } catch { continue; } // parse 不过 → 不可信
      atomicWrite(l, text);                       // 恢复只写主文件，不动备份池
      fs.writeFileSync(pSig(l), sig);             // O 口径：复制所选备份的 sig，不重算
      return text;
    }
    return null;
  }

  function noteRestoreFail(l) {
    const s = stateOf(l);
    s.restoreFails += 1;
    if (s.restoreFails >= 2) s.mode = 'circuit-broken'; // 熔断：连续 2 次恢复仍坏
  }

  // 自检 ④：回读 → hash 对 + parse 过
  function selfCheck(l) {
    const text = fs.readFileSync(pMain(l));
    const sigOk = fs.readFileSync(pSig(l)) === hash(text);
    let parseOk = true;
    try { layers[l].fromFile(text); } catch { parseOk = false; }
    return { text, sigOk, parseOk };
  }

  // 判定 + 动作（docs/12 §11.5）
  function judge(l, text) {
    let sigText = '';
    try { sigText = fs.readFileSync(pSig(l)); } catch { /* 无指纹 = 对不上 */ }
    const hashBad = sigText !== hash(text);
    let parseOk = true;
    try { layers[l].fromFile(text); } catch { parseOk = false; }
    if (parseOk && !hashBad) return { kind: 'ok', parseOk, hashBad };
    if (parseOk && hashBad) return { kind: 'unclear', parseOk, hashBad };  // 说不清 → freeze
    if (!parseOk && hashBad) return { kind: 'corrupt', parseOk, hashBad }; // 实锤 → 自动恢复
    return { kind: 'unclear', parseOk, hashBad };                          // hash 对 + parse 败 = 理论不可能 → 说不清
  }

  return {
    // 每次落盘的全套动作（§11.3 六步）
    writeGuarded(l, content) {
      const s = stateOf(l);
      if (s.mode === 'frozen') return { ok: false, reason: 'frozen' };
      if (s.mode === 'circuit-broken') return { ok: false, reason: 'circuit-broken' };

      // ① 备份旧内容（loop 工作副本轮转 5 份；daily 每日首次写快照一份）
      const old = readRaw(l);
      if (old !== null) {
        const t = now(); // 一次取时：备份戳与 daily 判定用同一时刻
        const stamp = stampOf(t);
        fs.writeFileSync(`${pLoop(l)}/${l}.${stamp}.bak`, old);
        fs.writeFileSync(`${pLoop(l)}/${l}.${stamp}.bak.sig`, hash(old));
        const d = dateOf(t);
        const dailyName = `${pDaily(l)}/${l}.${d}.bak`;
        if (!fs.existsSync(dailyName)) {
          fs.writeFileSync(dailyName, old);
          fs.writeFileSync(`${dailyName}.sig`, hash(old));
        }
        const baks = fs.readdirSync(pLoop(l)).filter((f) => f.endsWith('.bak')).sort();
        while (baks.length > 5) { // 超 5 删最旧
          const oldest = baks.shift();
          fs.unlinkSync(`${pLoop(l)}/${oldest}`);
          try { fs.unlinkSync(`${pLoop(l)}/${oldest}.sig`); } catch { /* 无伴随指纹则跳过 */ }
        }
      }

      // ② 写新内容 + ③ 更新 memSig 侧车
      atomicWrite(l, content);
      fs.writeFileSync(pSig(l), hash(content));

      // ④ 回读自检；⑤ 不过 → 重试 1 次 → 仍不过 → 恢复链
      let chk = selfCheck(l);
      if (!(chk.sigOk && chk.parseOk)) {
        atomicWrite(l, content);
        fs.writeFileSync(pSig(l), hash(content));
        chk = selfCheck(l);
        if (!(chk.sigOk && chk.parseOk)) {
          const saved = restoreChain(l);
          if (saved !== null) return { ok: true, recovered: true };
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
      if (j.kind === 'unclear') { // 先问：freeze 该层（写入拒、读取照常），解冻只由设置页手动
        if (s.mode === 'normal') s.mode = 'frozen';
        return { body: parseOrRaw(l, text), frozen: true };
      }
      // 实锤损坏 → 自动恢复（quarantine→倒序回退→熔断计数）
      const saved = restoreChain(l);
      if (saved !== null) {
        s.restoreFails = 0;
        return { body: layers[l].fromFile(saved), recovered: true };
      }
      noteRestoreFail(l);
      return { body: parseOrRaw(l, text), restoreFailed: true };
    },

    // Lint 全层体检用：只报告不自动恢复，结果交 lint.js 处置
    checkIntegrity(l) {
      const text = readRaw(l);
      if (text === null) return { ok: true, empty: true };
      const j = judge(l, text);
      return { ok: j.kind === 'ok', hashBad: j.hashBad, parseOk: j.parseOk };
    },

    restore(l) {
      const saved = restoreChain(l);
      if (saved === null) { noteRestoreFail(l); return { ok: false }; }
      const s = stateOf(l);
      s.restoreFails = 0;
      if (s.mode === 'frozen') s.mode = 'normal';
      return { ok: true, text: saved };
    },

    freeze(l, 原因) {
      const s = stateOf(l);
      if (s.mode === 'normal') s.mode = 'frozen';
      s.freezeReason = 原因;
    },

    unfreeze(l) { // 解冻只由设置页手动（小主拍板过才解）
      const s = stateOf(l);
      if (s.mode === 'frozen' || s.mode === 'circuit-broken') s.mode = 'normal';
      s.restoreFails = 0;
      s.freezeReason = undefined;
    },

    status(l) {
      const s = stateOf(l);
      return { mode: s.mode, restoreFails: s.restoreFails, freezeReason: s.freezeReason };
    },
  };
}
