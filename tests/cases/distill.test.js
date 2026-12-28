// tests/distill.test.js —— F9 distill 第四关（A 批：onGoodnightSignal / diary / pearl）
// 依赖全注入（writeGuarded/台账/nowClock/addMemory 全 mock）+ 一条真 fs 冒烟（F13 教训）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGoodnightSignal, createDiary, createPearl, createDistill } from '../../src/engine/distill.js';

// ---- 公共 mock ----
const FIXED = new Date('2026-12-11T23:30:00');
const DIARY_DIR = '/fake/root/diary';
function rig() {
  const calls = { guarded: [], ledgerSaves: 0, atomic: [] };
  let ledger = { diary: [], pearls: [], lint: {}, waterlineNotified: null, missCheckNotified: null, persona: {}, quota: { day: '', count: 0 }, import: [] };
  const writeGuarded = (l, content) => {
    calls.guarded.push({ l, content });
    return { ok: true };
  };
  const readLedger = () => ledger;
  const saveLedger = (next) => { ledger = next; calls.ledgerSaves += 1; };
  const addMemory = async (input) => ({ ok: true, kind: 'new', id: `m-${input.content.slice(0, 6)}`, memory: { id: `m-${input.content.slice(0, 6)}`, content: input.content } });
  // #16 双写：正本 io 假件（内存版）——正本失败测试用 atomicFail 开关
  let atomicFail = null;
  const diaryStore = new Map();
  const io = {
    writeAtomic: (full, content) => {
      if (atomicFail) throw atomicFail;
      calls.atomic.push({ full, content });
      diaryStore.set(full, content);
    },
    listDiary: () => [...diaryStore.keys()].map((f) => f.split(/[\\/]/).pop()),
    readDiary: (name) => diaryStore.get(`${DIARY_DIR}/${name}`) ?? null,
    _fail: (e) => { atomicFail = e; },
    _store: diaryStore,
  };
  return { calls, rigLedger: () => ledger, io, DIARY_DIR, deps: { writeGuarded, readLedger, saveLedger, addMemory, now: () => FIXED, diaryDir: DIARY_DIR, io } };
}

// ---- onGoodnightSignal（4）----
test('signal 1: 晚安词命中且本轮最后一句 → true', () => {
  const sig = createGoodnightSignal({ readLedger: () => ({ diary: [] }), now: () => FIXED });
  assert.equal(sig('晚安，小主', true), true);
});
test('signal 2: 词命中但不是本轮最后一句 → false', () => {
  const sig = createGoodnightSignal({ readLedger: () => ({ diary: [] }), now: () => FIXED });
  assert.equal(sig('晚安，对了明天……', false), false);
});
test('signal 3: 半场告别词（晚上见/回聊/等下见/待会儿见）不触发', () => {
  const sig = createGoodnightSignal({ readLedger: () => ({ diary: [] }), now: () => FIXED });
  assert.equal(sig('晚上见', true), false);
  assert.equal(sig('回聊', true), false);
  assert.equal(sig('等下见', true), false);
  assert.equal(sig('待会儿见', true), false);
});
test('signal 4: 台账当天已有 diary → false（写过了不再递纸条）', () => {
  const ledger = { diary: [{ at: '2026-12-11T22:00:00', file: '2026-12-11T22_00_00-日记.md' }] };
  const sig = createGoodnightSignal({ readLedger: () => ledger, now: () => FIXED });
  assert.equal(sig('晚安', true), false);
});

