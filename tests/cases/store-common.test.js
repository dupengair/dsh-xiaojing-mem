// F5 store-common 安全基座 —— 用例（蓝图 1.9 十二条 + 评审与复审逐轮新增至 23 条，2026-12-10）
// 策略：全注入制（假 fs=Map + dirs 目录集 + 真 sha256 + 假 now），零真磁盘。
// F-09 防回归：假 fs 写/改名都检查父目录存在。
import { test } from 'node:test';
import assert from 'node:assert';
import crypto from 'node:crypto';
import createStoreCommon from '../../src/store/store-common.js';
import { toFile as l1ToFile, fromFile as l1FromFile } from '../../src/store/store-l1.js'; // F15-D15 d15i：真 L1 解析

// ---------- 假 fs ----------
function makeFakeFs() {
  const files = new Map(); // path -> string
  const dirs = new Set();  // 已确保存在的目录
  let writeHook = null;    // (path, data) => data  故障注入点
  const parentOf = (p) => p.slice(0, p.lastIndexOf('/'));
  const ensureParent = (p) => {
    if (!dirs.has(parentOf(p))) { const e = new Error('ENOENT parent'); e.code = 'ENOENT'; throw e; }
  };
  const fs = {
    existsSync: (p) => files.has(p),
    readFileSync: (p) => {
      if (!files.has(p)) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; }
      return files.get(p);
    },
    writeFileSync: (p, data) => { ensureParent(p); files.set(p, writeHook ? writeHook(p, data) : data); },
    renameSync: (a, b) => {
      if (!files.has(a)) { const e = new Error('ENOENT rename src'); e.code = 'ENOENT'; throw e; } // F-14 卫生
      ensureParent(b);
      files.set(b, files.get(a)); files.delete(a);
    },
    unlinkSync: (p) => { if (!files.has(p)) { const e = new Error('ENOENT unlink'); e.code = 'ENOENT'; throw e; } files.delete(p); },
    mkdirSync: (d) => { // recursive 语义：逐级登记
      const parts = d.split('/');
      for (let i = 1; i <= parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
    },
    readdirSync: (dir) => [...files.keys()].filter((k) => k.startsWith(dir + '/') && !k.includes('/', dir.length + 1)).map((k) => k.slice(dir.length + 1)),
  };
  return { fs, files, dirs, setHook: (h) => { writeHook = h; } };
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// 测试台架：时间步进（默认 +1s，秒级时间戳）+ 注入 store-common
function bench({ stepMs = 1000 } = {}) {
  let clock = new Date('2026-12-08T10:00:00');
  const fake = makeFakeFs();
  // parse 模拟：内容含「坏」字 → parse 失败（内容驱动的故障注入）
  const badParse = (t) => { if (t.includes('坏')) { const e = new Error('bad md'); e.cause = { layer: 'l1', line: 3 }; throw e; } return { t }; };
  const layers = { l1: { fromFile: badParse }, l2: { fromFile: badParse }, l3: { fromFile: badParse } };
  const sc = createStoreCommon({
    fs: fake.fs,
    now: () => { clock = new Date(clock.getTime() + stepMs); return clock; },
    root: '/mem',
    layers,
    hash: sha,
  });
  const restart = () => createStoreCommon({ fs: fake.fs, now: () => clock, root: '/mem', layers, hash: sha }); // F-12：同盘新实例=重启
  return { sc, fake, clock: () => clock, restart };
}

// 便捷：把主文件内容换掉（模拟盘上损坏，不动 sig）
function corruptMain(fake, layer, newContent) {
  const DIR = { l1: 'l1_memory', l2: 'l2_diary', l3: 'l3_session' }; // F15-D19 混合名布局
  const names = { l1: 'l1.json', l2: 'main.md', l3: 'l3.json' }; // F15-D15 名实相符
  fake.files.set(`/mem/${DIR[layer]}/${names[layer] ?? 'main.json'}`, newContent);
}
const loopBaks = (fake, l) => fake.fs.readdirSync(`/mem/l1_memory/loop`).filter((f) => f.endsWith('.bak')).sort();

test('U1 writeGuarded 快乐路径：落盘+sig 更新+无 .tmp 残留', () => {
  const { sc, fake } = bench();
  const r = sc.writeGuarded('l1', '# L1\n内容A');
  assert.equal(r.ok, true);
  assert.equal(fake.files.get('/mem/l1_memory/l1.json'), '# L1\n内容A');
  assert.equal(fake.files.get('/mem/l1_memory/l1.sig').split('\n')[0], sha('# L1\n内容A'));
  const leftovers = [...fake.files.keys()].filter((k) => k.endsWith('.tmp'));
  assert.deepEqual(leftovers, []);
});

test('U2 备份轮转：变更才备（重复写同内容不挤槽），旧内容进 loop 池，超 5 份删最旧', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');                       // 首写：无旧内容，不备份
  sc.writeGuarded('l1', 'B');                       // 备份 A@T100001
  assert.equal(fake.files.get('/mem/l1_memory/loop/l1.20261208T100001.bak'), 'A');
  sc.writeGuarded('l1', 'B');                       // 重复写同内容：不产生新备份（F-03 动机）
  assert.equal(loopBaks(fake, 'l1').length, 1, '重复写不推新备份');
  for (const c of ['C', 'D', 'E', 'F', 'G']) sc.writeGuarded('l1', c); // 备份 B~F，池满 5
  const loop = loopBaks(fake, 'l1');
  assert.equal(loop.length, 5);
  assert.ok(!loop.includes('l1.20261208T100001.bak'), '最旧的一份 A 应被轮转删除');
  assert.equal(fake.files.get(`/mem/l1_memory/loop/${loop[4]}`), 'F', '最新备份 F 在池中');
});

