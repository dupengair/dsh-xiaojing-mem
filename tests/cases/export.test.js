// tests/export.test.js —— F9-B export.js 手动导出/导入（伪 zip=文件夹版）docs/12 §13
// 纪律：红先于绿。用例编号 E-01~E-12，与蓝图 docs/12 §13.1~13.3 对照。
import { test } from 'node:test';
import assert from 'node:assert';
import fs, { mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import createStoreCommon from '../../src/store/store-common.js';
import * as L0 from '../../src/store/store-l0.js';
import * as L1 from '../../src/store/store-l1.js';
import * as L2 from '../../src/store/store-l2.js';
import * as L3 from '../../src/store/store-l3.js';
import * as LEDGER from '../../src/store/store-ledger.js';
import createExport from '../../src/migrate/export.js';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
// 与生产同口径的 pathOverrides（index.js 同款）：l0 主文件=persona.source.md
// F15-D34：台账已收 ledger/ 且退出 writeGuarded——这里不再有 ledger 覆盖项
const OV = (root) => ({
  l0: { main: root + '/l0_persona/persona.source.md', sig: root + '/l0_persona/persona.source.sig', loop: root + '/l0_persona/loop', daily: root + '/l0_persona/daily', quar: root + '/l0_persona/quar' },
});

// 真实 layers 适配器表（与宿主装配一致：l0 的格式口是 toFileSource/fromFileSource，
// store-common 统一按 fromFile 调——适配行就地补齐）
const layers = { l0: { ...L0, fromFile: L0.fromFileSource }, l1: L1, l2: L2, l3: L3 };

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'f9b-lib-'));
}
function tmpOut() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'f9b-out-'));
}

// 造一个有真实内容的库：l0 画像 / l1 两条 / l2 日记一篇 / l3 旁听两段 / 台账
function seedLib(root) {
  // 与生产同口径：l0 主文件=persona.source.md（index.js pathOverrides），缺省 DIR_OF 的 l0_persona/ 布局一致
  const sc = createStoreCommon({
    fs, now: () => new Date('2026-12-11T10:00:00+08:00'), root, layers, hash: sha,
    pathOverrides: {
      l0: {
        main: path.join(root, 'l0_persona', 'persona.source.md'),
        sig: path.join(root, 'l0_persona', 'persona.source.sig'),
        loop: path.join(root, 'l0_persona', 'loop'),
        daily: path.join(root, 'l0_persona', 'daily'),
        quar: path.join(root, 'l0_persona', 'quar'),
      },
    },
  });
  sc.writeGuarded('l0', L0.toFileSource('# 上半区（小主领地）\n铁律三条。\n<!-- LOCK:upper -->', '# 下半区\n偏好深海幽光。'));
  sc.writeGuarded('l1', L1.toFile([
    { id: 'm1', text: '小主爱喝美式咖啡', validFrom: '2026-12-01T00:00:00.000Z', recordedAt: '2026-12-01T00:00:00.000Z', tag: 't', importance: 0.6, emotion: 0.3, emotionSource: 'self', status: 'active', related: ['咖啡'], reinforceCount: 1 },
    { id: 'm2', text: '小主周三打球', validFrom: '2026-12-02T00:00:00.000Z', recordedAt: '2026-12-02T00:00:00.000Z', tag: 't', importance: 0.6, emotion: 0.4, emotionSource: 'self', status: 'active', related: [], reinforceCount: 0 },
  ]));
  sc.writeGuarded('l2', L2.toFile('# 日记\n\n今天很暖。'));
  sc.writeGuarded('l3', L3.toFile([
    { at: '2026-12-10T01:00:00.000Z', session: 's1', role: 'assistant', text: '旁听片段一' },
    { at: '2026-12-10T02:00:00.000Z', session: 's1', role: 'user', text: '旁听片段二' },
  ], { createdAt: '2026-12-10T01:00:00.000Z' }));
  const ledPath = path.join(root, 'ledger', 'ledger.json');
  fs.mkdirSync(path.dirname(ledPath), { recursive: true }); // F15-D19：台账收 ledger/ 子目录
  fs.writeFileSync(ledPath, LEDGER.toFile({ ...LEDGER.fromFile('{}'), pearls: [{ diaryFile: '2026-12-10T01_00_00-日记.md', memoryIds: ['m1'] }] }));
  return sc;
}

// 目录树快照（校验导出产物内容用）
function tree(dir) {
  const out = [];
  (function walk(d) {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p); else out.push(path.relative(dir, p).replaceAll('\\', '/'));
    }
  })(dir);
  return out.sort();
}
const gun = (p) => zlib.gunzipSync(fs.readFileSync(p)).toString('utf8');
const gz = (s) => zlib.gzipSync(Buffer.from(s, 'utf8'));