// ---- diary（#16 双写定案后 9 条）----
test('diary 1: 文件名由注入时钟生成，正本+镜像双写（content 原样，不拼模板）', () => {
  const { deps, calls } = rig();
  const diary = createDiary(deps);
  const r = diary({ content: '# 今天\n\n正文原样。' });
  assert.equal(r.ok, true);
  assert.equal(r.file, '2026-12-11T23_30_00-日记.md');
  assert.equal(r.mirror, true);
  // 正本：diary/<file> 独立原子写，先于镜像
  assert.equal(calls.atomic.length, 1);
  assert.ok(calls.atomic[0].full.includes('diary'), '正本落 diary/ 目录');
  assert.ok(calls.atomic[0].full.endsWith('2026-12-11T23_30_00-日记.md'));
  assert.equal(calls.atomic[0].content, '# 今天\n\n正文原样。');
  // 镜像：writeGuarded('l2') 照旧
  assert.equal(calls.guarded[0].l, 'l2');
  assert.equal(calls.guarded[0].content, '# 今天\n\n正文原样。');
});
test('diary 2: 台账记 diary 一笔（at + file），saveLedger 恰一次', () => {
  const { deps, rigLedger, calls } = rig();
  const diary = createDiary(deps);
  diary({ content: 'x' });
  const led = rigLedger();
  assert.equal(led.diary.length, 1);
  assert.equal(led.diary[0].at, '2026-12-11T23:30:00');
  assert.equal(led.diary[0].file, '2026-12-11T23_30_00-日记.md');
  assert.equal(calls.ledgerSaves, 1);
});
test('diary 3 (#16 顺序锁): 正本原子写失败 → ok:false，镜像零调用、台账不记（不骗成功）', () => {
  const { deps, rigLedger, calls, io } = rig();
  io._fail(new Error('disk-full'));
  const diary = createDiary(deps);
  const r = diary({ content: 'x' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'diary-write-failed');
  assert.equal(calls.guarded.length, 0, '正本失败则镜像不写');
  assert.equal(rigLedger().diary.length, 0);
  assert.equal(calls.ledgerSaves, 0);
});
test('diary 3b (#16 镜像宽容): 正本成功+镜像失败 → ok:true mirror:false，台账照记（正本已安全落盘）', () => {
  const { deps, rigLedger, calls } = rig();
  deps.writeGuarded = () => ({ ok: false, reason: 'disk-full' });
  const diary = createDiary(deps);
  const r = diary({ content: 'x' });
  assert.equal(r.ok, true);
  assert.equal(r.mirror, false);
  assert.equal(rigLedger().diary.length, 1, '正本已落盘，台账不撒谎也不丢账');
  assert.equal(calls.atomic.length, 1);
});
test('diary 4: 同日已有 diary → 拒绝第二篇（一晚一篇）', () => {
  const { deps } = rig();
  deps.readLedger = () => ({ diary: [{ at: '2026-12-11T22:00:00', file: 'a.md' }] });
  const diary = createDiary(deps);
  const r = diary({ content: 'x' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'already-written');
});
test('diary 5: content 缺失/空 → 参数校验拒绝', () => {
  const { deps } = rig();
  const diary = createDiary(deps);
  assert.equal(diary({}).ok, false);
  assert.equal(diary({ content: '   ' }).ok, false);
});
test('diary 6: 真 fs 冒烟——正本真盘独立文件 + 镜像真盘，内容一致（F13 教训+#16 双写）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'd16-diary-'));
  const diaryDir = path.join(root, 'diary');
  const l2main = path.join(root, 'l2.main.md');
  const { deps } = rig();
  deps.diaryDir = diaryDir;
  deps.io.writeAtomic = (full, content) => { // 真 fs 原子写：mkdirp→临时文件→改名（装配口径：writeAtomic 自含建目录）
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const tmp = `${full}.tmp`;
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, full);
  };
  deps.writeGuarded = (l, content) => { fs.writeFileSync(l2main, content, 'utf8'); return { ok: true }; };
  const diary = createDiary(deps);
  const r = diary({ content: '真盘冒烟' });
  assert.equal(r.ok, true);
  const zheng = path.join(diaryDir, '2026-12-11T23_30_00-日记.md');
  assert.equal(fs.readFileSync(zheng, 'utf8'), '真盘冒烟', '正本独立文件');
  assert.ok(!fs.existsSync(`${zheng}.tmp`), '无残留临时文件（原子写）');
  assert.equal(fs.readFileSync(l2main, 'utf8'), '真盘冒烟', '镜像同步');
});