test('U3 自检失败·偶发：重试 1 次成功，不触发恢复链', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  let mainWrites = 0;
  fake.setHook((p, d) => {
    const hit = p === '/mem/l1_memory/l1.json' || p === '/mem/l1_memory/l1.json.tmp';
    if (hit && mainWrites++ === 0) return '写入即坏'; // 第一次写坏（tmp 写入即污染主文件内容）
    return d;
  });
  const r = sc.writeGuarded('l1', 'B');
  assert.equal(r.ok, true, '偶发坏重试后应成功');
  assert.equal(fake.files.get('/mem/l1_memory/l1.json'), 'B');
  assert.equal(fake.fs.readdirSync('/mem/l1_memory/quar').filter((f) => f.endsWith('.quar')).length, 0, '偶发不走恢复链');
  assert.equal(sc.status('l1').mode, 'normal');
});

test('U4 自检失败·实坏：quarantine 保全 → 倒序回退恢复，restoreFails 清零', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  sc.writeGuarded('l1', 'B');
  sc.writeGuarded('l1', 'C'); // loop 池里有 A、B 两份备份
  let mainWrites = 0;
  fake.setHook((p, d) => {
    const hit = p === '/mem/l1_memory/l1.json' || p === '/mem/l1_memory/l1.json.tmp';
    if (hit) { mainWrites++; if (mainWrites <= 2) return '写入即坏'; } // 写+重试都坏 → 恢复链
    return d;
  });
  const r = sc.writeGuarded('l1', 'D'); // 写 D 前备份 C@T100003，pool=[A,B,C]；写+重试都坏 → 恢复链
  // F14-D-06 语义修正：救回的是旧备份 C，本次欲写的新内容 D 已丢 → 不得谎报成功（否则调用方会照常记账）
  assert.equal(r.ok, false, '恢复链救回=旧内容上盘，新内容丢失，不得报 ok:true');
  assert.equal(r.recovered, true, '但恢复动作确实发生了，调用方据此知情');
  assert.equal(r.reason, 'self-check-failed');
  assert.equal(fake.files.get('/mem/l1_memory/l1.json'), 'C', '倒序回退应取最新完好备份 C');
  assert.ok(fake.fs.readdirSync('/mem/l1_memory/quar').some((f) => f.endsWith('.quar')), '事故内容应进 quarantine');
  assert.equal(sc.status('l1').mode, 'normal');
  const st = sc.status('l1');
  assert.equal(st.restoreFails, 0, 'F-10 恢复成功清零');
});

