// P2 批 C-13：台账（ledger）纳入 writeGuarded 体系 —— 全套待遇
// PF14.5b 执行单（CR 执行.md，2026-12-12 批复：三疑点全按推荐——备份池平级目录/lint 五对象/traces 维持裸写）
// 台账=ledger.json（行为记账本：日记/珍珠/配额/lint 记录），损坏会带崩珍珠核对与漏写检测——配齐四层同款保险
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtempSync, existsSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlugin } from '../src/index.js';
import * as LEDGER from '../src/store/store-ledger.js';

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

test('lg1: saveLedger 走安全通道——主文件+sig 指纹侧车齐备，读回一致', () => {
  const { root, plugin } = rig();
  plugin.saveLedger({ ...LEDGER.DEFAULT_LEDGER, quota: { day: '2026-12-12', count: 5 } });
  assert.ok(existsSync(`${root}/ledger/ledger.json`));
  assert.ok(existsSync(`${root}/ledger/ledger.sig`)); // 指纹侧车=全套待遇的核心标志
  const led = plugin.readLedger();
  assert.equal(led.quota.count, 5);
  rmSync(root, { recursive: true, force: true });
});

test('lg2: 内容变更时备份池留底（ledger-loop 一份带伴随指纹）', () => {
  const { root, plugin } = rig();
  plugin.saveLedger({ ...LEDGER.DEFAULT_LEDGER, quota: { day: '2026-12-12', count: 5 } });
  plugin.saveLedger({ ...LEDGER.DEFAULT_LEDGER, quota: { day: '2026-12-12', count: 6 } }); // 变更 → 备份 200 版
  const baks = fs.readdirSync(`${root}/ledger/loop`).filter((f) => f.endsWith('.bak'));
  assert.equal(baks.length, 1);
  assert.ok(existsSync(`${root}/ledger/loop/${baks[0]}.sig`));
  rmSync(root, { recursive: true, force: true });
});

test('lg3: ledger 损坏 → 读取自动恢复（主文件修复+旧版进 quar 留底）', () => {
  const { root, plugin } = rig();
  plugin.saveLedger({ ...LEDGER.DEFAULT_LEDGER, quota: { day: '2026-12-12', count: 5 } });
  plugin.saveLedger({ ...LEDGER.DEFAULT_LEDGER, quota: { day: '2026-12-12', count: 6 } }); // 备份池存 200 版
  writeFileSync(`${root}/ledger/ledger.json`, '{{{垃圾', 'utf8'); // 实锤损坏
  const led = plugin.readLedger();
  assert.ok(led && typeof led === 'object');
  assert.equal(led.quota.count, 5); // 恢复出最近健康版
  const back = LEDGER.fromFile(readFileSync(`${root}/ledger/ledger.json`, 'utf8'));
  assert.equal(back.quota.count, 5); // 盘上主文件已修复
  assert.equal(fs.readdirSync(`${root}/ledger/quar`).filter((f) => f.endsWith('.quar')).length, 1); // 坏版留底
  rmSync(root, { recursive: true, force: true });
});

test('lg4: ledger 冻结 → saveLedger 拒写（问题层冻结语义）', () => {
  const { root, plugin } = rig();
  plugin.saveLedger({ ...LEDGER.DEFAULT_LEDGER });
  plugin.sc.freeze('ledger', '测试冻结');
  const r = plugin.saveLedger({ ...LEDGER.DEFAULT_LEDGER, quota: { day: '2026-12-12', count: 999 } });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'frozen');
  const led = plugin.readLedger();
  assert.notEqual(led.quota.count, 999); // 冻结期写入不落盘
  rmSync(root, { recursive: true, force: true });
});

test('lg5: lint 全层体检纳入 ledger（五对象）——损坏台账被体检揪出', () => {
  const { root, plugin } = rig();
  plugin.saveLedger({ ...LEDGER.DEFAULT_LEDGER });
  writeFileSync(`${root}/ledger/ledger.json`, '{"diary":"not-an-array"}', 'utf8'); // 合法 JSON 但键型坏
  const rep = plugin.runLint({ trigger: 'manual' });
  assert.ok(rep.actions?.freeze, '体检应发现损坏并冻结');
  assert.equal(rep.actions.freeze.layer, 'ledger');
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