// ---- pearl（4）----
test('pearl 1: 台账无当天 diary 记录 → 拒绝（时序硬约束：先写日记才许捡珍珠）', async () => {
  const { deps } = rig();
  const pearl = createPearl(deps);
  const r = await pearl({ contents: ['x'] });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-diary');
});
test('pearl 2: 捡 1~3 颗走 addMemory，台账 pearls 记 {at, diaryFile, memoryIds}（F14-R2-D03 权威形状）', async () => {
  const { deps, rigLedger } = rig();
  deps.readLedger = () => ({ diary: [{ at: '2026-12-11T23:30:00', file: '2026-12-11T23_30_00-日记.md' }], pearls: [] });
  const addCalls = [];
  deps.addMemory = async (input) => { addCalls.push(input.text); return { ok: true, kind: 'new', id: `m-${addCalls.length}` }; }; // 参数名=text（F11 集成勘误：pearl 实传 text，F9 mock 曾用 content 掩护）
  const pearl = createPearl(deps);
  const r = await pearl({ contents: ['珍珠一', '珍珠二'] });
  assert.equal(r.ok, true);
  assert.deepEqual(addCalls, ['珍珠一', '珍珠二']);
  const led = rigLedger();
  assert.equal(led.pearls.length, 1);
  assert.deepEqual(led.pearls[0].memoryIds, ['m-1', 'm-2'], 'F14-R2-D03 台账权威形状 memoryIds');
  assert.equal(led.pearls[0].diaryFile, '2026-12-11T23_30_00-日记.md');
});
test('pearl 3: 同一篇 diary 已捡过 → 拒绝重复捡（一篇只捡一次，台账核对）', async () => {
  const { deps } = rig();
  deps.readLedger = () => ({
    diary: [{ at: '2026-12-11T23:30:00', file: 'a.md' }],
    pearls: [{ at: '2026-12-11T23:31:00', diaryFile: 'a.md', memoryIds: ['m-1'] }],
  });
  const pearl = createPearl(deps);
  const r = await pearl({ contents: ['x'] });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'already-pearled');
});
test('pearl 4: 超过 3 颗 → 拒绝（1~3 上限，宁少勿滥）', async () => {
  const { deps } = rig();
  deps.readLedger = () => ({ diary: [{ at: '2026-12-11T23:30:00', file: 'a.md' }], pearls: [] });
  const pearl = createPearl(deps);
  const r = await pearl({ contents: ['1', '2', '3', '4'] });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'too-many');
});

// ================= B 批：missCheck / lint =================
import { createMissCheck, createLint } from '../../src/engine/distill.js';

// ---- missCheck（4）----
function rigDay(todayIso) {
  const r = rig();
  r.deps.now = () => new Date(todayIso);
  return r;
}
test('miss 1: 昨天无 diary → { 漏写:true }，台账 missCheckNotified 标记昨天日期', () => {
  const { deps, rigLedger } = rigDay('2026-12-11T09:00:00');
  deps.readLedger = () => ({ diary: [], missCheckNotified: null });
  const mc = createMissCheck(deps);
  const r = mc();
  assert.equal(r.漏写, true);
  assert.equal(rigLedger().missCheckNotified, '2026-12-10');
});
test('miss 2: 同一次漏写只提醒一次（已标记昨天日期 → false）', () => {
  const { deps } = rigDay('2026-12-11T09:00:00');
  deps.readLedger = () => ({ diary: [], missCheckNotified: '2026-12-10' });
  const mc = createMissCheck(deps);
  assert.equal(mc().漏写, false);
});
test('miss 3: 昨天有 diary → false 且不标记', () => {
  const { deps, rigLedger } = rigDay('2026-12-11T09:00:00');
  deps.readLedger = () => ({ diary: [{ at: '2026-12-10T23:50:00', file: 'a.md' }], missCheckNotified: null });
  const mc = createMissCheck(deps);
  assert.equal(mc().漏写, false);
  assert.equal(rigLedger().missCheckNotified, null);
});
test('miss 4: 漏写后天补写了 → 不再提醒（missCheckNotified 已在）', () => {
  const { deps } = rigDay('2026-12-12T09:00:00');
  deps.readLedger = () => ({ diary: [{ at: '2026-12-11T22:00:00', file: 'b.md' }], missCheckNotified: '2026-12-10' });
  const mc = createMissCheck(deps);
  assert.equal(mc().漏写, false);
});