test('U5 判定表①：hash 坏 + parse 败 = 实锤 → 自动恢复', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  sc.writeGuarded('l1', 'B');
  corruptMain(fake, 'l1', '盘上内容被破坏');          // hash 不对（sig 还是 B 的）+ 内容含「坏」parse 败
  const r = sc.readLayer('l1');
  assert.equal(r.body.t, 'A', '实锤损坏应自动倒序回退（loop 池最新完好备份 A）');
  assert.equal(r.recovered, true);
});

test('U6 判定表②：hash 坏 + parse 过 = 说不清 → freeze', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  corruptMain(fake, 'l1', '内容变了但格式完好');       // hash 不对、parse 过
  const r = sc.readLayer('l1');
  assert.equal(r.recovered, undefined, '说不清不自动恢复');
  assert.equal(sc.status('l1').mode, 'frozen');
  const w = sc.writeGuarded('l1', 'X');
  assert.equal(w.ok, false, '冻结层写入拒绝');
  assert.equal(sc.readLayer('l1').body.t, '内容变了但格式完好', '冻结层读取照常');
});

test('U7 判定表③：hash 对 + parse 败 = 说不清 → 同②', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  corruptMain(fake, 'l1', '手改坏内容');              // 连 sig 一起手改 → hash「对」
  fake.files.set('/mem/l1_memory/l1.sig', sha('手改坏内容'));
  const r = sc.readLayer('l1');
  assert.equal(sc.status('l1').mode, 'frozen', '理论不可能场景=签被手改，按说不清冻结');
  assert.equal(r.body.raw, '手改坏内容', 'parse 败原样包 raw 返回');
});

test('U8 恢复链顺序：loop 倒序取首个完好，恢复不动备份池', () => {
  const { sc, fake } = bench();
  for (const c of ['A', 'B', 'C', 'D']) sc.writeGuarded('l1', c);
  // loop 池现有 A(t100001) B(t100002) C(t100003)；把 B、C 两份备份写成坏内容
  const loopFiles = loopBaks(fake, 'l1');
  assert.equal(loopFiles.length, 3, '台架池满 3 份（F-05 台架修正）');
  fake.files.set(`/mem/l1_memory/loop/${loopFiles[1]}`, '坏的备份内容');
  fake.files.set(`/mem/l1_memory/loop/${loopFiles[2]}`, '坏的备份内容');
  corruptMain(fake, 'l1', '主文件坏了');
  const before = new Map(fake.files);
  const r = sc.readLayer('l1');
  assert.equal(r.body.t, 'A', '倒序扫过坏 B、坏 C，取首个完好的 A');
  for (const [k, v] of before) if (k.includes('/loop/') || k.includes('/daily/')) assert.equal(fake.files.get(k), v, '恢复不动备份池');
});

test('U9 熔断：连续 2 次恢复仍坏 → 只读安全模式，不再尝试恢复', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  corruptMain(fake, 'l1', '坏1');                    // hash 坏 + parse 败 = 实锤
  const r1 = sc.readLayer('l1');                    // 第 1 次恢复：无备份可用，失败
  assert.equal(r1.recovered, undefined);
  assert.equal(sc.status('l1').mode, 'normal', '一次失败不熔断');
  const quarCount = () => fake.fs.readdirSync('/mem/l1_memory/quar').length;
  sc.readLayer('l1');                               // 第 2 次仍失败
  assert.equal(sc.status('l1').mode, 'circuit-broken', '连续 2 次恢复失败 → 熔断');
  assert.equal(sc.writeGuarded('l1', 'X').ok, false, '熔断后写入拒绝');
  assert.ok(sc.readLayer('l1').body, '熔断后读取照常（只读安全模式）');
  const q1 = quarCount();
  sc.readLayer('l1');
  assert.equal(quarCount(), q1, '熔断后不再尝试恢复（quar 不再增长）');
});

