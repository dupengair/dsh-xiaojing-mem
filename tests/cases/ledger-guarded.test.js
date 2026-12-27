// P2 批 C-13 → F15-D34 重写（2026-12-22 小主拍板）：台账=可重建的衍生缓存，退出备份体系。
// 无 sig/loop/daily/quar 备份池、不进导出包、不进 lint 体检；坏账=直读失败后 rebuildLedger 从
// l1/l2 现状自动重建（日记清单从 diary/ 目录推导、珍珠从日记正文↔l1 词面近似推导、提醒标记清零）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtempSync, existsSync, rmSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlugin } from '../../src/index.js';
import * as LEDGER from '../../src/store/store-ledger.js';

const rig = (over = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'xj-ledger-'));
  const plugin = createPlugin({
    DATA_DIR: root,
    nowClock: () => new Date('2026-12-12T15:00:00'),
    tagSession: '日常对话',
    lexiconTexts: { freq: '虾皮 10\n', dict: '虾皮\n' },
    ...over,
  });
  return { root, plugin };
};

test('lg1: saveLedger 直写 ledger.json（无 sig/备份池四件），读回一致', () => {
  const { root, plugin } = rig();
  plugin.saveLedger({ ...LEDGER.DEFAULT_LEDGER, quota: { day: '2026-12-12', count: 5 } });
  assert.ok(existsSync(`${root}/ledger/ledger.json`));
  assert.equal(existsSync(`${root}/ledger/ledger.sig`), false, 'D34：无指纹侧车（退出备份体系）');
  const led = plugin.readLedger();
  assert.equal(led.quota.count, 5);
  rmSync(root, { recursive: true, force: true });
});

test('lg2: 无备份池——saveLedger 全程不产生 loop/daily/quar 目录', () => {
  const { root, plugin } = rig();
  plugin.saveLedger({ ...LEDGER.DEFAULT_LEDGER, quota: { day: '2026-12-12', count: 5 } });
  plugin.saveLedger({ ...LEDGER.DEFAULT_LEDGER, quota: { day: '2026-12-12', count: 6 } });
  assert.equal(existsSync(`${root}/ledger/loop`), false, '台账无 loop 池');
  assert.equal(existsSync(`${root}/ledger/daily`), false, '台账无 daily 池');
  assert.equal(existsSync(`${root}/ledger/quar`), false, '台账无 quar 池');
  rmSync(root, { recursive: true, force: true });
});

test('lg3: ledger 坏账 → 读取自动 rebuildLedger 重建（推导结果写回盘上）', async () => {
  const { root, plugin } = rig();
  const id = (await plugin.addMemory({ text: '小主最爱吃虾皮', importance: 1 })).id;
  mkdirSync(`${root}/l2_diary/diary`, { recursive: true });
  writeFileSync(`${root}/l2_diary/diary/2026-12-11T23_00_00-日记.md`, '今天聊了虾皮的话题。\n小主最爱吃虾皮\n', 'utf8');
  plugin.saveLedger({ ...LEDGER.DEFAULT_LEDGER, quota: { day: '2026-12-12', count: 5 } });
  writeFileSync(`${root}/ledger/ledger.json`, '{{{垃圾', 'utf8'); // 实锤坏账
  const led = plugin.readLedger();
  assert.ok(led && typeof led === 'object', '坏账不炸，拿到重建结果');
  assert.deepEqual(led.diary.map((d) => d.file), ['2026-12-11T23_00_00-日记.md'], '日记清单从 diary/ 目录推导');
  assert.deepEqual(led.pearls, [{ diaryFile: '2026-12-11T23_00_00-日记.md', memoryIds: [id] }], '珍珠从日记正文↔l1 词面近似推导');
  assert.deepEqual(led.waterlineNotified, {}, '提醒标记清零');
  assert.equal(led.quota.count, 0, 'quota 不推导（当日计数清零自愈）');
  const back = LEDGER.fromFile(readFileSync(`${root}/ledger/ledger.json`, 'utf8')); // fromFile 对坏账抛错，能 parse=已写回合法台账
  assert.deepEqual(back.pearls, led.pearls);
  rmSync(root, { recursive: true, force: true });
});

test('lg4: 台账无冻结链——l1 冻结不影响台账读写', () => {
  const { root, plugin } = rig();
  plugin.sc.freeze('l1', '测试冻结');
  plugin.saveLedger({ ...LEDGER.DEFAULT_LEDGER, quota: { day: '2026-12-12', count: 999 } });
  assert.equal(plugin.readLedger().quota.count, 999, '冻结门不拦台账（可重建缓存）');
  rmSync(root, { recursive: true, force: true });
});

test('lg5: lint 体检四对象——坏台账不再触发 freeze（退出体检）', () => {
  const { root, plugin } = rig();
  mkdirSync(`${root}/ledger`, { recursive: true });
  writeFileSync(`${root}/ledger/ledger.json`, '{"diary":"not-an-array"}', 'utf8');
  const rep = plugin.runLint({ trigger: 'manual' });
  assert.equal(rep.actions?.freeze ?? null, null, 'ledger 退出体检，坏台账不冻结');
  rmSync(root, { recursive: true, force: true });
});

// ---- F15-D15：台账落盘可读性（格式函数层见 store.test d15e；这里锁真实落盘+读回）----
test('d15e-fs: saveLedger 落盘的 ledger.json 是缩进多行，读回一致', () => {
  const { root, plugin } = rig();
  plugin.saveLedger({ ...LEDGER.DEFAULT_LEDGER, quota: { day: '2026-12-12', count: 5 }, diary: [{ file: '2026-12-11T23_00_00-日记.md', at: '2026-12-11T23:05:00' }] });
  const raw = readFileSync(`${root}/ledger/ledger.json`, 'utf8');
  assert.ok(raw.includes('\n  "diary": ['), '缩进多行');
  assert.equal(raw, JSON.stringify(JSON.parse(raw), null, 2), '规范形式');
  const led = plugin.readLedger();
  assert.equal(led.quota.count, 5);
  assert.equal(led.diary[0].file, '2026-12-11T23_00_00-日记.md');
  rmSync(root, { recursive: true, force: true });
});

// ---- F15-D34：rebuildLedger 纯函数层（推导规则单点锁）----
test('rb1: rebuildLedger 纯函数——文件名时间戳解析不出时兜底 now；正文读不到的日记不硬凑', () => {
  const out = LEDGER.rebuildLedger({
    diaryFiles: ['乱名.md', '2026-12-11T23_00_00-日记.md'],
    diaryTexts: { '乱名.md': '正文 A', '2026-12-11T23_00_00-日记.md': '' },
    memories: [{ id: 'm1', text: '正文 A', status: 'active' }],
    now: '2026-12-12T00:00:00.000Z',
  });
  assert.equal(out.diary.length, 2, '文件都在日记清单里');
  assert.equal(out.diary[0].at, '2026-12-12T00:00:00.000Z', '解析不出 → now 兜底');
  assert.equal(out.diary[1].at, '2026-12-11T23:00:00', '文件名时间戳 → ISO at');
  assert.deepEqual(out.pearls, [{ diaryFile: '乱名.md', memoryIds: ['m1'] }], '正文命中词条的日记正常成珍珠');
  assert.ok(!out.pearls.some((p) => p.diaryFile === '2026-12-11T23_00_00-日记.md'), '正文空的日记不硬凑珍珠');
});