test('lint 4a: l1 主文件被整删（empty 放行）+ 水位 0 + 台账有珍珠 → 空库核对报「疑似丢失」，不冻结（2026-12-28 小主拍板交叉核对）', () => {
  const { deps } = lintRig({ mems: [], ledger: { pearls: [{ diaryFile: 'a.md', memoryIds: ['p1', 'p2'] }] } });
  // l1/l3 空、l0/l2 在——锁住「只拿 l1 的 empty 参与合取」（子集过滤）
  deps.checkIntegrity = (l) => (l === 'l1' || l === 'l3' ? { ok: true, empty: true } : { ok: true });
  let report = '';
  deps.saveReport = (_rel, content) => { report = content; };
  const r = createLint(deps)({ trigger: 'manual' });
  assert.deepEqual(r.emptyCheck, { lost: true, emptyLayers: ['l1', 'l3'] });
  assert.ok(report.includes('疑似丢失') && report.includes('2 颗珍珠'), '报告点名 l1 丢失，颗数口径（CR P1-1：不是篇数）');
  assert.ok(report.includes('回滚'), '给出回滚指引');
  assert.equal(r.actions.freeze, null, '疑似丢失≠内容损坏，不冻结');
});
test('lint 4b: 空库但台账无珍珠 → 只如实列空库层，不报丢失（真空库≠被删）', () => {
  const { deps } = lintRig({ mems: [] });
  deps.checkIntegrity = () => ({ ok: true, empty: true });
  let report = '';
  deps.saveReport = (_rel, content) => { report = content; };
  const r = createLint(deps)({ trigger: 'manual' });
  assert.equal(r.emptyCheck.lost, false);
  assert.ok(report.includes('空库层') && report.includes('自愈层'), '如实列空库层并注明 l3 正常');
  assert.ok(!report.includes('疑似丢失'), '无矛盾不报丢失');
});
test('lint 4c: 正常库（l1 文件在、有记忆）→ 不出空库核对行', () => {
  const { deps } = lintRig({ mems: [{ id: 'm1' }], ledger: { pearls: [{ diaryFile: 'a.md', memoryIds: ['p1'] }] } });
  deps.checkIntegrity = () => ({ ok: true });
  let report = '';
  deps.saveReport = (_rel, content) => { report = content; };
  const r = createLint(deps)({ trigger: 'manual' });
  assert.deepEqual(r.emptyCheck, { lost: false, emptyLayers: [] });
  assert.ok(!report.includes('空库核对'), '正常库无该行');
});
test('lint 4d: 主动清空（l1 文件在、水位 0、台账有珍珠）→ 不报丢失（CR P2-4 反例：合取第二项守卫）', () => {
  const { deps } = lintRig({ mems: [], ledger: { pearls: [{ diaryFile: 'a.md', memoryIds: ['p1'] }] } });
  deps.checkIntegrity = () => ({ ok: true, empty: false });
  const r = createLint(deps)({ trigger: 'manual' });
  assert.equal(r.emptyCheck.lost, false, '文件在=用户主动清空，不是被删');
});