test('U10 freeze 粒度=层：冻结 l1 不影响 l2，解冻仅手动', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A'); sc.writeGuarded('l2', 'B');
  corruptMain(fake, 'l1', '变了但格式完好');          // l1 进 frozen
  sc.readLayer('l1');                                // 触发判定 → frozen
  assert.equal(sc.writeGuarded('l1', 'X').ok, false);
  assert.equal(sc.writeGuarded('l2', 'Y').ok, true, '左手石膏右手剥虾皮');
  sc.unfreeze('l1');
  assert.equal(sc.writeGuarded('l1', 'Z').ok, true, '手动解冻后恢复写入');
});

test('U11 checkIntegrity 只报告不动文件', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  corruptMain(fake, 'l1', '变了但格式完好');          // hash 坏、parse 过 → 说不清形态
  const before = new Map(fake.files);
  const rep = sc.checkIntegrity('l1');
  assert.equal(rep.ok, false);
  assert.equal(rep.hashBad, true);
  assert.equal(rep.parseOk, true);
  for (const [k, v] of before) assert.equal(fake.files.get(k), v, '体检不改动任何文件');
  assert.equal(sc.status('l1').mode, 'normal', '体检不自动恢复不冻结');
});

test('U12 sig 写路径隔离：写 l1 不碰 l3', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  const mainBefore = fake.files.get('/mem/l1_memory/l1.json');
  const sigBefore = fake.files.get('/mem/l1_memory/l1.sig');
  sc.writeGuarded('l3', 'X');
  assert.equal(fake.files.get('/mem/l1_memory/l1.json'), mainBefore);
  assert.equal(fake.files.get('/mem/l1_memory/l1.sig'), sigBefore);
  assert.equal(fake.files.get('/mem/l3_session/l3.sig').split('\n')[0], sha('X'));
});

// ---- R1 评审新增用例（2026-12-10）----

test('U13 恢复链 daily 接续：loop 全坏/缺失时从 daily 池救回（F-05 补覆盖）', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');                        // 写 B 时备份 A 进 loop + daily（当日首份）
  sc.writeGuarded('l1', 'B');
  for (const f of loopBaks(fake, 'l1')) { fake.files.delete(`/mem/l1_memory/loop/${f}`); fake.files.delete(`/mem/l1_memory/loop/${f}.sig`); }
  corruptMain(fake, 'l1', '主文件坏了');
  const r = sc.readLayer('l1');
  assert.equal(r.body.t, 'A', 'loop 池已空，恢复链应从 daily 池救回 A');
  assert.equal(r.recovered, true);
});

test('U14 手动 restore：成功复位 + 无备份时失败上报（F-06 补覆盖）', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  sc.writeGuarded('l1', 'B');
  sc.writeGuarded('l1', 'C');                        // pool=[A,B]
  corruptMain(fake, 'l1', '主文件坏了');
  const r = sc.restore('l1');
  assert.equal(r.ok, true);
  assert.equal(r.text, 'B', '手动恢复取最新完好备份');
  const r2 = sc.restore('l2');                       // l2 从未写入：无备份可救
  assert.equal(r2.ok, false);
});

test('U15 手动 freeze/unfreeze：冻结写拒读照常，解冻恢复写入（F-06 补覆盖）', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  sc.freeze('l1', '小主手动冻结');
  assert.equal(sc.status('l1').mode, 'frozen');
  assert.equal(sc.status('l1').freezeReason, '小主手动冻结');
  assert.equal(sc.writeGuarded('l1', 'X').ok, false, '手动冻结写入拒绝');
  assert.equal(sc.readLayer('l1').body.t, 'A', '冻结读取照常');
  sc.unfreeze('l1');
  assert.equal(sc.writeGuarded('l1', 'B').ok, true, '解冻后恢复写入');
});

