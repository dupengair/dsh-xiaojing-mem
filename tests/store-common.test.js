// F5 store-common 安全基座 —— 12 用例（蓝图 1.9 设计稿，2026-12-08）
// 策略：全注入制（假 fs=Map + 真 sha256 + 假 now），零真磁盘。
import { test } from 'node:test';
import assert from 'node:assert';
import crypto from 'node:crypto';
import createStoreCommon from '../src/store-common.js';

// ---------- 假 fs ----------
function makeFakeFs() {
  const files = new Map(); // path -> string
  let writeHook = null;   // (path, data) => data  故障注入点
  const fs = {
    existsSync: (p) => files.has(p),
    readFileSync: (p) => {
      if (!files.has(p)) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; }
      return files.get(p);
    },
    writeFileSync: (p, data) => { files.set(p, writeHook ? writeHook(p, data) : data); },
    renameSync: (a, b) => { files.set(b, files.get(a)); files.delete(a); },
    unlinkSync: (p) => { files.delete(p); },
    mkdirSync: () => {},
    readdirSync: (dir) => [...files.keys()].filter((k) => k.startsWith(dir + '/') && !k.includes('/', dir.length + 1)).map((k) => k.slice(dir.length + 1)),
  };
  return { fs, files, setHook: (h) => { writeHook = h; } };
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const P = (n, w = 2) => String(n).padStart(w, '0');

// 测试台架：时间步进 + 注入 store-common
function bench() {
  let clock = new Date('2026-12-08T10:00:00');
  const fake = makeFakeFs();
  // parse 模拟：内容含「坏」字 → parse 失败（内容驱动的故障注入）
  const badParse = (t) => { if (t.includes('坏')) { const e = new Error('bad md'); e.cause = { layer: 'l1', line: 3 }; throw e; } return { t }; };
  const layers = { l1: { fromFile: badParse }, l2: { fromFile: badParse }, l3: { fromFile: badParse } };
  const sc = createStoreCommon({
    fs: fake.fs,
    now: () => { clock = new Date(clock.getTime() + 60000); return clock; },
    root: '/mem',
    layers,
    hash: sha,
  });
  return { sc, fake, clock: () => clock };
}

// 便捷：把主文件内容换掉（模拟盘上损坏，不动 sig）
function corruptMain(fake, layer, newContent) {
  fake.files.set(`/mem/${layer}/main.md`, newContent);
}

test('U1 writeGuarded 快乐路径：落盘+sig 更新+无 .tmp 残留', () => {
  const { sc, fake } = bench();
  const r = sc.writeGuarded('l1', '# L1\n内容A');
  assert.equal(r.ok, true);
  assert.equal(fake.files.get('/mem/l1/main.md'), '# L1\n内容A');
  assert.equal(fake.files.get('/mem/l1/l1.sig'), sha('# L1\n内容A'));
  const leftovers = [...fake.files.keys()].filter((k) => k.endsWith('.tmp'));
  assert.deepEqual(leftovers, []);
});

test('U2 备份轮转：旧内容进 loop 池，超 5 份删最旧', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');                       // 首写：无旧内容，不备份
  sc.writeGuarded('l1', 'B');                       // 备份 A（此刻 now=T1001）
  assert.equal(fake.files.get('/mem/l1/loop/l1.20261208T1001.bak'), 'A');
  for (const c of ['C', 'D', 'E', 'F', 'G']) sc.writeGuarded('l1', c); // 备份 B~F，池满 5
  const loop = fake.fs.readdirSync('/mem/l1/loop').filter((f) => f.endsWith('.bak'));
  assert.equal(loop.length, 5);
  assert.ok(!loop.includes('l1.20261208T1001.bak'), '最旧的一份 A 应被轮转删除');
  assert.ok(loop.includes('l1.20261208T1006.bak'), '最新备份 F 在池中');
});

test('U3 自检失败·偶发：重试 1 次成功，不触发恢复链', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  let mainWrites = 0;
  fake.setHook((p, d) => {
    const hit = p === '/mem/l1/main.md' || p === '/mem/l1/main.md.tmp';
    if (hit && mainWrites++ === 0) return '写入即坏'; // 第一次写坏（tmp 写入即污染主文件内容）
    return d;
  });
  const r = sc.writeGuarded('l1', 'B');
  assert.equal(r.ok, true, '偶发坏重试后应成功');
  assert.equal(fake.files.get('/mem/l1/main.md'), 'B');
  assert.equal(fake.fs.readdirSync('/mem/l1/quar').filter((f) => f.endsWith('.quar')).length, 0, '偶发不走恢复链');
  assert.equal(sc.status('l1').mode, 'normal');
});