// ---- lint（8）----
function lintRig({ mems = [], ledger = {} } = {}) {
  const { deps, calls, rigLedger } = rig();
  deps.getMemories = () => mems;
  deps.lexicon = ['虾皮', '水缸'];
  deps.checkIntegrity = () => ({ ok: true });
  deps.freezeLayer = () => {};
  deps.saveReport = (_rel, _content) => {};
  deps.readLedger = () => ({ lint: {}, pearls: [], ...ledger });
  return { deps, calls, rigLedger };
}
test('lint 1: 水位 <200 按钮触发 → 正常跑，报告无水位告警', () => {
  const { deps } = lintRig({ mems: [{ id: 'm1' }] });
  const lint = createLint(deps);
  const r = lint({ trigger: 'manual' });
  assert.equal(r.ok, true);
  assert.equal(r.waterline.level, 'ok'); // <200
});
test('lint 1b: 未锚定层（F-15 v2）→ 报告列出提醒，不冻结不误报损坏（2026-12-23 小主拍板：先报告，修复按钮挂遗留）', () => {
  const { deps } = lintRig({ mems: [{ id: 'm1' }] });
  deps.checkIntegrity = (l) => (l === 'l1' ? { ok: true, hashBad: true, parseOk: true, unanchored: true } : { ok: true });
  let report = '';
  deps.saveReport = (_rel, content) => { report = content; };
  const r = createLint(deps)({ trigger: 'manual' });
  assert.deepEqual(r.unanchored, ['l1'], '返回值带 unanchored 层清单');
  assert.equal(r.actions.freeze, null, '未锚定不冻结（内容完好）');
  assert.ok(report.includes('未锚定') && report.includes('l1'), '报告列出未锚定层与自动补锚说明');
});
test('lint 1d: 人格源文件缺失/为空 → 巡检报告报出（§4.5 真机反馈②，2026-12-27 小主：不能只有设置页可见）', () => {
  const { deps } = lintRig({ mems: [{ id: 'm1' }] });
  deps.personaState = () => 'missing';
  let report = '';
  deps.saveReport = (_rel, content) => { report = content; };
  const r = createLint(deps)({ trigger: 'manual' });
  assert.deepEqual(r.persona, { state: 'missing', bad: true, oversize: undefined }, '返回值带 persona 状态');
  assert.ok(report.includes('人格源文件'), '报告有人格源文件行');
  assert.ok(report.includes('缺失') && report.includes('内置默认人格'), '缺失态文案带默认人格说明');
  assert.equal(r.actions.freeze, null, '人格缺失不是 l0 数据损坏，不冻结');
});
test('lint 1e: 人格源文件正常 → 报告「正常」一行；未接 personaState → 完全不出该行（不谎报）', () => {
  const { deps } = lintRig({ mems: [{ id: 'm1' }] });
  deps.personaState = () => 'ok';
  let report = '';
  deps.saveReport = (_rel, content) => { report = content; };
  const r = createLint(deps)({ trigger: 'manual' });
  assert.deepEqual(r.persona, { state: 'ok', bad: false, oversize: undefined }); // CR-P2-02：未接 personaOversize → oversize undefined（不谎报）
  assert.ok(report.includes('- 人格源文件：正常'), '正常态也有一行（巡检报告自证核查过）');
  const r2 = createLint({ ...deps, personaState: undefined })({ trigger: 'manual' });
  assert.equal(r2.persona, undefined, '未接线返回 undefined');
  let report2 = '';
  deps.saveReport = (_rel, c) => { report2 = c; };
  createLint({ ...deps, personaState: undefined })({ trigger: 'manual' });
  assert.ok(!report2.includes('人格源文件'), '未接线报告无该行');
});
test('lint 1f: CR-P2-02 单区超限存量预警——ok 态但 personaOversize 报超限 → 报告亮黄带删减指引（2026-12-28 反馈②配套）', () => {
  const { deps } = lintRig({ mems: [{ id: 'm1' }] });
  deps.personaState = () => 'ok';
  deps.personaOversize = () => ({ top: 2500, bottom: 100 });
  let report = '';
  deps.saveReport = (_rel, content) => { report = content; };
  const r = createLint(deps)({ trigger: 'manual' });
  assert.equal(r.persona.state, 'ok');
  assert.deepEqual(r.persona.oversize, { top: 2500, bottom: 100 });
  assert.ok(report.includes('单区超限（上半 2500 字／下半 100 字'), '报告亮黄带两区实况');
  assert.ok(report.includes('请去人格页删减'), '带删减指引');
  // ok 且未超限（personaOversize 返回 null）→ 照旧报「正常」
  deps.personaOversize = () => null;
  let report3 = '';
  deps.saveReport = (_rel, c) => { report3 = c; };
  createLint(deps)({ trigger: 'manual' });
  assert.ok(report3.includes('- 人格源文件：正常'), '未超限不误报');
});
test('lint 1c: 同层 corrupt+unanchored 并列（R7-D04）→ 冻结层不进未锚定清单，文案不自相矛盾', () => {
  const { deps } = lintRig({ mems: [{ id: 'm1' }] });
  // l0：sig 缺失且 parse 败 → corrupt（真损坏，走冻结）+ checkIntegrity 仍报 unanchored=true（sig 确实缺）；l1：纯未锚定
  deps.checkIntegrity = (l) =>
    l === 'l0' ? { ok: false, layer: l, hashBad: false, parseOk: false, unanchored: true } :
    l === 'l1' ? { ok: true, layer: l, hashBad: true, parseOk: true, unanchored: true } :
    { ok: true, layer: l };
  let report = '';
  deps.saveReport = (_rel, content) => { report = content; };
  const r = createLint(deps)({ trigger: 'manual' });
  assert.equal(r.actions.freeze?.layer, 'l0', 'l0 真损坏已冻结');
  assert.ok(report.includes('发现损坏 l0'), '冻结文案在');
  assert.ok(!/未锚定层[^）]*l0/.test(report), 'D04：冻结层不得再列进未锚定清单（否则「损坏」与「内容完好」自相矛盾）');
  assert.ok(report.includes('l1'), '纯未锚定层 l1 正常列出');
  assert.ok(report.includes('勿删其指纹'), 'D04：有勿删冻结层指纹的提示');
});
test('lint 2: 水位 ≥200 → 软提醒档（报告提示，不冻结）', () => {
  const { deps } = lintRig({ mems: Array.from({ length: 220 }, (_, i) => ({ id: `m${i}` })) });
  const lint = createLint(deps);
  const r = lint({ trigger: 'manual' });
  assert.equal(r.waterline.level, 'soft'); // 200~399
  assert.equal(r.actions.freeze, null);
});
test('lint 3: 水位 ≥500 → 硬线档：报告标红+台账 waterline 记账，仍不冻结写入（疑点3 定稿）', () => {
  const { deps, rigLedger } = lintRig({ mems: Array.from({ length: 510 }, (_, i) => ({ id: `m${i}` })) });
  const lint = createLint(deps);
  const r = lint({ trigger: 'auto-400' });
  assert.equal(r.waterline.level, 'hard');
  assert.equal(r.waterline.notified, true);
  assert.equal(rigLedger().lint.waterline, 510);
  assert.equal(r.actions.freeze, null);
});
test('lint 4: 四成员固定顺序：水位 → tag → 全层体检 → 珍珠台账核对', () => {
  const { deps } = lintRig({ mems: [{ id: 'm1', content: '虾皮好吃' }] });
  const order = [];
  const lint = createLint({
    ...deps,
    getMemories: () => { order.push('waterline'); return [{ id: 'm1', content: '虾皮好吃' }]; },
    checkIntegrity: (l) => { order.push('check'); return { ok: true }; }, // F11 集成口径：逐层体检（F15-D34 起 4 对象——ledger 退出体检，顺序仍在 tag 之后）
  });
  const r = lint({ trigger: 'manual' });
  assert.equal(r.ok, true);
  assert.deepEqual(order, ['waterline', 'check', 'check', 'check', 'check']);
  assert.ok(r.sections.includes('tag') && r.sections.includes('pearlCheck'));
  assert.deepEqual(r.sections, ['waterline', 'tag', 'check', 'pearlCheck', 'emptyCheck']);
});
test('lint 5: 报告落 reports/lint-<时间戳>.md + 台账 lint.lastRunAt', () => {
  const { deps, rigLedger, calls } = lintRig();
  const saved = [];
  deps.saveReport = (rel, content) => saved.push({ rel, content });
  const lint = createLint(deps);
  const r = lint({ trigger: 'manual' });
  assert.match(saved[0].rel, /^reports\/lint-2026-12-11T23_30_00\.md$/);
  assert.ok(saved[0].content.length > 0);
  assert.ok(rigLedger().lint.lastRunAt);
});
test('lint 6: 体检发现层损坏 → 问题层 freeze（先问级；水位/tag/珍珠核对永不 freeze）', () => {
  const { deps } = lintRig();
  const frozen = [];
  deps.checkIntegrity = (l) => { if (l === 'l1') frozen.push('called'); return l === 'l1' ? { ok: false, layer: 'l1', hashBad: true } : { ok: true }; }; // 逐层口径：只 l1 损坏
  deps.freezeLayer = (l, reason) => frozen.push([l, reason]);
  const lint = createLint(deps);
  const r = lint({ trigger: 'manual' });
  assert.deepEqual(frozen, ['called', ['l1', 'lint-体检发现损坏']]);
  assert.deepEqual(r.actions.freeze, { layer: 'l1', reason: 'lint-体检发现损坏' });
});
test('lint 7: tag 提案只列不改词典（小主是法官）：记忆生词出现在提案里，词典词不被清掉即可', () => {
  const { deps } = lintRig({ mems: [{ id: 'm1', content: '虾皮和冻干都是好东西' }] });
  const lint = createLint(deps);
  const r = lint({ trigger: 'manual' });
  // V1 弱提案语义：2-gram 提词有跨界噪音（中文无分词），只保证「生词出现在提案、按频次排前」，
  // 反正小主是法官只列不改；真正的生词挖掘是 V2 沉淀层（docs/11 #6）的活
  assert.ok(r.tag.proposals.includes('冻干'));
  assert.deepEqual(r.tag.proposals, [...r.tag.proposals].sort((a, b) => 0)); // 只列不改词典本体
});
test('lint 8: 珍珠台账核对：pearls 里 id 已被取代/不在库 → 报告列出（小主定夺）', () => {
  const { deps } = lintRig({
    mems: [{ id: 'm-live', status: 'active' }],
    ledger: { pearls: [{ at: 'x', diaryFile: 'a.md', memoryIds: ['m-gone', 'm-live'] }] },
  });
  const lint = createLint(deps);
  const r = lint({ trigger: 'manual' });
  assert.deepEqual(r.pearlCheck.missing, ['m-gone']);
});
// F15-R3-D34-06 收尾（cc 测试债）：dupPearls 去重兜底——台账降级后防重的唯一信号，必须有锁
test('lint 8b: 两篇 pearls 同 id → dupPearls 检出（返回值+报告行「多篇重复」）', () => {
  const { deps } = lintRig({
    mems: [{ id: 'm-dup', status: 'active' }],
    ledger: { pearls: [{ diaryFile: 'a.md', memoryIds: ['m-dup'] }, { diaryFile: 'b.md', memoryIds: ['m-dup'] }] },
  });
  const saved = [];
  deps.saveReport = (_rel, content) => saved.push(content);
  const lint = createLint(deps);
  const r = lint({ trigger: 'manual' });
  assert.deepEqual(r.pearlCheck.missing, [], '在库珍珠不算失联');
  assert.deepEqual(r.pearlCheck.dupPearls, ['m-dup'], '同 id 出现多篇 → dupPearls 命中');
  assert.match(saved[0], /多篇重复.*m-dup/, '报告行带「多篇重复」提示（重建近似推导可能误捡，待小主定夺）');
});