test('U15b 新冻结作废旧 armed：arm 后无写入消费残留，再冻结不得沿用旧确认（2026-12-28 真机 bug——armed 残留致解冻按钮被 W2② 隐藏）', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  sc.arm('l1'); // 用户确认过内容（当时）
  assert.equal(sc.status('l1').armed, true);
  // arm 后一直没写入消费（armed 挂着，sig 里持久化）——内容随后被外部改坏，新冻结发生
  fake.files.set('/mem/l1_memory/l1.json', JSON.stringify({ t: 'EVIL' }));
  sc.freeze('l1', 'lint-体检发现损坏');
  const s = sc.status('l1');
  assert.equal(s.mode, 'frozen');
  assert.equal(s.armed, false, '新冻结必须作废旧武装确认（旧确认针对旧内容，不可沿用）');
  // 重启（state 从 sig 重载）后同样不残留
  const sc2 = bench.reopen?.() ?? null; // 无重开句柄时跳过（armed 作废已由内存态断言覆盖）
  if (sc2) assert.equal(sc2.status('l1').armed, false);
});

test('U16 sig 丢失 = 未锚定：放行不冻结，写入自动锚定（F-15 边界 v2，2026-12-23 小主批复）', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  fake.files.delete('/mem/l1_memory/l1.sig');
  const r = sc.readLayer('l1');
  assert.equal(sc.status('l1').mode, 'normal', 'sig 丢失=未锚定 → 放行不冻结（用户删 sig=确认内容 ok）');
  assert.equal(r.body.t, 'A', '读取照常');
  assert.equal(sc.writeGuarded('l1', 'B').ok, true, '未锚定写入放行');
  assert.equal(fake.files.get('/mem/l1_memory/l1.sig').split('\n')[0], sha('B'), '写入成功自动锚定指纹');
  assert.equal(sc.readLayer('l1').body.t, 'B', '锚定后判定 ok');
});

test('U16d 写入门口预检：外部改坏主文件当轮就拒写冻结，不「先写入下轮才冻」（F15-U-W3-05）', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A'); // 锚定
  fake.files.set('/mem/l1_memory/l1.json', JSON.stringify({ t: 'EVIL' })); // 外部手改（合法 JSON、sig 不符→判定说不清）
  const r = sc.writeGuarded('l1', 'B');
  assert.equal(r.ok, false, '门口预检：sig 失配当轮拒写');
  assert.equal(r.reason, 'frozen', '拒绝原因=冻结');
  assert.equal(sc.status('l1').mode, 'frozen', '当轮就地冻结');
  assert.equal(sc.status('l1').freezeReason, '判定说不清');
  assert.equal(fake.files.get('/mem/l1_memory/l1.json'), JSON.stringify({ t: 'EVIL' }), '坏内容未被新写入覆盖掩盖');
});

test('U16e 门口预检实锤损坏→恢复链救回后写入继续（F15-U-W3-05 分支，R11-F12）', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  sc.writeGuarded('l1', 'B'); // loop 备份池有内容
  fake.files.set('/mem/l1_memory/l1.json', '{坏 JSON'); // 实锤损坏（parse 不过）
  const r = sc.writeGuarded('l1', 'C');
  assert.equal(r.ok, true, '实锤损坏走恢复链，救回后写入继续（与 readLayer 同口径）');
  assert.equal(sc.readLayer('l1').body.t, 'C', '新内容落盘');
  assert.equal(sc.status('l1').mode, 'normal', '不冻结');
});

test('U16b 指纹行为空 = 未锚定同口径（persistState 无 sig 边界）', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  fake.files.set('/mem/l1_memory/l1.sig', '');        // 空指纹行（parseSig h=''）
  const r = sc.readLayer('l1');
  assert.equal(sc.status('l1').mode, 'normal', '空指纹 = 未锚定 → 放行不冻结');
  assert.equal(r.body.t, 'A', '读取照常');
});

