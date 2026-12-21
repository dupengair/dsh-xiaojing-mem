// P4 批 L-02：墓碑分家 + archive 隔离区（PF14.5d，2026-12-12 批复：deleted-only 进冷宫 / 不进五保险 / 原 id 回库+留底 / 页签一批全做）
// 通俗：删除记忆=主库只留一张「此人已走」的指路牌（墓碑），原文整条搬进冷宫 archive/<yyyy-mm>.jsonl；
// 恢复=从冷宫按原 id 领回主库（冷宫行留底不删）；彻底清除要二次确认（confirm:true）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as fs from 'node:fs'; // a18 用 fs.writeFileSync——与解构名共存
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlugin } from '../src/index.js';

const ARCH = (root) => `${root}/archive`;
const rowsOf = (root, file) => readFileSync(`${ARCH(root)}/${file}`, 'utf8')
  .split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));

const rig = (over = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'xj-arch-'));
  let clock = new Date('2026-12-12T17:00:00');
  const plugin = createPlugin({
    DATA_DIR: root,
    nowClock: () => clock,
    tagSession: '日常对话',
    lexiconTexts: { freq: '虾皮 10\n', dict: '虾皮\n' },
    ...over,
    ...(over.nowClock ? {} : {}),
  });
  return {
    root,
    plugin,
    setClock: (d) => { clock = d; },
  };
};

const addOne = async (plugin, text) => {
  const r = await plugin.addMemory({ text, importance: 1 });
  assert.equal(r.ok, true, `预备记忆失败：${r.message ?? ''}`);
  return r.id;
};

test('a1: deleteMemory → 主库墓碑轻量化（原文内容字段清空）+ 冷宫落一行', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '小主最爱吃虾皮，无限量供应');
  const r = plugin.deleteMemory(id, '测试删除');
  assert.equal(r.ok, true);
  const m = plugin.getMemories().find((x) => x.id === id);
  assert.equal(m.status, 'deleted');
  assert.equal(m.reason, '测试删除');
  assert.ok(m.deletedAt, '墓碑带删除时间');
  assert.equal(m.text, undefined, '墓碑不留原文');
  const files = readdirSync(ARCH(root)).filter((f) => f.endsWith('.jsonl'));
  assert.equal(files.length, 1);
  assert.equal(rowsOf(root, files[0]).length, 1);
  rmSync(root, { recursive: true, force: true });
});

test('a2: 冷宫 original 深度保全（原文/tag/importance 完整）', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '周末归小鯨监督睡觉');
  plugin.deleteMemory(id, '测深保全');
  const rec = rowsOf(root, readdirSync(ARCH(root))[0])[0];
  assert.equal(rec.original.id, id);
  assert.equal(rec.original.text, '周末归小鯨监督睡觉');
  assert.equal(rec.original.importance, 1);
  assert.ok(rec.deletedAt && rec.reason === '测深保全');
  rmSync(root, { recursive: true, force: true });
});

test('a3: restore → 原 id 回库 active + 原文还原 + 墓碑消失', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '公主抱进安全屋');
  plugin.deleteMemory(id, '测恢复');
  const r = plugin.restore(id);
  assert.equal(r.ok, true);
  const m = plugin.getMemories().find((x) => x.id === id);
  assert.equal(m.status, 'active');
  assert.equal(m.text, '公主抱进安全屋');
  assert.equal(m.deletedAt, undefined, '墓碑字段随恢复清掉');
  rmSync(root, { recursive: true, force: true });
});

test('a4: restore 后冷宫行留底（只增不减）', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '测留底');
  plugin.deleteMemory(id, '删');
  const f = readdirSync(ARCH(root))[0];
  assert.equal(rowsOf(root, f).length, 1);
  plugin.restore(id);
  assert.equal(rowsOf(root, f).length, 1, '恢复不删冷宫行');
  rmSync(root, { recursive: true, force: true });
});

test('a5: restore 冷宫没有的 id → ok:false 带原因', () => {
  const { root, plugin } = rig();
  const r = plugin.restore('mem_none');
  assert.equal(r.ok, false);
  assert.ok(r.reason);
  rmSync(root, { recursive: true, force: true });
});

test('a6: delete 未知 id / 重复删除 → ok:false', async () => {
  const { root, plugin } = rig();
  assert.equal(plugin.deleteMemory('mem_none').ok, false);
  const id = await addOne(plugin, '测重复删');
  assert.equal(plugin.deleteMemory(id).ok, true);
  assert.equal(plugin.deleteMemory(id).ok, false, '墓碑不可再删');
  rmSync(root, { recursive: true, force: true });
});

test('a7: 按月滚动——跨月删除落两个文件', async () => {
  const { root, plugin, setClock } = rig();
  const id1 = await addOne(plugin, '十二月的话');
  plugin.deleteMemory(id1, '滚1');
  setClock(new Date('2027-01-15T10:00:00'));
  const id2 = await addOne(plugin, '一月的话');
  plugin.deleteMemory(id2, '滚2');
  const files = readdirSync(ARCH(root)).filter((f) => f.endsWith('.jsonl')).sort();
  assert.deepEqual(files, ['2026-12.jsonl', '2027-01.jsonl']);
  rmSync(root, { recursive: true, force: true });
});

test('a8: purge 无 confirm 拒绝；confirm:true 清空冷宫', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '测清除');
  plugin.deleteMemory(id, '删');
  assert.equal(plugin.archivePurge({}).ok, false, '缺二次确认必须拒绝');
  assert.equal(readdirSync(ARCH(root)).filter((f) => f.endsWith('.jsonl')).length, 1);
  const r = plugin.archivePurge({ confirm: true });
  assert.equal(r.ok, true);
  assert.equal(existsSync(`${ARCH(root)}/2026-12.jsonl`), false, '清空后月文件移除');
  rmSync(root, { recursive: true, force: true });
});

