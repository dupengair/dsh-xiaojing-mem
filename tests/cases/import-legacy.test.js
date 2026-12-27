// F9-A import-legacy 迁移桥 —— 用例（docs/12 §12 六步流水 + 实现期发现 2 条，2026-12-11）
// 红阶段：migrate/import-legacy.js 尚不存在。
// 要点：inspectLegacy 零写入 / 时间容错转换（毫秒→ISO、ISO 直用、null 保持）/ recordedAt 透传（衰减语义）
//       / emotion 留空标 legacy / 同一门幂等（重复导入不翻倍）/ traces·deleted·policy 不搬
//       / 批量扩词一次 / 台账记 import 一笔 / 报告 / quota 快照恢复（导入不撑爆日常配额）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readdirSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createWrite } from '../../src/engine/write.js';
import { current as decayCurrent, strengthen as decayStrengthen } from '../../src/engine/decay.js';
import { toFile as l1ToFile, fromFile as l1FromFile } from '../../src/store/store-l1.js';
import { createImportLegacy } from '../../src/migrate/import-legacy.js';

// ── 测试台架（同 recall.test 模式：真 write/decay/lexicon，假 IO）──────────────
// decay 是纯函数模块（current/strengthen），write 注入 decay 形状 {current, strengthen}
function rig() {
  let clock = 1700000000000; // 2023-11-14T22:13:20.000Z
  let seed = 42;
  const now = () => new Date((clock += 1000)).toISOString();
  const rng = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const decay = { current: decayCurrent, strengthen: decayStrengthen };
  // 与 lexicon.tokenize 同形：输入文本，输出词集（测试只需「同一种切词」的一致性，同 write.test 做法）
  const lexicon = { tokenize: (t) => String(t).split(/[\s，。！？、：；"()（）\-—_,.!?:;]+/).filter((w) => w.length >= 2) };

  let l1Text = l1ToFile([], {}); // writeGuarded('l1') 收到的就是 JSON 字符串（真 store-l1.toFile）
  let led = { quota: { day: '2023-11-14', count: 3 }, import: [] }; // 导入前已有 3 条日常记账
  let ledgerSaves = 0;
  const writeGuarded = (layer, file) => { if (layer === 'l1') l1Text = file; return { ok: true }; }; // F5 六口真实形态：结果对象（失败注入时 {ok:false,reason}）
  const readLedger = () => led;
  const saveLedger = (l) => { led = l; ledgerSaves++; };
  const getMemories = () => l1FromFile(l1Text);
  const toFile = (mems) => l1ToFile(mems, {});

  const expanderCalls = [];
  const expander = async (entry) => {
    expanderCalls.push(entry.text);
    return ['扩词甲', '扩词乙'];
  };

  const write = createWrite({ getMemories, lexicon, decay, toL1File: toFile, writeGuarded, readLedger, saveLedger, now, rng, sessionName: '测试', expander });

  const imp = createImportLegacy({ addMemory: write.addMemory, getMemories, toL1File: toFile, writeGuarded, flushEnrich: write.flushEnrich, expanderBatch, readLedger, saveLedger, now,
    io: { exists: (d) => existsSync(d), readdir: (d) => readdirSync(d), readFile: (p) => readFileSync(p, 'utf8') } });

  return { write, importLegacy: imp, getLedger: () => led, getDb: () => ({ body: { memories: getMemories() } }), getL1Text: () => l1Text, expanderCalls, ledgerSaves, now, deps: { getMemories, toL1File: toFile, writeGuarded, readLedger, saveLedger, now } };
}

// 批量扩词（import-legacy ⑤：无 related 条目一轮算完，不是逐条 N 次）
const expanderBatch = async (mems) => {
  const out = {};
  for (const m of mems) out[m.id] = ['批量扩词甲', '批量扩词乙'];
  return out;
};

// ── 旧库夹具（字段照 fish-memory 真实形态）──────────────────────────────────
function legacyEntry(over = {}) {
  return {
    id: 'mmw25m0al976',
    text: 'ta 装了主动搭话插件，希望我不说话时也自己先开口。',
    at: '2026-11-04T13:30:02.109Z',
    createdAt: '2026-11-04T13:30:02.109Z',
    category: 'event',
    importance: 0.5,
    emotion: null,
    tags: ['主动搭话', '插件'],
    source: '她自己记的',
    reinforcedAt: null,
    lastReinforcedDay: null,
    related: [],
    relatedAt: null,
    ...over,
  };
}

function makeLegacyDir(entries, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'legacy-'));
  const doc = { version: 3, policy: {}, memories: entries, traces: [{ q: '旧检索日志' }], deleted: [{ id: 'del1' }], purgeEpoch: 0, ...extra };
  writeFileSync(join(dir, 'ws_--D-Work--.json'), JSON.stringify(doc), 'utf8');
  writeFileSync(join(dir, 'ws_--D-Work--.json.bak'), JSON.stringify(doc), 'utf8'); // .bak 应被排除
  return dir;
}

// ── 用例 ────────────────────────────────────────────────────────────────────

test('01 inspectLegacy 零写入：目录内容不变，返回条数与时间范围，.bak 排除', () => {
  const t = rig();
  const dir = makeLegacyDir([legacyEntry(), legacyEntry({ text: '第二条', at: '2026-11-05T01:00:00.000Z', createdAt: '2026-11-05T01:00:00.000Z' })]);
  const before = readdirSync(dir).sort().join(',');
  const r = t.importLegacy.inspectLegacy(dir);
  assert.equal(readdirSync(dir).sort().join(','), before); // 零写入
  assert.equal(r.found.length, 1); // .bak 不算
  assert.equal(r.found[0].条数, 2);
  assert.equal(r.found[0].时间范围[0], '2026-11-04T13:30:02.109Z');
  assert.equal(r.found[0].时间范围[1], '2026-11-05T01:00:00.000Z');
});

test('02 毫秒时间戳容错：数字 → UTC ISO 转换（独家职责，兼容更老版本库）', async () => {
  const t = rig();
  const dir = makeLegacyDir([legacyEntry({ at: Date.parse('2026-11-04T13:30:02.109Z'), createdAt: Date.parse('2026-11-04T13:30:02.109Z') })]);
  const r = await t.importLegacy.importLegacy(dir, {});
  assert.equal(r.ok, true);
  const stored = t.getDb().body.memories.find((m) => m.text.includes('主动搭话'));
  assert.equal(stored.validFrom, '2026-11-04T13:30:02.109Z'); // 毫秒已转 ISO
});

test('03 ISO 字符串直接用；null 时间 → 兜底为导入时刻（设计真空：V1 无「无时间戳记忆」口径，衰减见 null 会 NaN——已上报小主，V2 台账候选）', async () => {
  const t = rig();
  const dir = makeLegacyDir([
    legacyEntry({ text: 'ISO 原样条', at: '2026-11-06T08:00:00.000Z', createdAt: '2026-11-06T08:00:00.000Z' }),
    legacyEntry({ text: '没写时间条', at: null, createdAt: null }),
  ]);
  await t.importLegacy.importLegacy(dir, {});
  const mems = t.getDb().body.memories;
  assert.equal(mems.find((m) => m.text.includes('ISO 原样')).validFrom, '2026-11-06T08:00:00.000Z');
  const b = mems.find((m) => m.text.includes('没写时间'));
  assert.match(b.validFrom, /^2023-11-14T22:13:/); // 兜底=导入时刻（rig 时钟），不是硬造的假日期
});

test('04 recordedAt 透传：旧记忆 recordedAt=旧 createdAt（衰减语义不被导入日抹平）', async () => {
  const t = rig();
  const dir = makeLegacyDir([legacyEntry({ at: '2026-11-04T13:30:02.109Z', createdAt: '2026-11-04T13:30:04.000Z' })]);
  await t.importLegacy.importLegacy(dir, {});
  const m = t.getDb().body.memories[0];
  assert.equal(m.recordedAt, '2026-11-04T13:30:04.000Z'); // 不是导入时刻
  assert.equal(m.validFrom, '2026-11-04T13:30:02.109Z');
});

test('05 emotion 映射：null → 留空 + emotionSource=legacy；有值 → 数值原样', async () => {
  const t = rig();
  const dir = makeLegacyDir([
    legacyEntry({ text: '无情绪条', emotion: null }),
    legacyEntry({ text: '有情绪条', emotion: 0.8 }),
  ]);
  await t.importLegacy.importLegacy(dir, {});
  const mems = t.getDb().body.memories;
  const a = mems.find((m) => m.text.includes('无情绪'));
  assert.equal(a.emotion, null);
  assert.equal(a.emotionSource, 'legacy');
  const b = mems.find((m) => m.text.includes('有情绪'));
  assert.equal(b.emotion, 0.8);
});

test('06 同一门幂等：同库连导两遍，条数不翻倍', async () => {
  const t = rig();
  const dir = makeLegacyDir([legacyEntry(), legacyEntry({ text: '另一条' })]);
  const r1 = await t.importLegacy.importLegacy(dir, {});
  const r2 = await t.importLegacy.importLegacy(dir, {});
  assert.equal(t.getDb().body.memories.length, 2);
  assert.equal(r2.report.新增, 0); // 第二遍全部被吸收
});

test('07 traces / deleted / policy / .bak 不搬：库里只有 memories', async () => {
  const t = rig();
  const dir = makeLegacyDir([legacyEntry()]);
  await t.importLegacy.importLegacy(dir, {});
  const mems = t.getDb().body.memories;
  assert.equal(mems.length, 1);
  assert.ok(!('traces' in t.getDb().body)); // 旧检索日志不进新库
  assert.ok(mems.every((m) => m.status !== 'deleted'));
});

test('08 批量扩词一轮算完：expanderBatch 调 1 次（不是逐条 N 次）', async () => {
  let calls = 0;
  const batchSpy = async (mems) => { calls++; return expanderBatch(mems); };
  const t2 = rig();
  const imp = t2.importLegacy.rebuild({ expanderBatch: batchSpy });
  const dir = makeLegacyDir([legacyEntry(), legacyEntry({ text: '第二条', related: ['已有扩词'] })]);
  await imp.importLegacy(dir, {});
  assert.equal(calls, 1); // 一轮
  const stored = t2.getDb().body.memories;
  assert.deepEqual(stored.find((m) => m.text.includes('主动搭话')).related, ['批量扩词甲', '批量扩词乙']);
  assert.deepEqual(stored.find((m) => m.text.includes('第二条')).related, ['已有扩词']); // 已有 related 不覆盖
});

test('09 台账记 import 一笔', async () => {
  const t = rig();
  const dir = makeLegacyDir([legacyEntry()]);
  await t.importLegacy.importLegacy(dir, {});
  const led = t.getLedger();
  const hit = (led.import ?? []).find((e) => e.kind === 'import');
  assert.ok(hit, '台账应有 import 记录');
  assert.equal(hit.imported, 1); // 字段名照 DEFAULT_LEDGER.import 口径 {at, source, imported, skipped}
});

test('10 报告：新增/吸收/跳过/耗时齐备', async () => {
  const t = rig();
  const dir = makeLegacyDir([legacyEntry(), legacyEntry({ text: '第二条', importance: 1 })]);
  const r = await t.importLegacy.importLegacy(dir, {});
  assert.equal(r.ok, true);
  assert.equal(r.report.新增, 2);
  assert.equal(r.report.跳过.traces, '旧检索日志留在原库，随时可翻');
  assert.ok(typeof r.report.耗时ms === 'number');
  assert.ok(r.report.条数 >= 2);
});

test('11 quota 快照恢复：导入 N 条不撑爆当天日常配额记账', async () => {
  const t = rig();
  const dir = makeLegacyDir([legacyEntry(), legacyEntry({ text: '第二条' }), legacyEntry({ text: '第三条' })]);
  await t.importLegacy.importLegacy(dir, {});
  const led = t.getLedger();
  assert.equal(led.quota.count, 3); // 导入前的 3 保持原样，未被 +3
  assert.ok(!led.quota.note || !led.quota.note.includes('份额已满'));
});

test('12 空目录/无合法旧库文件：报告 found=0，import 不写库', async () => {
  const t = rig();
  const dir = mkdtempSync(join(tmpdir(), 'legacy-empty-'));
  const r0 = t.importLegacy.inspectLegacy(dir);
  assert.equal(r0.found.length, 0);
  // F12 实现期定案（2026-12-11）：空目录=失败（设置页要给「未找到旧库文件」明确提示，而非静默成功 0 条）
  const r = await t.importLegacy.importLegacy(dir, {});
  assert.equal(r.ok, false);
  assert.ok(String(r.reason).includes('未找到旧库文件'));
  assert.equal(t.getDb().body.memories.length, 0);
});

// ================= L1 批：互斥存证用例（语义锁：扩词写回前重新读库）=================
test('mut1: 批量扩词写回基于「重新读取的库」而非旧快照（await 期间他方写入不丢）', async () => {
  const t = rig();
  const dir = mkdtempSync(join(tmpdir(), 'legacy-mut-'));
  writeFileSync(join(dir, 'ws_a.json'), JSON.stringify({ memories: [{ text: '语义锁内容A', at: '2026-01-01T00:00:00' }] }));
  // 定制版 importLegacy：expanderBatch await 期间模拟「他方经 addMemory 写入新记忆」——
  // 若写回用旧快照，他方写入会被覆盖丢失；按现实现（写回前重新 getMemories()）则保留。
  const expanderBatchMut = async (targets) => {
    t.write.addMemory({ text: 'await期间的他方写入', importance: 0.5 });
    return Object.fromEntries(targets.map((m) => [m.id, ['语义', '锁']]));
  };
  const imp = createImportLegacy({ addMemory: t.write.addMemory, getMemories: t.deps.getMemories, toL1File: t.deps.toL1File, writeGuarded: t.deps.writeGuarded, flushEnrich: t.write.flushEnrich, expanderBatch: expanderBatchMut, readLedger: t.deps.readLedger, saveLedger: t.deps.saveLedger, now: t.deps.now,
    io: { exists: (d) => existsSync(d), readdir: (d) => readdirSync(d), readFile: (p) => readFileSync(p, 'utf8') } });
  const r = await imp.importLegacy(dir, {});
  assert.equal(r.ok, true);
  const texts = t.getDb().body.memories.map((m) => m.text);
  assert.ok(texts.includes('await期间的他方写入'), 'await 期间他方写入不许被旧快照覆盖');
  assert.ok(texts.some((x) => x.includes('语义锁内容A')), '扩词目标本体在');
});

// ---- F15-D15：导入产出的 L1 落盘文本=规范形式（两空格缩进多行），导入即新格式 ----
test('d15h: 从旧插件导入后，交给落盘的 L1 文本是两空格缩进多行，且与解析结果一致（无需二次转换）', async () => {
  const t = rig();
  const dir = makeLegacyDir([legacyEntry(), legacyEntry({ id: 'mmw25m0al977', text: '第二条记忆', at: '2026-11-05T01:00:00.000Z', createdAt: '2026-11-05T01:00:00.000Z' })]);
  const r = await t.importLegacy.importLegacy(dir, {});
  assert.equal(r.ok, true);
  const text = t.getL1Text();
  assert.equal(text, JSON.stringify(JSON.parse(text), null, 2), '落盘文本=两空格缩进规范多行');
  assert.ok(text.split('\n').length > 10, '多行可读');
  assert.equal(l1FromFile(text).length, 2, '两条都落盘且可解析');
  rmSync(dir, { recursive: true, force: true });
});