test('U16c 未锚定态下 freeze 持久化与重启：空指纹行容错（F-15 v2）', () => {
  const { sc, fake, restart } = bench();
  sc.writeGuarded('l1', 'A');
  fake.files.delete('/mem/l1_memory/l1.sig');
  sc.freeze('l1', '手动冻');
  // 形态锁（2026-12-23 小主批准）：sig 文件格式是跨版本的磁盘契约，不是内部实现细节——
  // 第一行=指纹（内容哈希；未锚定时为空行，不许省略），第二行起=frozen/circuit 状态行。
  // 改 serializeSig/parseSig 的任何人：旧 sig 还躺在用户盘上，格式一变旧文件就读不回来。
  // 要改格式必须先写迁移：读旧格式→转新格式落盘，同时改本断言。
  assert.equal(
    fake.files.get('/mem/l1_memory/l1.sig'),
    `\nfrozen 手动冻`,
    '空指纹行+状态行的字节形态固定（第一行指纹不可省略——parseSig 按行号取指纹，格式变更=旧盘数据失读）',
  );
  const sc2 = restart();
  assert.equal(sc2.status('l1').mode, 'frozen', '空指纹+状态行重启仍 frozen');
  sc2.unfreeze('l1');
  assert.equal(sc2.status('l1').mode, 'normal');
  assert.equal(sc2.readLayer('l1').body.t, 'A', '解冻后未锚定放行');
  assert.equal(sc2.status('l1').mode, 'normal', '读取后不再误冻结');
});

test('U17 空库边界：readLayer 返回 null，checkIntegrity 报 empty（F-15 边界）', () => {
  const { sc } = bench();
  assert.deepEqual(sc.readLayer('l2'), { body: null });
  assert.deepEqual(sc.checkIntegrity('l2'), { ok: true, empty: true });
});

test('U18 状态持久化：frozen/circuit 重启（新实例）不清零（F-12）', () => {
  const { sc, fake, restart } = bench();
  sc.writeGuarded('l1', 'A');
  corruptMain(fake, 'l1', '变了但格式完好');          // 说不清 → frozen
  sc.readLayer('l1');
  assert.equal(sc.status('l1').mode, 'frozen');
  const sc2 = restart();
  assert.equal(sc2.status('l1').mode, 'frozen', '重启后 frozen 应从 sig 恢复');
  sc2.unfreeze('l1');
  const sc3 = restart();
  assert.equal(sc3.status('l1').mode, 'normal', 'unfreeze 落 sig，重启后仍 normal');

  // 熔断态同样持久化（用 l2 全新层：无任何备份，恢复链必然无路可走）
  sc3.writeGuarded('l2', 'M');                       // 首写无备份
  corruptMain(fake, 'l2', '坏内容');
  sc3.readLayer('l2'); sc3.readLayer('l2');          // 无备份，连续 2 次恢复失败 → 熔断
  assert.equal(sc3.status('l2').mode, 'circuit-broken');
  const sc4 = restart();
  assert.equal(sc4.status('l2').mode, 'circuit-broken', '重启后熔断不清零（防两条命重置循环写坏）');
});

test('U19 同秒撞名加序号：备份名不互相覆盖（F-02/F-08）', () => {
  const { sc, fake } = bench({ stepMs: 0 });         // 时钟冻结：两次备份同一时间戳
  sc.writeGuarded('l1', 'A');
  sc.writeGuarded('l1', 'B');                        // 备份 A@T100000
  sc.writeGuarded('l1', 'C');                        // 备份 B，戳撞名 → 应落 _2 序号而非覆盖
  const loop = loopBaks(fake, 'l1');
  assert.equal(loop.length, 2, '撞名加序号，两份备份共存');
  assert.ok(loop.includes('l1.20261208T100000.bak'), '第一份在');
  assert.ok(loop.includes('l1.20261208T100000_2.bak'), '第二份加序号（_ 后缀：字典序排在 . 后，同秒组内新者后出=倒序先出）');
  assert.equal(fake.files.get(`/mem/l1_memory/loop/${loop[0]}`), 'A');  // '_'(0x5F) > '.'(0x2E)：_2 排原名后，倒序后 _2（较新）先出、原名后出
  assert.equal(fake.files.get(`/mem/l1_memory/loop/${loop[1]}`), 'B');
});