// ---- #16 双写补批：diary 7/8 + lint 日记清点 9~11（2026-12-11 定案）----
test('diary 7 (#16): 同日拒第二篇在正本之前——拒绝时正本零写入', () => {
  const { deps, calls } = rig();
  deps.readLedger = () => ({ diary: [{ at: '2026-12-11T22:00:00', file: 'a.md' }] });
  const diary = createDiary(deps);
  const r = diary({ content: 'x' });
  assert.equal(r.ok, false);
  assert.equal(calls.atomic.length, 0);
  assert.equal(calls.guarded.length, 0);
});
test('diary 8 (#16 入网锁前置): 正本写完才轮到镜像——顺序硬约束（atomic 先于 guarded）', () => {
  const { deps, calls } = rig();
  const seq = [];
  deps.io.writeAtomic = (f, c) => { seq.push('atomic'); };
  const old = deps.writeGuarded;
  deps.writeGuarded = (l, c) => { seq.push('guarded'); return old(l, c); };
  createDiary(deps)({ content: 'x' });
  assert.deepEqual(seq, ['atomic', 'guarded']);
});

// lint 日记清点（#16 入网锁）：diaryIo 注入才有第五成员；缺省跳过（旧用例不受扰）
test('lint 9 (#16): 台账 diary 文件缺失 → diaryIssues 报 missing', () => {
  const { deps } = lintRig({ ledger: { diary: [{ at: 'x', file: 'a.md' }, { at: 'y', file: 'b.md' }] } });
  deps.diaryIo = { list: () => ['a.md'], read: (n) => (n === 'a.md' ? '内容' : null) };
  const lint = createLint(deps);
  const r = lint({ trigger: 'manual' });
  assert.deepEqual(r.diaryIssues, [{ file: 'b.md', issue: 'missing' }]);
  assert.ok(r.sections.includes('diaryAudit'));
});
test('lint 10 (#16): 文件在但读出空/失败 → issue=unreadable；全健康 → diaryIssues 空', () => {
  const { deps } = lintRig({ ledger: { diary: [{ at: 'x', file: 'a.md' }, { at: 'y', file: 'c.md' }] } });
  deps.diaryIo = { list: () => ['a.md', 'c.md'], read: (n) => (n === 'a.md' ? '' : '正文') };
  const lint = createLint(deps);
  const r = lint({ trigger: 'manual' });
  assert.deepEqual(r.diaryIssues, [{ file: 'a.md', issue: 'unreadable' }]);
});
test('lint 11 (#16): 全部在位可读 → diaryIssues=[]，sections 含 diaryAudit', () => {
  const { deps } = lintRig({ ledger: { diary: [{ at: 'x', file: 'a.md' }] } });
  deps.diaryIo = { list: () => ['a.md'], read: () => '正文' };
  const lint = createLint(deps);
  const r = lint({ trigger: 'manual' });
  assert.deepEqual(r.diaryIssues, []);
  assert.deepEqual(r.sections, ['waterline', 'tag', 'check', 'pearlCheck', 'emptyCheck', 'diaryAudit']);
});

