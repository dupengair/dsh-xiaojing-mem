// tests/distill.test.js —— F9 distill 第四关（A 批：onGoodnightSignal / diary / pearl）
// 依赖全注入（writeGuarded/台账/nowClock/addMemory 全 mock）+ 一条真 fs 冒烟（F13 教训）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGoodnightSignal, createDiary, createPearl } from '../src/engine/distill.js';

// ---- 公共 mock ----
const FIXED = new Date('2026-12-11T23:30:00');
function rig() {
  const calls = { guarded: [], ledgerSaves: 0 };
  let ledger = { diary: [], pearls: [], lint: {}, waterlineNotified: null, missCheckNotified: null, persona: {}, quota: { day: '', count: 0 }, import: [] };
  const writeGuarded = (l, content) => {
    calls.guarded.push({ l, content });
    return { ok: true };
  };
  const readLedger = () => ledger;
  const saveLedger = (next) => { ledger = next; calls.ledgerSaves += 1; };
  const addMemory = async (input) => ({ ok: true, kind: 'new', id: `m-${input.content.slice(0, 6)}`, memory: { id: `m-${input.content.slice(0, 6)}`, content: input.content } });
  return { calls, rigLedger: () => ledger, deps: { writeGuarded, readLedger, saveLedger, addMemory, now: () => FIXED } };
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

// ---- diary（6）----
test('diary 1: 文件名由注入时钟生成，content 原样落盘（不拼模板）', () => {
  const { deps, calls } = rig();
  const diary = createDiary(deps);
  const r = diary({ content: '# 今天\n\n正文原样。' });
  assert.equal(r.ok, true);
  assert.equal(r.file, '2026-12-11T23_30_00-日记.md');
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
test('diary 3: writeGuarded 失败 → ok:false，台账不记（不骗成功）', () => {
  const { deps, rigLedger, calls } = rig();
  deps.writeGuarded = () => ({ ok: false, reason: 'disk-full' });
  const diary = createDiary(deps);
  const r = diary({ content: 'x' });
  assert.equal(r.ok, false);
  assert.equal(rigLedger().diary.length, 0);
  assert.equal(calls.ledgerSaves, 0);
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
test('diary 6: 真 fs 冒烟——真实写盘文件存在且内容一致（F13 教训）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'd13-diary-'));
  const target = path.join(root, '2026-12-11T23_30_00-日记.md');
  const { deps } = rig();
  deps.writeGuarded = (l, content) => { fs.writeFileSync(target, content, 'utf8'); return { ok: true }; };
  const diary = createDiary(deps);
  const r = diary({ content: '真盘冒烟' });
  assert.equal(r.ok, true);
  assert.equal(fs.readFileSync(target, 'utf8'), '真盘冒烟');
});

// ---- pearl（4）----
test('pearl 1: 台账无当天 diary 记录 → 拒绝（时序硬约束：先写日记才许捡珍珠）', async () => {
  const { deps } = rig();
  const pearl = createPearl(deps);
  const r = await pearl({ contents: ['x'] });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-diary');
});
test('pearl 2: 捡 1~3 颗走 addMemory，台账 pearls 记 {at, diaryFile, ids}（ids=addMemory 返回的真 id）', async () => {
  const { deps, rigLedger } = rig();
  deps.readLedger = () => ({ diary: [{ at: '2026-12-11T23:30:00', file: '2026-12-11T23_30_00-日记.md' }], pearls: [] });
  const addCalls = [];
  deps.addMemory = async (input) => { addCalls.push(input.content); return { ok: true, kind: 'new', id: `m-${addCalls.length}` }; };
  const pearl = createPearl(deps);
  const r = await pearl({ contents: ['珍珠一', '珍珠二'] });
  assert.equal(r.ok, true);
  assert.deepEqual(addCalls, ['珍珠一', '珍珠二']);
  const led = rigLedger();
  assert.equal(led.pearls.length, 1);
  assert.deepEqual(led.pearls[0].ids, ['m-1', 'm-2']);
  assert.equal(led.pearls[0].diaryFile, '2026-12-11T23_30_00-日记.md');
});
test('pearl 3: 同一篇 diary 已捡过 → 拒绝重复捡（一篇只捡一次，台账核对）', async () => {
  const { deps } = rig();
  deps.readLedger = () => ({
    diary: [{ at: '2026-12-11T23:30:00', file: 'a.md' }],
    pearls: [{ at: '2026-12-11T23:31:00', diaryFile: 'a.md', ids: ['m-1'] }],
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