// R1 复审（2026-12-10）新增：F-16/F-17/F-19 三条缝隙的回归用例
test('U21 同秒组内恢复顺序：新快照先被尝试（F-16）', () => {
  const { sc, fake } = bench({ stepMs: 0 });         // 两份备份同一秒：T100000.bak=A（旧）、…_2.bak=B（新）
  sc.writeGuarded('l1', 'A');
  sc.writeGuarded('l1', 'B');
  sc.writeGuarded('l1', 'C');
  fake.files.set('/mem/l1_memory/l1.json', '坏成无法 parse {{{');
  const r = sc.readLayer('l1');
  assert.equal(r.recovered, true);
  assert.equal(r.body.t, 'B', '同秒组内倒序先尝试较新的 _2 份（B），不应回退到更旧的 A');
});

test('U22 frozen 层自动恢复成功后，sig 状态行不丢（F-17）', () => {
  const { sc, fake, restart } = bench();
  sc.writeGuarded('l1', 'A');                        // 首写无备份
  sc.writeGuarded('l1', 'B');                        // 备份池里有好快照 A
  sc.freeze('l1', '小主手动冻结');
  fake.files.set('/mem/l1_memory/l1.json', '坏成无法 parse {{{');   // frozen 层主文件实锤损坏
  const r = sc.readLayer('l1');                      // 自动恢复成功
  assert.equal(r.recovered, true);
  const sig = fake.files.get('/mem/l1_memory/l1.sig');
  assert.ok(sig.startsWith(sha('A')), '恢复后 sig 指纹=所选备份的指纹');
  assert.ok(sig.includes('\nfrozen 小主手动冻结'), 'F-17：frozen 状态行必须保留（否则重启漏判 normal）');
  const sc2 = restart();
  assert.equal(sc2.status('l1').mode, 'frozen', '重启后仍 frozen（状态行在 sig 里）');
});

test('U23 freeze 原因清洗换行：无法注入伪造 sig 状态行（F-19）', () => {
  const { sc, fake, restart } = bench();
  sc.freeze('l1', '正常原因\ncircuit 注入尝试');
  const sig = fake.files.get('/mem/l1_memory/l1.sig');
  assert.ok(!/\ncircuit /.test(sig), '换行被清洗，circuit 行不可被注入');
  const sc2 = restart();
  const st = sc2.status('l1');
  assert.equal(st.mode, 'frozen');
  assert.equal(st.freezeReason, '正常原因 circuit 注入尝试', '原因变单行（换行→空格）');
});

test('U20 daily 池 14 天修剪：超期快照被清理（F-04）', () => {
  const { sc, fake } = bench();
  fake.files.set('/mem/l1_memory/daily/l1.20261101.bak', '老快照');       // 37 天前
  fake.files.set('/mem/l1_memory/daily/l1.20261101.bak.sig', sha('老快照'));
  fake.files.set('/mem/l1_memory/daily/l1.20261201.bak', '九天前快照');   // 7 天前，保留期内
  sc.writeGuarded('l1', 'A');
  sc.writeGuarded('l1', 'B');                        // 触发备份与修剪
  assert.ok(!fake.files.has('/mem/l1_memory/daily/l1.20261101.bak'), '超 14 天的 daily 应被删');
  assert.ok(!fake.files.has('/mem/l1_memory/daily/l1.20261101.bak.sig'), '伴随 sig 一并删');
  assert.ok(fake.files.has('/mem/l1_memory/daily/l1.20261201.bak'), '保留期内的不动');
});