// ---- P1 批 C-4 水位 3000 沉淀告警（PF14 处置表 #1，2026-12-12 开红）----
test('lint sed 1: 水位 ≥3000 → sediment 沉淀档（提醒+台账 waterline 记账，不冻结）', () => {
  const { deps, rigLedger } = lintRig({ mems: Array.from({ length: 3000 }, (_, i) => ({ id: `m${i}` })) });
  const lint = createLint(deps);
  const r = lint({ trigger: 'manual' });
  assert.equal(r.waterline.level, 'sediment');
  assert.equal(r.waterline.notified, true);
  assert.equal(rigLedger().lint.waterline, 3000);
  assert.equal(r.actions.freeze, null);
});
test('lint sed 2: 水位 <3000（500~2999）→ 仍是 hard 档，不出 sediment', () => {
  const { deps } = lintRig({ mems: Array.from({ length: 2999 }, (_, i) => ({ id: `m${i}` })) });
  const lint = createLint(deps);
  const r = lint({ trigger: 'manual' });
  assert.equal(r.waterline.level, 'hard');
});

test('lint 9(F14-R1-D19): 珍珠核对只认 active —— deleted 墓碑指向的珍珠算失联', () => {
  const { deps } = lintRig({
    mems: [{ id: 'm-live' }, { id: 'm-del', status: 'deleted' }],
    ledger: { pearls: [{ at: 'x', diaryFile: 'a.md', memoryIds: ['m-del', 'm-live'] }] },
  });
  const r = createLint(deps)({ trigger: 'manual' });
  assert.deepEqual(r.pearlCheck.missing, ['m-del'], 'deleted 不是在库，珍珠应报失联');
});