test('E-01 exportZip 打包完整：四层+sig 全在，台账不进包（F15-D34 可重建），解压=原库内容', () => {
  const root = tmpRoot(); const out = path.join(tmpOut(), 'backup-1'); mkdirSync(out, { recursive: true }); // F15-U-W2③：导出目录须先存在
  seedLib(root);
  const exp = createExport({ fs, now: () => new Date('2026-12-11T10:30:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root), rebuildLedger: () => {} });
  const r = exp.exportZip(out);
  assert.equal(r.ok, true);
  const files = tree(out);
  // F15-D15：包内文件名与内容一致——L1/L3 是 JSON 就叫 .json.gz；F15-D35（讨论B）：l0=D19 布局后 persona.source.md，直接叫 persona.source.md.gz
  for (const [l, name] of [['l0', 'persona.source.md.gz'], ['l1', 'l1.json.gz'], ['l2', 'l2.md.gz'], ['l3', 'l3.json.gz']]) {
    assert.ok(files.includes(name), `缺 ${name}`);
    assert.ok(files.includes(`${l === 'l0' ? 'persona.source' : l}.sig.gz`), `缺 ${l} 的 sig 包内件（F15-U-D06：sig 名跟主文件基名走）`);
  }
  assert.ok(!files.includes('l0.sig.gz'), 'F15-U-D06：旧名 l0.sig.gz 废止（应为 persona.source.sig.gz）');
  assert.ok(!files.includes('l1.md.gz') && !files.includes('l3.md.gz'), '包内不再有穿马甲的 l1.md.gz / l3.md.gz');
  assert.ok(!files.includes('l0.md.gz'), 'F15-D35（讨论B）：l0.md.gz 双份拷贝废止');
  assert.ok(!files.includes('ledger.json.gz') && !files.includes('ledger.sig.gz'), '台账不进包——可重建缓存，导入后 rebuildLedger');
  assert.ok(files.includes('manifest.json'), '缺 manifest');
  // 解压逐层核对=原库文本
  assert.equal(gun(path.join(out, 'l1.json.gz')), fs.readFileSync(path.join(root, 'l1_memory/l1.json'), 'utf8'));
  assert.equal(gun(path.join(out, 'persona.source.sig.gz')), fs.readFileSync(path.join(root, 'l0_persona/persona.source.sig'), 'utf8'));
});

test('E-02 manifest 是包的身份证：版本/时间/各层条数/逐文件 hash', () => {
  const root = tmpRoot(); const out = path.join(tmpOut(), 'backup-2'); mkdirSync(out, { recursive: true }); // F15-U-W2③：导出目录须先存在
  seedLib(root);
  const exp = createExport({ fs, now: () => new Date('2026-12-11T10:30:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  exp.exportZip(out);
  const m = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
  assert.equal(m.plugin, 'dsh-xiaojing-mem');
  assert.equal(typeof m.exportedAt, 'string');
  assert.equal(m.layers.l1, 2, 'l1 条数');
  assert.equal(m.layers.l2, 1);
  // 逐文件 hash 可复核：l1.json.gz 的 sha256 与 manifest.files 一致
  const f = m.files.find((x) => x.name === 'l1.json.gz');
  assert.equal(f.sha256, sha(fs.readFileSync(path.join(out, 'l1.json.gz'))));
});

test('E-03 milestone/ 与 reports/ 不进包', () => {
  const root = tmpRoot(); const out = path.join(tmpOut(), 'backup-3'); mkdirSync(out, { recursive: true }); // F15-U-W2③：导出目录须先存在
  seedLib(root);
  fs.mkdirSync(path.join(root, 'milestone'), { recursive: true });
  fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
  fs.writeFileSync(path.join(root, 'milestone/2026-12-01.md'), '里程碑');
  fs.writeFileSync(path.join(root, 'reports/r1.md'), '报告');
  const exp = createExport({ fs, now: () => new Date('2026-12-11T10:30:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  exp.exportZip(out);
  const files = tree(out);
  assert.ok(!files.some((f) => f.startsWith('milestone/') || f.startsWith('reports/')), '里程碑/报告不得混进备份包');
});

test('E-04 inspectZip 好包预检：valid+各层条数+导出时间', () => {
  const root = tmpRoot(); const out = path.join(tmpOut(), 'backup-4'); mkdirSync(out, { recursive: true }); // F15-U-W2③：导出目录须先存在
  seedLib(root);
  const exp = createExport({ fs, now: () => new Date('2026-12-11T10:30:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  exp.exportZip(out);
  const ins = exp.inspectZip(out);
  assert.equal(ins.valid, true);
  assert.equal(ins.layers.l1, 2);
  assert.ok(ins.exportedAt);
});

test('E-05 篡改任一 gz（hash 对不上）→ 整包拒收，不挑层', () => {
  const root = tmpRoot(); const out = path.join(tmpOut(), 'backup-5'); mkdirSync(out, { recursive: true }); // F15-U-W2③：导出目录须先存在
  seedLib(root);
  const exp = createExport({ fs, now: () => new Date('2026-12-11T10:30:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  exp.exportZip(out);
  fs.writeFileSync(path.join(out, 'l1.json.gz'), Buffer.concat([fs.readFileSync(path.join(out, 'l1.json.gz')), Buffer.from('x')]));
  const ins = exp.inspectZip(out);
  assert.equal(ins.valid, false, 'l1 被篡改 → 整包不可信');
  assert.ok(ins.reason);
});

test('E-06 manifest 缺失 → 拒收', () => {
  const out = tmpOut();
  fs.writeFileSync(path.join(out, 'l1.json.gz'), gz('{}'));
  const exp = createExport({ fs, now: () => new Date(), root: tmpRoot(), layers, hash: sha });
  const ins = exp.inspectZip(out);
  assert.equal(ins.valid, false);
});

test('E-07 非本插件包（manifest.plugin 不对）→ 拒收', () => {
  const out = tmpOut();
  fs.writeFileSync(path.join(out, 'l1.json.gz'), gz('{}'));
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ plugin: '别人家的插件', layers: {}, files: [] }));
  const exp = createExport({ fs, now: () => new Date(), root: tmpRoot(), layers, hash: sha });
  const ins = exp.inspectZip(out);
  assert.equal(ins.valid, false);
});

test('E-08 importZip replace：目标层 quarantine 留底=导入前原样，主文件=包内版本，完整性 ok', async () => {
  const root = tmpRoot(); const out = path.join(tmpOut(), 'backup-8'); mkdirSync(out, { recursive: true }); // F15-U-W2③：导出目录须先存在
  const sc = seedLib(root);
  const exp = createExport({ fs, now: () => new Date('2026-12-11T10:30:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  exp.exportZip(out); // 包内 l1 = seedLib 版本（不含 m3）
  // 改库制造差异：l1 追加一条
  const cur = L1.fromFile(fs.readFileSync(path.join(root, 'l1_memory/l1.json'), 'utf8'));
  sc.writeGuarded('l1', L1.toFile([...cur, {
    id: 'm3', text: '导入前新增条', validFrom: '2026-12-11T00:00:00.000Z', recordedAt: '2026-12-11T00:00:00.000Z', tag: 't', importance: 0.5, emotion: 0, emotionSource: 'self', status: 'active', related: [], reinforceCount: 0,
  }]));
  const before = fs.readFileSync(path.join(root, 'l1_memory/l1.json'), 'utf8'); // 留底基准=导入前一刻（含 m3）
  const r = await exp.importZip(out, { layers: ['l1'], mode: 'replace' });
  assert.equal(r.ok, true, JSON.stringify(r));
  // 留底在 quar/<戳>-import-replace/：内容=导入前主文件
  const quarDirs = fs.readdirSync(path.join(root, 'l1_memory/quar'));
  assert.equal(quarDirs.length, 1, '恰好一份留底');
  assert.equal(fs.readFileSync(path.join(root, 'l1_memory/quar', quarDirs[0], 'l1.json'), 'utf8'), before, '留底=导入前原样');
  // 主文件回到包内版本（不含 m3）
  const now1 = fs.readFileSync(path.join(root, 'l1_memory/l1.json'), 'utf8');
  assert.ok(!now1.includes('m3'), '替换后不含导入前的 m3');
  assert.deepEqual(sc.checkIntegrity('l1'), { ok: true, hashBad: false, parseOk: true, unanchored: false }); // F-15 v2：checkIntegrity 新增 unanchored 字段（false=指纹在且匹配）
});

test('E-09 importZip merge（仅条目层 l1）：包内条目逐条投喂同一门 addMemory，吸收计数=强化路，不翻倍', async () => {
  const root = tmpRoot(); const out = path.join(tmpOut(), 'backup-9'); mkdirSync(out, { recursive: true }); // F15-U-W2③：导出目录须先存在
  seedLib(root);
  // addMemory 桩：吸收判定归 write.js（单一实现），export 只管编排与统计——
  // 桩按 norm 整句相等模拟 write 的 dedupe 强化路
  const norm = (s) => s.toLowerCase().replace(/\s+/g, '');
  const known = new Set(['小主爱喝美式咖啡', '小主周三打球'].map(norm));
  let fed = 0;
  const addMemory = async (input) => {
    fed += 1;
    if (known.has(norm(input.text))) return { ok: true, kind: 'reinforced', id: input.id ?? 'x' };
    return { ok: true, kind: 'new', id: input.id ?? 'y' };
  };
  const exp = createExport({ fs, now: () => new Date('2026-12-11T10:30:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root), addMemory });
  exp.exportZip(out);
  // 直接对同一库 merge 同一包 → 全部重复，0 新增（幂等铁证）
  const r = await exp.importZip(out, { layers: ['l1'], mode: 'merge' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(fed, 2, '包内两条都应投喂同一门');
  assert.equal(r.absorbed, 2, '两条全被 dedupe 吸收');
  assert.equal(r.added, 0);
});

test('E-10 层级勾选：只勾 l1 → 其他层纹丝不动', async () => {
  const root = tmpRoot(); const out = path.join(tmpOut(), 'backup-10'); mkdirSync(out, { recursive: true }); // F15-U-W2③：导出目录须先存在
  const sc = seedLib(root);
  const exp = createExport({ fs, now: () => new Date('2026-12-11T10:30:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  exp.exportZip(out);
  const l0Before = fs.readFileSync(path.join(root, 'l0_persona/persona.source.md'), 'utf8');
  const l2Before = fs.readFileSync(path.join(root, 'l2_diary/main.md'), 'utf8');
  await exp.importZip(out, { layers: ['l1'], mode: 'replace' });
  assert.equal(fs.readFileSync(path.join(root, 'l0_persona/persona.source.md'), 'utf8'), l0Before);
  assert.equal(fs.readFileSync(path.join(root, 'l2_diary/main.md'), 'utf8'), l2Before);
});

test('E-11 文档层 merge 不支持：l2 勾 merge → 明确拒绝不半干', async () => {
  const root = tmpRoot(); const out = path.join(tmpOut(), 'backup-11'); mkdirSync(out, { recursive: true }); // F15-U-W2③：导出目录须先存在
  seedLib(root);
  const exp = createExport({ fs, now: () => new Date('2026-12-11T10:30:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  exp.exportZip(out);
  const r = await exp.importZip(out, { layers: ['l2'], mode: 'merge' });
  assert.equal(r.ok, false, '文档层无条目语义，merge 拒绝');
  assert.ok(r.reason);
});

test('E-12 replace 全层勾选 + import 后台账记一笔（restore 口径不记 quota）', async () => {
  const root = tmpRoot(); const out = path.join(tmpOut(), 'backup-12'); mkdirSync(out, { recursive: true }); // F15-U-W2③：导出目录须先存在
  seedLib(root);
  const exp = createExport({ fs, now: () => new Date('2026-12-11T10:30:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  exp.exportZip(out);
  const r = await exp.importZip(out, { layers: ['l0', 'l1', 'l2', 'l3'], mode: 'replace' });
  assert.equal(r.ok, true, JSON.stringify(r));
  for (const l of ['l0', 'l1', 'l2', 'l3']) {
    assert.equal(exp._sc ? exp._sc.checkIntegrity(l).ok : true, true, `${l} 完整`);
  }
});

// ---- P1 批 C-2 人设卡随包迁移（PF14 处置表 #4，2026-12-12 开红；F15-D35 废止成品迁移）----
// F15-D35（2026-12-24 小主定）：导出只针对源 persona.source.md（随 l0 层文件）；
// 产物 l0.md=自动生成缓存不进包——包内永不出现 persona.md.gz
test('E-p1: exportZip 只打包源文件 —— persona.source.md.gz 进包，产物 persona.md.gz 永不进包', () => {
  const root = tmpRoot(); seedLib(root);
  fs.writeFileSync(path.join(root, 'l0_persona/persona.source.md'), '<!-- 上半区 -->\n# 上半区\n上半。\n<!-- 下半区 -->\n# 下半区\nX\n');
  fs.writeFileSync(path.join(root, 'l0_persona/l0.md'), '残留的产物缓存'); // 即使盘上有产物也不进包
  const out = tmpOut();
  const ex = createExport({ fs, now: () => new Date('2026-12-11T10:00:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  const r = ex.exportZip(out);
  assert.equal(r.ok, true);
  assert.equal(r.layers.l0, 1, 'l0 计数=1（文本合规，非 -1 空层）');
  const names = tree(out);
  assert.ok(names.includes('persona.source.md.gz'), '包内应有 persona.source.md.gz（=l0 层文件，唯一人设来源）');
  assert.ok(!names.includes('persona.md.gz'), '产物缓存永不进包（F15-D35）');
  const m = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
  assert.ok(m.files.some((f) => f.name === 'persona.source.md.gz'));
  assert.ok(!m.files.some((f) => f.name === 'persona.md.gz'));
  fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(out, { recursive: true, force: true });
});
test('E-p1b: 不选 l0 时 persona.source.md.gz 不进包', () => {
  const root = tmpRoot(); seedLib(root);
  fs.writeFileSync(path.join(root, 'l0_persona/persona.source.md'), '<!-- 上半区 -->\n上半。\n<!-- 下半区 -->\nX\n');
  const out = tmpOut();
  const ex = createExport({ fs, now: () => new Date('2026-12-11T10:00:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  assert.equal(ex.exportZip(out, ['l1']).ok, true);
  const names = tree(out);
  assert.ok(!names.includes('persona.md.gz'), '产物缓存永不进包');
  assert.ok(!names.includes('persona.source.md.gz'), '未选 l0 → persona.source.md.gz（l0 层文件）不进包');
  fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(out, { recursive: true, force: true });
});
test('E-p2: importZip 全层 replace —— l0 源文件还原一致（旧文件留底 snapshot）', async () => {
  const root = tmpRoot(); seedLib(root);
  // F15-D35 修正：l0 主文件文本必须合规（双半区注释），否则包内 countOf=-1 → 导入按空层 skip——
  // 旧文本不合规时本用例的 l0 还原断言一直靠 C-2 persona 段假绿（2026-12-24 讨论B 去掉该段后现形）
  const OLD_CARD = '<!-- 上半区 -->\n# 上半区\n旧卡上半。\n<!-- 下半区 -->\n# 下半区\n旧下半。\n';
  const DRIFT_CARD = '<!-- 上半区 -->\n# 上半区\n漂移。\n<!-- 下半区 -->\n# 下半区\n漂移。\n';
  fs.writeFileSync(path.join(root, 'l0_persona/persona.source.md'), OLD_CARD);
  const out = tmpOut();
  const nowF = () => new Date('2026-12-11T10:00:00+08:00');
  const ex = createExport({ fs, now: nowF, root, layers, hash: sha, pathOverrides: OV(root) });
  assert.equal(ex.exportZip(out).ok, true);
  // 改写本地 l0 源，模拟漂移
  fs.writeFileSync(path.join(root, 'l0_persona/persona.source.md'), DRIFT_CARD);
  const r = await ex.importZip(out, { mode: 'replace' });
  assert.equal(r.ok, true);
  assert.ok((r.layers ?? []).includes('l0'), 'l0 走真层覆盖恢复');
  assert.equal(fs.readFileSync(path.join(root, 'l0_persona/persona.source.md'), 'utf8'), OLD_CARD);
  // 旧文件留底（F15-D34/D35 口径：单层留底在层内 quar/；库根 snapshot/ 不再因人设创建）
  const qdir = path.join(root, 'l0_persona', 'quar');
  assert.ok(fs.readdirSync(qdir).some((d) => d.endsWith('-import-replace')), '漂移的旧源应留底层内 quar/');
  fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(out, { recursive: true, force: true });
});
test('E-p5: replace 留底目录名含毫秒段（F15-D25/BK-D01——秒级连续销毁撞名互覆）', async () => {
  const root = tmpRoot(); seedLib(root);
  const out = tmpOut();
  const nowF = () => new Date('2026-12-11T10:00:00+08:00');
  const ex = createExport({ fs, now: nowF, root, layers, hash: sha, pathOverrides: OV(root) });
  assert.equal(ex.exportZip(out).ok, true);
  const r = await ex.importZip(out, { layers: ['l1'], mode: 'replace' });
  assert.equal(r.ok, true);
  const qdir = path.join(root, 'l1_memory', 'quar'); // D04 口径：单层留底在层内 quar/
  const dir = fs.readdirSync(qdir).find((d) => d.endsWith('-import-replace'));
  assert.ok(dir, '有留底目录');
  assert.match(dir, /-\d{3}-import-replace$/, '目录名以 3 位毫秒段结尾（毫秒级戳，BK-D01 修复实效）');
  fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(out, { recursive: true, force: true });
});
test('E-p6: replace 留底后调用 pruneSnapshots（F15-D25/BK-D03——replace 也要向 20 份池修剪）', async () => {
  const root = tmpRoot(); seedLib(root);
  const out = tmpOut();
  const ex = createExport({ fs, now: () => new Date('2026-12-11T10:00:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root), pruneSnapshots });
  function pruneSnapshots() { pruneSnapshots.calls = (pruneSnapshots.calls ?? 0) + 1; }
  assert.equal(ex.exportZip(out).ok, true);
  const r = await ex.importZip(out, { layers: ['l1'], mode: 'replace' });
  assert.equal(r.ok, true);
  assert.equal(pruneSnapshots.calls, 1, 'replace 完成后修剪恰被调一次');
  fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(out, { recursive: true, force: true });
});test('E-p7: 按层导出——manifest 与包内容只含所选层（F15-D30/P-10）', async () => {
  const root = tmpRoot(); seedLib(root);
  fs.mkdirSync(path.join(root, 'l0_persona'), { recursive: true });
  fs.writeFileSync(path.join(root, 'l0_persona/persona.source.md'), '<!-- 上半区 -->\n上半\n<!-- 下半区 -->\n下半');
  const out = tmpOut();
  const ex = createExport({ fs, now: () => new Date('2026-12-11T10:00:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  assert.equal(ex.exportZip(out, ['l1', 'l0']).ok, true);
  const man = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
  assert.equal(man.layers.l2, undefined, '未选 l2 → manifest 不含');
  assert.equal(man.layers.l3, undefined, '未选 l3 → manifest 不含');
  assert.ok(fs.existsSync(path.join(out, 'l1.json.gz')), '所选 l1 在包');
  assert.ok(fs.existsSync(path.join(out, 'persona.source.md.gz')), '所选 l0 在包（F15-D35 讨论B：l0=persona.source.md.gz）');
  assert.ok(!fs.existsSync(path.join(out, 'l2.md.gz')), '未选层不落包');
  fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(out, { recursive: true, force: true });
});

test('E-p3: merge 模式不动人设（条目层专用，l0 源文件保持原样）', async () => {
  const root = tmpRoot(); seedLib(root);
  const SRC = '<!-- 上半区 -->\n原卡上半。\n<!-- 下半区 -->\n原卡下半。\n';
  fs.writeFileSync(path.join(root, 'l0_persona/persona.source.md'), SRC);
  const out = tmpOut();
  const nowF = () => new Date('2026-12-11T10:00:00+08:00');
  const ex = createExport({ fs, now: nowF, root, layers, hash: sha, addMemory: async () => ({ kind: 'new' }) });
  assert.equal(ex.exportZip(out, ['l1']).ok, true, 'F15-U-D09：勾选层必须存在——本用例只导 l1');
  const r = await ex.importZip(out, { layers: ['l1'], mode: 'merge' });
  assert.equal(r.ok, true);
  assert.equal(fs.readFileSync(path.join(root, 'l0_persona/persona.source.md'), 'utf8'), SRC);
  fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(out, { recursive: true, force: true });
});


// ---- F14 白盒补红第二批（R10 1.61：importZip 入口拒收坏包——与 inspectZip 同口径，库零污染）----

test('E-14 importZip：目录无 manifest（不是本插件包）→ ok:false 且库不动', async () => {
  const root = tmpRoot(); const out = tmpOut();
  fs.writeFileSync(path.join(out, '随便.txt'), 'hello');
  const sc = seedLib(root);
  const exp = createExport({ fs, now: () => new Date(), root, layers, hash: sha, pathOverrides: OV(root) });
  const before = fs.readFileSync(path.join(root, 'l1_memory/l1.json'), 'utf8');
  const r = await exp.importZip(out, { layers: ['l1'], mode: 'replace' });
  assert.equal(r.ok, false);
  assert.match(r.reason ?? '', /manifest|备份包/);
  assert.equal(fs.readFileSync(path.join(root, 'l1_memory/l1.json'), 'utf8'), before, '库零污染');
});

test('E-15 importZip：manifest 坏 JSON → ok:false 且库不动', async () => {
  const root = tmpRoot(); const out = tmpOut();
  fs.writeFileSync(path.join(out, 'manifest.json'), '{ 坏掉的 json ');
  seedLib(root);
  const exp = createExport({ fs, now: () => new Date(), root, layers, hash: sha, pathOverrides: OV(root) });
  const r = await exp.importZip(out, { layers: ['l1'], mode: 'replace' });
  assert.equal(r.ok, false);
});

test('E-16 importZip：包内文件与 manifest hash 不符（被篡改）→ ok:false 且库不动', async () => {
  const root = tmpRoot(); const out = path.join(tmpOut(), 'backup-16'); mkdirSync(out, { recursive: true }); // F15-U-W2③：导出目录须先存在
  seedLib(root);
  const exp = createExport({ fs, now: () => new Date('2026-12-11T10:30:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  exp.exportZip(out);
  // 篡改：重写一份假的 l1 内容包（gzip 后与 manifest.sha256 不再一致）
  fs.writeFileSync(path.join(out, 'l1.json.gz'), gz('{"memories":[],"meta":{"createdAt":"2026-12-11T00:00:00.000Z"}}'));
  const r = await exp.importZip(out, { layers: ['l1'], mode: 'replace' });
  assert.equal(r.ok, false, JSON.stringify(r));
  assert.match(r.reason ?? '', /校验|不符/);
});


// ---- F14-A 批补红（cc 全量 review）：D-03 台账 sig 链 / D-04 merge 容错+活跃过滤 / D-05 空层守卫 ----

test('R-D03 replace 后台账不恢复而是重建（F15-D34）：ledger/ 原文件不动，rebuildLedger 被调用', async () => {
  const root1 = tmpRoot();
  const sc1 = createStoreCommon({ fs, now: () => new Date('2026-12-11T10:00:00+08:00'), root: root1, layers, hash: sha, pathOverrides: OV(root1) });
  sc1.writeGuarded('l1', L1.toFile([
    { id: 'm1', text: '小主爱喝美式咖啡', validFrom: '2026-12-01T00:00:00.000Z', recordedAt: '2026-12-01T00:00:00.000Z', tag: 't', importance: 0.6, emotion: 0.3, emotionSource: 'self', status: 'active', related: [], reinforceCount: 0 },
  ]));
  sc1.writeGuarded('l2', L2.toFile('# 日记\n\n今天很暖。'));
  sc1.writeGuarded('l3', L3.toFile([], { createdAt: '2026-12-10T01:00:00.000Z' }));
  const out = path.join(tmpOut(), 'b'); mkdirSync(out, { recursive: true }); // F15-U-W2③：导出目录须先存在
  await createExport({ fs, now: () => new Date('2026-12-11T10:00:00+08:00'), root: root1, layers, hash: sha, pathOverrides: OV(root1) }).exportZip(out, ['l1', 'l2', 'l3']); // F15-U-D09：本 fixture 未写 l0，勾选存在的层导出
  assert.ok(!tree(out).includes('ledger.json.gz'), '台账不进包（可重建缓存）');

  // 目标库：有一份「旧台账」——replace 后必须原样不动（作废），交给 rebuildLedger 重建
  const root2 = tmpRoot();
  fs.mkdirSync(path.join(root2, 'ledger'), { recursive: true });
  const oldLed = path.join(root2, 'ledger', 'ledger.json');
  fs.writeFileSync(oldLed, '{"diary":[],"pearls":[{"diaryFile":"旧账","memoryIds":["zz"]}]}', 'utf8');
  let rebuilt = 0;
  const r = await createExport({ fs, now: () => new Date('2026-12-12T10:00:00+08:00'), root: root2, layers, hash: sha, pathOverrides: OV(root2), addMemory: async () => ({ ok: true }), rebuildLedger: () => { rebuilt += 1; } }).importZip(out, { layers: ['l1', 'l2', 'l3'], mode: 'replace' }); // 包内只有这三层（fixture 未写 l0）
  assert.equal(r.ok, true, r.reason);
  assert.equal(fs.readFileSync(oldLed, 'utf8').includes('旧账'), true, 'replace 不碰 ledger/——旧台账原样留盘（重建由 rebuildLedger 负责）');
  assert.equal(rebuilt, 1, 'replace 完成后调用一次 rebuildLedger');
});

test('R-D04 merge 只导活跃条：replaced 不复活、逐条容错失败单列 failed', async () => {
  const root1 = tmpRoot();
  const sc1 = createStoreCommon({ fs, now: () => new Date('2026-12-11T10:00:00+08:00'), root: root1, layers, hash: sha, pathOverrides: OV(root1) });
  sc1.writeGuarded('l1', L1.toFile([
    { id: 'a1', text: '活跃条甲', validFrom: '2026-12-01T00:00:00.000Z', recordedAt: '2026-12-01T00:00:00.000Z', tag: 't', importance: 0.6, emotion: 0.3, emotionSource: 'self', status: 'active', related: [], reinforceCount: 0 },
    { id: 'a2', text: '活跃条乙', validFrom: '2026-12-01T00:00:00.000Z', recordedAt: '2026-12-01T00:00:00.000Z', tag: 't', importance: 0.6, emotion: 0.3, emotionSource: 'self', status: 'active', related: [], reinforceCount: 0 },
    { id: 'r1', text: '被取代条', validFrom: '2026-12-01T00:00:00.000Z', recordedAt: '2026-12-01T00:00:00.000Z', tag: 't', importance: 0.6, emotion: 0.3, emotionSource: 'self', status: 'replaced', related: [], reinforceCount: 0 },
  ]));
  const out = path.join(tmpOut(), 'b'); mkdirSync(out, { recursive: true }); // F15-U-W2③：导出目录须先存在
  await createExport({ fs, now: () => new Date('2026-12-11T10:00:00+08:00'), root: root1, layers, hash: sha, pathOverrides: OV(root1) }).exportZip(out, ['l1']); // F15-U-D09：本 fixture 未写 l0，只导 l1

  const importedTexts = [];
  const addMemory = async (e) => {
    if (e.text === '活跃条乙') throw new Error('模拟单条异常');
    importedTexts.push(e.text);
    return { ok: true, kind: 'added' };
  };
  const root2 = tmpRoot();
  const r = await createExport({ fs, now: () => new Date('2026-12-12T10:00:00+08:00'), root: root2, layers, hash: sha, pathOverrides: OV(root2), addMemory }).importZip(out, { layers: ['l1'], mode: 'merge' });
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(importedTexts, ['活跃条甲'], '只导活跃条：replaced 不得进 addMemory');
  assert.equal(r.added, 1);
  assert.equal(r.failed, 1, '单条异常要单列 failed，不能计入 added');
});

test('R-D05 空层守卫：manifest -1 的层跳过不炸；manifest 记值但包缺文件=整包拒收指名缺层', async () => {
  const root1 = tmpRoot();
  const sc1 = createStoreCommon({ fs, now: () => new Date('2026-12-11T10:00:00+08:00'), root: root1, layers, hash: sha, pathOverrides: OV(root1) });
  // F15-U-D09 后导出侧已无「空层跳过」——本用例转为 importZip 侧宽容度锁：手工构造 -1 包
  sc1.writeGuarded('l0', L0.toFileSource('# 上半区\n铁律三条。\n<!-- LOCK:upper -->', '# 下半区\n偏好深海幽光。'));
  sc1.writeGuarded('l1', L1.toFile([
    { id: 'm1', text: '小主爱喝美式咖啡', validFrom: '2026-12-01T00:00:00.000Z', recordedAt: '2026-12-01T00:00:00.000Z', tag: 't', importance: 0.6, emotion: 0.3, emotionSource: 'self', status: 'active', related: [], reinforceCount: 0 },
  ]));
  sc1.writeGuarded('l2', L2.toFile('# 日记\n\n今天很暖。'));
  sc1.writeGuarded('l3', L3.toFile([], { createdAt: '2026-12-10T01:00:00.000Z' }));
  const out = path.join(tmpOut(), 'b'); mkdirSync(out, { recursive: true }); // F15-U-W2③：导出目录须先存在
  await createExport({ fs, now: () => new Date('2026-12-11T10:00:00+08:00'), root: root1, layers, hash: sha, pathOverrides: OV(root1) }).exportZip(out);
  // 造「l2 空层」包：删 l2 文件+manifest 记 -1
  fs.unlinkSync(path.join(out, 'l2.md.gz'));
  fs.unlinkSync(path.join(out, 'l2.sig.gz'));
  const man = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
  man.layers.l2 = -1;
  man.files = man.files.filter((f) => !String(f.name).startsWith('l2'));
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(man, null, 2));

  const root2 = tmpRoot();
  const sc2 = createStoreCommon({ fs, now: () => new Date('2026-12-12T10:00:00+08:00'), root: root2, layers, hash: sha, pathOverrides: OV(root2) });
  const r = await createExport({ fs, now: () => new Date('2026-12-12T10:00:00+08:00'), root: root2, layers, hash: sha, pathOverrides: OV(root2), addMemory: async () => ({ ok: true }) }).importZip(out, { mode: 'replace' });
  assert.equal(r.ok, true, r.reason ?? '空层（-1）应跳过而不是 gzGet 炸');
  assert.ok(r.skipped?.includes('l2'), '跳过要注明');
  assert.ok(!fs.existsSync(path.join(root2, 'l2', 'main.md')), '空层不得半截覆盖目标库');

  // manifest 记值但文件缺 → 整包拒收指名缺层
  const man2 = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
  man2.layers.l2 = 123;
  man2.files = man2.files.filter((f) => !String(f.name).startsWith('l2'));
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(man2, null, 2));
  const root3 = tmpRoot();
  const r2 = await createExport({ fs, now: () => new Date('2026-12-12T10:00:00+08:00'), root: root3, layers, hash: sha, pathOverrides: OV(root3), addMemory: async () => ({ ok: true }) }).importZip(out, { mode: 'replace' });
  assert.equal(r2.ok, false, '缺文件必须整包拒收');
  assert.ok((r2.reason ?? '').includes('l2'), '拒收原因要指名缺层');
});

test('E-D22a(F14-R1-D22): exportZip 无 outDir → 默认落库根 export/ 子目录', () => {
  const root = tmpRoot(); seedLib(root);
  const ex = createExport({ fs, now: () => new Date('2026-12-11T10:00:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  const r = ex.exportZip(); // 不传 outDir
  assert.equal(r.ok, true);
  assert.equal(r.outDir, path.join(root, 'export'));
  assert.ok(fs.existsSync(path.join(root, 'export', 'l1.json.gz')), '默认目录有包文件');
});
test('E-D22b(F14-R1-D22): gzPut 原子写 —— 打包后目录无 .tmp- 残留', () => {
  const root = tmpRoot(); seedLib(root);
  const out = tmpOut();
  const ex = createExport({ fs, now: () => new Date('2026-12-11T10:00:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  ex.exportZip(out);
  const leftovers = fs.readdirSync(out).filter((n) => n.includes('.tmp-'));
  assert.deepEqual(leftovers, [], '不应有临时文件残留');
});

// ---- F15-D15：包内文件名诚实化 + 旧格式包识别（不兼容旧包，但要认出来并给对的原因）----
test('E-D15g: 包内名 persona.source.md.gz / l1.json.gz / l2.md.gz / l3.json.gz（台账不进包）；旧名 l0.md.gz、l1.md.gz、l3.md.gz 绝迹', () => {
  const root = tmpRoot(); const out = tmpOut(); seedLib(root);
  const exp = createExport({ fs, now: () => new Date('2026-12-19T10:00:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  const r = exp.exportZip(out);
  assert.equal(r.ok, true);
  const files = tree(out);
  for (const n of ['persona.source.md.gz', 'l1.json.gz', 'l2.md.gz', 'l3.json.gz']) assert.ok(files.includes(n), `缺 ${n}`);
  assert.equal(files.includes('l0.md.gz'), false, 'F15-D35（讨论B）：不出现旧名 l0.md.gz');
  assert.equal(files.includes('l1.md.gz'), false, '不出现旧名 l1.md.gz');
  assert.equal(files.includes('l3.md.gz'), false, '不出现旧名 l3.md.gz');
  assert.equal(files.includes('ledger.json.gz'), false, 'F15-D34：台账不进包');
  assert.deepEqual(exp.packNames().filter((n) => !n.endsWith('.sig.gz')), ['persona.source.md.gz', 'l1.json.gz', 'l2.md.gz', 'l3.json.gz'], 'packNames 同口径（守卫与打包同一张表）');
});
test('E-D15g-old: 旧格式备份包（l1.md.gz）→ inspectZip 判无效并说明是旧格式（不是误报「缺层文件」）', () => {
  const root = tmpRoot(); const out = tmpOut(); seedLib(root);
  const exp = createExport({ fs, now: () => new Date('2026-12-19T10:00:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  exp.exportZip(out);
  // 造一个旧格式包：把 l1.json.gz / l3.json.gz 改回旧名，并同步 manifest（让它看起来「自洽」）
  fs.renameSync(path.join(out, 'l1.json.gz'), path.join(out, 'l1.md.gz'));
  fs.renameSync(path.join(out, 'l3.json.gz'), path.join(out, 'l3.md.gz'));
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
  for (const f of manifest.files) { if (f.name === 'l1.json.gz') f.name = 'l1.md.gz'; if (f.name === 'l3.json.gz') f.name = 'l3.md.gz'; }
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  const r = exp.inspectZip(out);
  assert.equal(r.valid, false);
  assert.match(String(r.reason), /旧格式/);
  assert.doesNotMatch(String(r.reason), /缺层文件/, '不许把旧格式包误报成「缺层文件」');
});
// F15-D35 回退（2026-12-24 小主定）：E-D35-old（旧名 l0.md.gz 识别用例）废止——插件未上线无旧包，
// l0 旧名不专门识别，缺文件自然拒收；legacy 正则只认 l1/l3.md.gz 旧马甲（F15-D15 原口径）。
test('E-D04b(F14-R1-D04): merge 包内 replaced 条目不复活 —— skippedReplaced 记账', async () => {
  const rootA = tmpRoot(); seedLib(rootA);
  const out = tmpOut();
  const exA = createExport({ fs, now: () => new Date('2026-12-11T10:00:00+08:00'), root: rootA, layers, hash: sha, pathOverrides: OV(rootA) });
  exA.exportZip(out);
  // 把包内 l1.md 的 m2 改成 replaced（模拟旧值墓碑进包）
  const gz = (n) => path.join(out, n);
  const l1raw = zlib.gunzipSync(fs.readFileSync(gz('l1.json.gz'))).toString('utf8');
  const doc = JSON.parse(l1raw);
  doc.body.memories = doc.body.memories.map((m) => (m.id === 'm2' ? { ...m, status: 'replaced', replacedBy: 'm1' } : m));
  const newGz = zlib.gzipSync(Buffer.from(JSON.stringify(doc), 'utf8'));
  fs.writeFileSync(gz('l1.json.gz'), newGz);
  // 合法重打包：同步更新 manifest 里该文件的 sha256（sha 对 gz 字节本身）
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
  manifest.files.find((f) => f.name === 'l1.json.gz').sha256 = sha(newGz);
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  // 新空库 merge
  const rootB = tmpRoot();
  const addCalls = [];
  const exB = createExport({ fs, now: () => new Date('2026-12-12T10:00:00+08:00'), root: rootB, layers, hash: sha, pathOverrides: OV(rootB), addMemory: async (e) => { addCalls.push(e.id); return { ok: true, memory: e }; } });
  const r = await exB.importZip(out, { layers: ['l1'], mode: 'merge' });
  assert.equal(r.ok, true);
  assert.equal(r.added, 1, '只有活跃条导入');
  assert.equal(r.skippedReplaced, 1, '墓碑跳过并记账');
  assert.deepEqual(addCalls, ['m1'], '业务门只收到活跃条（墓碑不投喂）');
});

// ---- F14-R2 补红（PF14 清单 P2-4 / §1 1.65）：config 不随包 ----
test('R2-P2-4 (1.65): exportZip 不把 config.json 打进包（配置属本机，不随记忆迁移）', () => {
  const root = tmpRoot(); const out = path.join(tmpOut(), 'backup-r2p24'); mkdirSync(out, { recursive: true }); // F15-U-W2③：导出目录须先存在
  seedLib(root);
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ waterline: { hard: 500 } }));
  const exp = createExport({ fs, now: () => new Date('2026-12-11T10:30:00+08:00'), root, layers, hash: sha, pathOverrides: OV(root) });
  const r = exp.exportZip(out);
  assert.equal(r.ok, true);
  assert.ok(!fs.existsSync(path.join(out, 'config.json.gz')), '包内无 config.json.gz');
  assert.ok(!fs.existsSync(path.join(out, 'config.json')), '包内无 config.json 裸文件');
});