// F15-D23（2026-12-21 备份机制简化）：purge 前自动快照 snapshot/<毫秒戳>-archive-purge/
test('a16: purge 留底——月卷先快照进 snapshot/ 再删除，返回底片位置', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '测留底');
  plugin.deleteMemory(id, '删');
  const r = plugin.archivePurge({ confirm: true });
  assert.equal(r.ok, true);
  assert.match(r.snapshotDir ?? '', /^snapshot\/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}-archive-purge$/, '返回底片相对路径（毫秒戳）');
  const snapRoot = `${root}/snapshot`;
  const dirs = readdirSync(snapRoot);
  assert.equal(dirs.length, 1, '留底目录恰一份');
  const kept = readdirSync(`${snapRoot}/${dirs[0]}`);
  assert.deepEqual(kept, ['2026-12.jsonl'], '月卷原文入底片');
  const line = readFileSync(`${snapRoot}/${dirs[0]}/2026-12.jsonl`, 'utf8');
  assert.match(line, /测留底/, '底片内容=原月卷原文');
  assert.equal(existsSync(`${ARCH(root)}/2026-12.jsonl`), false, '原月卷已删除');
  rmSync(root, { recursive: true, force: true });
});

test('a17: purge 快照滚动留 20 份（第 21 份挤掉最旧）', async () => {
  const { root, plugin, setClock } = rig();
  for (let n = 0; n < 21; n++) {
    setClock(new Date(`2026-12-12T09:${String(n % 60).padStart(2, '0')}:${String(Math.floor(n / 60)).padStart(2, '0')}Z`)); // UTC 构造（BK-D11）：任意时区解析一致，戳即 09-xx
    const id = await addOne(plugin, `滚动测试 ${n}`);
    plugin.deleteMemory(id, '删');
    plugin.archivePurge({ confirm: true });
  }
  const snapRoot = `${root}/snapshot`;
  const dirs = readdirSync(snapRoot).sort();
  assert.equal(dirs.length, 20, 'snapshot 恰 20 份');
  assert.ok(!dirs[0].startsWith('2026-12-12T09-00'), '最旧一份已被挤掉'); // +08:00 → toISOString 转 UTC：17:00 → 09:00Z
  assert.ok(dirs[0].startsWith('2026-12-12T09-01'), '保留的是较新的 20 份');
  rmSync(root, { recursive: true, force: true });
});

test('a18: purge 底片写入失败 → 中止清除，隔离区原样保留（F15-D26/BK-D02）', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '底片失败保护');
  plugin.deleteMemory(id, '删');
  // 底片写入失败的自然触发：把 snapshot/ 占位成同名文件——mkdirp 对已存在同名文件抛 EEXIST
  fs.writeFileSync(`${root}/snapshot`, '占位：我不是目录'); // 底片写入失败的自然触发：mkdirp 对已存在同名文件抛 EEXIST（readFileSync 顶导已有 fs 命名空间名冲突——archive.test 无 fs 命名空间，见下一行 import 修正）
  const r = plugin.archivePurge({ confirm: true });
  assert.equal(r.ok, false, '底片失败=中止销毁');
  assert.match(r.reason ?? '', /中止清除/, 'reason 如实告知中止');
  assert.equal(r.snapshotDir ?? '', '', '无底片位置');
  assert.equal(existsSync(`${ARCH(root)}/2026-12.jsonl`), true, '隔离区原样保留');
  rmSync(root, { recursive: true, force: true });
});

test('a9: web 三路由——列表 / 恢复 / purge 确认门', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '测 web');
  plugin.deleteMemory(id, '删');
  const list = plugin.web.handle('GET', '/archive');
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].id, id);
  assert.ok(list.items[0].text);
  const rs = plugin.web.handle('POST', '/archive/restore', { id });
  assert.equal(rs.ok, true);
  const pg = plugin.web.handle('POST', '/archive/purge', {});
  assert.equal(pg.status, 400, 'purge 缺 confirm 走确认门');
  const pg2 = plugin.web.handle('POST', '/archive/purge', { confirm: true });
  assert.equal(pg2.ok, true);
  rmSync(root, { recursive: true, force: true });
});

test('a10: lint 顺带报冷宫体量（archiveStats 进报告与返回值）', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '测 lint 报冷宫');
  plugin.deleteMemory(id, '删');
  const r = plugin.runLint({ trigger: 'manual' });
  assert.ok(r.archiveStats, '返回值带冷宫统计');
  assert.ok(r.archiveStats.count >= 1);
  const report = plugin.readLedger().lint.lastReport;
  const txt = plugin.reportIo.read(report);
  assert.match(txt, /隔离区/, '报告文本含冷宫行');
  rmSync(root, { recursive: true, force: true });
});

test('a11: delete 走 writeGuarded 全套保险（备份池留底）', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '测保险');
  plugin.deleteMemory(id, '删');
  const baks = readdirSync(`${root}/l1_memory/loop`).filter((f) => f.endsWith('.bak'));
  assert.ok(baks.length >= 1);
  rmSync(root, { recursive: true, force: true });
});

test('a12: 恢复后再删 → 同月冷宫追加第二行（原记录留底）', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '反复横跳');
  plugin.deleteMemory(id, '一删');
  plugin.restore(id);
  plugin.deleteMemory(id, '二删');
  const f = readdirSync(ARCH(root))[0];
  const rows = rowsOf(root, f);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].reason, '一删');
  assert.equal(rows[1].reason, '二删');
  rmSync(root, { recursive: true, force: true });
});