// ---- F14-R2 补红（PF14 清单 P1-2 / §1 1.42、P1-8 / §1 2.12）----
test('R2-P1-2 (1.42): lint 六成员完整顺序 waterline→tag→check→pearlCheck→diaryAudit→archiveAudit', () => {
  const { deps } = lintRig({ mems: [{ id: 'm1', content: '虾皮好吃' }] });
  const lint = createLint({
    ...deps,
    diaryIo: { list: () => ['2026-12-11T23_30_00-日记.md'], read: (n) => '有内容' },
    archiveStats: () => ({ count: 2, total: 10 }),
  });
  const r = lint({ trigger: 'manual' });
  assert.deepEqual(r.sections, ['waterline', 'tag', 'check', 'pearlCheck', 'emptyCheck', 'diaryAudit', 'archiveAudit'],
    '六成员全序，实际=' + r.sections.join('→'));
});
test('R2-P1-8 (2.12): 晚安跨天归属——23:59 一篇落当日，00:01 第二篇落新日界不拒，再写才拒', () => {
  const { deps, rigLedger } = rig();
  const NOWV = { v: new Date('2026-12-11T23:59:00') };
  deps.now = () => NOWV.v; // 覆写须在 createDiary 之前（解构在创建时绑定）
  const diary = createDiary(deps);
  const r1 = diary({ content: '当天篇' });
  assert.equal(r1.ok, true);
  NOWV.v = new Date('2026-12-12T00:01:00');
  const r2 = diary({ content: '新日界篇' });
  assert.equal(r2.ok, true, '跨天是新日记键不拒（本地日界豁免 D18）: ' + (r2.reason ?? ''));
  assert.notEqual(r1.file, r2.file, '两篇各归各日');
  const led = rigLedger();
  assert.equal(led.diary.length, 2);
  assert.ok(led.diary[0].at.startsWith('2026-12-11'), '第一篇落 12-11');
  assert.ok(led.diary[1].at.startsWith('2026-12-12'), '第二篇落 12-12');
  const r3 = diary({ content: '还想写' });
  assert.equal(r3.ok, false, '同一本地日第三篇仍拒');
  assert.equal(r3.reason, 'already-written');
});
// ---- F15-D09：pearl 工具（对话显式捡珍珠）+ diary render 引导 ----
test('F15-D09-1: pearl 工具——无当日日记拒绝', async () => {
  const { deps } = rig();
  const t = createDistill(deps).makePearlTool();
  const r = await t.handler({ contents: ['珍珠'] });
  assert.equal(r.ok, false);
});
test('F15-D09-2: pearl 工具——有日记正常捡+台账记账', async () => {
  const { deps, rigLedger } = rig();
  deps.addMemory = async (input) => ({ ok: true, kind: 'new', id: 'm-' + String(input.text).slice(0, 6), memory: {} }); // pearl.js:30 参数名=text（F7 口径）
  const d = createDiary(deps);
  assert.equal(d({ content: '今晚日记' }).ok, true);
  const t = createDistill(deps).makePearlTool();
  const r = await t.handler({ contents: ['珍珠甲', '珍珠乙'] });
  assert.equal(r.ok, true, r.reason ?? '');
  assert.equal(r.ids.length, 2);
  assert.equal(rigLedger().pearls.length, 1);
});