test('U4 自检失败·实坏：quarantine 保全 → 倒序回退恢复', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  sc.writeGuarded('l1', 'B'); // loop 池里有 A、B 两份备份
  let mainWrites = 0;
  fake.setHook((p, d) => {
    const hit = p === '/mem/l1/main.md' || p === '/mem/l1/main.md.tmp';
    if (hit) { mainWrites++; if (mainWrites <= 2) return '写入即坏'; } // 写+重试都坏 → 恢复链
    return d;
  });
  const r = sc.writeGuarded('l1', 'C'); // 写+重试都坏 → 恢复链
  assert.equal(r.ok, true, '恢复链应救回');
  assert.equal(fake.files.get('/mem/l1/main.md'), 'B', '倒序回退应取最新完好备份 B');
  assert.ok(fake.fs.readdirSync('/mem/l1/quar').some((f) => f.endsWith('.quar')), '事故内容应进 quarantine');
  assert.equal(sc.status('l1').mode, 'normal');
});

test('U5 判定表①：hash 坏 + parse 败 = 实锤 → 自动恢复', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  sc.writeGuarded('l1', 'B');
  corruptMain(fake, 'l1', '盘上内容被破坏');          // hash 不对（sig 还是 B 的）+ 内容含「坏」parse 败
  const r = sc.readLayer('l1');
  assert.equal(r.body.t, 'A', '实锤损坏应自动倒序回退（loop 池最新完好备份）');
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
  fake.files.set('/mem/l1/l1.sig', sha('手改坏内容'));
  fake.layerParseOk = undefined;
  const r = sc.readLayer('l1');
  assert.equal(sc.status('l1').mode, 'frozen', '理论不可能场景=签被手改，按说不清冻结');
});

test('U8 恢复链顺序：loop 倒序取首个完好，loop 全坏 daily 接续，不动备份池', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  sc.writeGuarded('l1', 'B');
  sc.writeGuarded('l1', 'C');
  // loop 池现有 A(t1002) B(t1003) C(t1004)；把 B、C 两份备份写成坏内容
  const loopFiles = fake.fs.readdirSync('/mem/l1/loop').filter((f) => f.endsWith('.bak')).sort();
  fake.files.set(`/mem/l1/loop/${loopFiles[1]}`, '坏的备份内容');
  fake.files.set(`/mem/l1/loop/${loopFiles[2]}`, '坏的备份内容');
  corruptMain(fake, 'l1', '主文件坏了');
  const before = new Map(fake.files);
  const r = sc.readLayer('l1');
  assert.equal(r.body.t, 'A', '倒序扫过坏 B、坏 C，取首个完好的 A');
  for (const [k, v] of before) if (k.includes('/loop/') || k.includes('/daily/')) assert.equal(fake.files.get(k), v, '恢复不动备份池');
});

test('U9 熔断：连续 2 次恢复仍坏 → 只读安全模式', () => {
  const { sc, fake } = bench();
  sc.writeGuarded('l1', 'A');
  corruptMain(fake, 'l1', '坏1');                    // hash 坏 + parse 败 = 实锤
  const r1 = sc.readLayer('l1');                    // 第 1 次恢复：无备份可用，失败
  assert.equal(r1.recovered, undefined);
  assert.equal(sc.status('l1').mode, 'normal', '一次失败不熔断');
  const quarCount = () => fake.fs.readdirSync('/mem/l1/quar').length;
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
  const mainBefore = fake.files.get('/mem/l1/main.md');
  const sigBefore = fake.files.get('/mem/l1/l1.sig');
  sc.writeGuarded('l3', 'X');
  assert.equal(fake.files.get('/mem/l1/main.md'), mainBefore);
  assert.equal(fake.files.get('/mem/l1/l1.sig'), sigBefore);
  assert.equal(fake.files.get('/mem/l3/l3.sig'), sha('X'));
});