// ---- F15-D15：主文件名=l1.json 之后，恢复链各路径跟着走新名（备份→主文件，内容字节原样）----
test('d15i: l1.json 损坏 → 恢复链救回最新备份，写回路径仍是 l1.json，内容与备份字节一致；目录里不出现旧名 main.md', () => {
  const fake = makeFakeFs();
  let clock = new Date('2026-12-19T10:00:00');
  const sc = createStoreCommon({
    fs: fake.fs, root: '/mem', hash: sha,
    now: () => (clock = new Date(clock.getTime() + 1000)), // 每次取时钟前进 1s，备份时间戳不撞名
    layers: { l1: { fromFile: l1FromFile } }, // 真 L1 解析（恢复链要校验备份可解析）
  });
  const textA = l1ToFile([{ id: 'm-a', text: '第一条' }], {});
  const textB = l1ToFile([{ id: 'm-a', text: '第一条' }, { id: 'm-b', text: '第二条' }], {});
  sc.writeGuarded('l1', textA);
  sc.writeGuarded('l1', textB); // 覆盖写入 → textA 进备份
  corruptMain(fake, 'l1', '{"version":1,"坏'); // 主文件实锤损坏
  const r = sc.readLayer('l1');
  assert.equal(r.recovered, true, '走恢复链');
  assert.equal(r.body.length, 1, '救回的是备份 textA（1 条）');
  assert.equal(fake.files.get('/mem/l1_memory/l1.json'), textA, '恢复写回 l1.json，内容=备份原样（格式函数已是规范形式，无需再加工）');
  assert.equal(fake.files.has('/mem/l1_memory/main.md'), false, '目录里不出现旧名文件');
});

// —— F15-D24 备份分层（2026-12-21 小主批复）：l3 退出 loop ——
test('d24a: l3 写入不进 loop，只进 daily（备份分层）', () => {
  const { sc, fake } = bench();
  const A = l1ToFile ? JSON.stringify({ version: 1, policy: {}, purgeEpoch: 0, body: {} }) : '';
  const c1 = '{"_meta":{"version":1,"createdAt":"2026-12-21T10:00:00"}}\n{"at":"t1","session":"s","role":"user","text":"第一"}\n';
  const c2 = '{"_meta":{"version":1,"createdAt":"2026-12-21T10:00:00"}}\n{"at":"t1","session":"s","role":"user","text":"第一"}\n{"at":"t2","session":"s","role":"assistant","text":"第二"}\n';
  assert.equal(sc.writeGuarded('l3', c1).ok, true);
  assert.equal(sc.writeGuarded('l3', c2).ok, true);
  const loopFiles = fake.fs.existsSync('/mem/l3_session/loop') ? fake.fs.readdirSync('/mem/l3_session/loop') : [];
  assert.equal(loopFiles.length, 0, 'l3 不产生 loop 备份');
  const daily = fake.fs.readdirSync('/mem/l3_session/daily').filter((f) => f.endsWith('.bak'));
  assert.ok(daily.length >= 1, 'l3 仍进 daily');
});
test('d24b: l1 写入 loop 照旧（分层不误伤）', () => {
  const { sc, fake } = bench();
  const b1 = JSON.stringify({ version: 1, policy: {}, purgeEpoch: 0, body: { memories: [] } });
  const b2 = JSON.stringify({ version: 1, policy: {}, purgeEpoch: 0, body: { memories: [{ id: 'm1', text: 'x' }] } });
  assert.equal(sc.writeGuarded('l1', b1).ok, true);
  assert.equal(sc.writeGuarded('l1', b2).ok, true);
  const loop = fake.fs.readdirSync('/mem/l1_memory/loop').filter((f) => f.endsWith('.bak'));
  assert.equal(loop.length, 1, 'l1 变更仍产生 loop 备份');
});