// P4 批 L-02 → F15-D34 软删模型重写（2026-12-22 小主拍板：删除=原地改 status:'deleted'，
// archive/ 冷宫·月卷·底片三概念废止；隔离区=deleted 过滤视图；彻底清除=物理删+snapshot 留底）。
// 通俗：删除记忆=条目原地贴「已删除」标签（原文与全部字段原地保留）；恢复=撕标签改回 active；
// 彻底清除要二次确认（confirm:true），清除前被删条目子集留底进 snapshot/（F15-D35 讨论A：整层快照废止；滚动留 20 份）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { createPlugin } from '../../src/index.js';

const rig = (over = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'xj-arch-'));
  let clock = new Date('2026-12-12T17:00:00');
  const plugin = createPlugin({
    DATA_DIR: root,
    nowClock: () => clock,
    tagSession: '日常对话',
    lexiconTexts: { freq: '虾皮 10\n', dict: '虾皮\n' },
    ...over,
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

test('a1: deleteMemory → 原地软删（status/reason/deletedAt 同层，原文保留）', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '小主最爱吃虾皮，无限量供应');
  const r = plugin.deleteMemory(id, '测试删除');
  assert.equal(r.ok, true);
  const m = plugin.getMemories().find((x) => x.id === id);
  assert.equal(m.status, 'deleted');
  assert.equal(m.reason, '测试删除');
  assert.ok(m.deletedAt, '软删带删除时间');
  assert.equal(m.text, '小主最爱吃虾皮，无限量供应', '原文原地保留（软删≠清字段）');
  assert.equal(existsSync(`${root}/archive`), false, 'archive/ 冷宫废止，不再产生该目录');
  rmSync(root, { recursive: true, force: true });
});

test('a2: 软删条目字段原地保全（原文/tag/importance 全部不动，只加删除元数据）', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '周末归小鯨监督睡觉');
  plugin.deleteMemory(id, '测保全');
  const rec = plugin.getMemories().find((x) => x.id === id);
  assert.equal(rec.text, '周末归小鯨监督睡觉');
  assert.equal(rec.importance, 1);
  assert.ok(rec.deletedAt && rec.reason === '测保全');
  rmSync(root, { recursive: true, force: true });
});

test('a3: restore → 原 id 改回 active + 原文原样 + 删除元数据清掉', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '公主抱进安全屋');
  plugin.deleteMemory(id, '测恢复');
  const r = plugin.restore(id);
  assert.equal(r.ok, true);
  const m = plugin.getMemories().find((x) => x.id === id);
  assert.equal(m.status, 'active');
  assert.equal(m.text, '公主抱进安全屋', '原文从未离开主库');
  assert.equal(m.deletedAt, undefined, '删除元数据随恢复清掉');
  assert.equal(m.reason, undefined, '删除原因随恢复清掉');
  rmSync(root, { recursive: true, force: true });
});

test('a4: 软删/恢复全程无 archive/ 月卷（旧文件级隔离区废止）', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '测无月卷');
  plugin.deleteMemory(id, '删');
  plugin.restore(id);
  assert.equal(existsSync(`${root}/archive`), false, '全程不产生 archive/');
  rmSync(root, { recursive: true, force: true });
});

test('a5: restore 没删过的 id → ok:false 带原因', () => {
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
  assert.equal(plugin.deleteMemory(id).ok, false, '已 deleted 不可再删');
  rmSync(root, { recursive: true, force: true });
});

test('a7: 删除时间戳随时钟走——跨月删除各自带 deletedAt（原地记录，不再落月卷）', async () => {
  const { root, plugin, setClock } = rig();
  const id1 = await addOne(plugin, '十二月的话');
  plugin.deleteMemory(id1, '滚1');
  setClock(new Date('2027-01-15T10:00:00'));
  const id2 = await addOne(plugin, '一月的话');
  plugin.deleteMemory(id2, '滚2');
  const m1 = plugin.getMemories().find((x) => x.id === id1);
  const m2 = plugin.getMemories().find((x) => x.id === id2);
  assert.match(m1.deletedAt, /^2026-12-/);
  assert.match(m2.deletedAt, /^2027-01-/);
  rmSync(root, { recursive: true, force: true });
});

test('a8: purge 无 confirm 拒绝；confirm:true 物理删除全部 deleted 条目', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '测清除');
  plugin.deleteMemory(id, '删');
  assert.equal(plugin.archivePurge({}).ok, false, '缺二次确认必须拒绝');
  assert.ok(plugin.getMemories().some((m) => m.id === id), '未确认前软删条目还在主库');
  const r = plugin.archivePurge({ confirm: true });
  assert.equal(r.ok, true);
  assert.equal(plugin.getMemories().some((m) => m.id === id), false, '确认后条目物理移除');
  rmSync(root, { recursive: true, force: true });
});

// F15-D35（2026-12-24 小主批复·讨论A）：purge 留底口径=只留被删条目（整层快照废止）
// 底片格式固化（2026-12-24 小主重申，禁止回退行式 jsonl）：被删条目.json=JSON 数组、与 l1.json 同规格
// （合法 l1 片段，D29 设计原则「手动恢复=纯拷贝粘贴，不提供恢复脚本」）。
test('a16: purge 留底——被删条目子集存 json 数组+manifest 进 snapshot/ 再物理删除，返回底片位置', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '测留底');
  plugin.deleteMemory(id, '删');
  const r = plugin.archivePurge({ confirm: true });
  assert.equal(r.ok, true);
  assert.match(String(r.snapshot ?? ''), /snapshot[\\/].*purge-l1$/, '返回底片位置（毫秒戳-purge-l1）');
  const dirs = readdirSync(`${root}/snapshot`);
  assert.equal(dirs.length, 1, '留底目录恰一份');
  const kept = readdirSync(`${root}/snapshot/${dirs[0]}`);
  assert.ok(kept.includes('被删条目.json'), '被删条目子集入底片（json 数组形态）');
  assert.ok(kept.includes('manifest.json'), 'manifest 记条数/时间');
  const body = JSON.parse(readFileSync(`${root}/snapshot/${dirs[0]}/被删条目.json`, 'utf8'));
  assert.ok(Array.isArray(body) && body.some((m) => JSON.stringify(m).includes('测留底')), '底片=数组且含被删的那条');
  assert.ok(!kept.includes('l1.json') && !kept.includes('被删条目.jsonl'), '整层快照废止+行式 jsonl 不许回潮');
  rmSync(root, { recursive: true, force: true });
});

test('a17: purge 快照滚动留 20 份（第 21 份挤掉最旧）', async () => {
  const { root, plugin, setClock } = rig();
  for (let n = 0; n < 21; n++) {
    setClock(new Date(`2026-12-12T09:${String(n % 60).padStart(2, '0')}:${String(Math.floor(n / 60)).padStart(2, '0')}Z`)); // UTC 构造（BK-D11）
    const id = await addOne(plugin, `滚动测试 ${n}`);
    plugin.deleteMemory(id, '删');
    plugin.archivePurge({ confirm: true });
  }
  const dirs = readdirSync(`${root}/snapshot`).sort();
  assert.equal(dirs.length, 20, 'snapshot 恰 20 份');
  assert.ok(!dirs[0].startsWith('2026-12-12T09-00'), '最旧一份已被挤掉');
  assert.ok(dirs[0].startsWith('2026-12-12T09-01'), '保留的是较新的 20 份');
  rmSync(root, { recursive: true, force: true });
});

// F15-R4（拍板 ①A）：中止清除语义恢复（BK-D02），留底失败=销毁取消（原 F15-D26「不阻塞」作废）
test('a18: purge 底片写入失败 → 中止销毁（BK-D02 防线，F15-R3-D34-02 拍板 A 恢复）', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '底片失败保护');
  plugin.deleteMemory(id, '删');
  writeFileSync(`${root}/snapshot`, '占位：我不是目录'); // 快照建目录失败的自然触发：mkdir 对同名文件抛 EEXIST
  const r = plugin.archivePurge({ confirm: true });
  assert.equal(r.ok, false, '留底失败必须中止销毁（数据安全语义）');
  assert.match(String(r.reason ?? ''), /中止清除/, '失败原因可读');
  assert.equal(plugin.getMemories().some((m) => m.id === id && m.status === 'deleted'), true, '软删条目原样保留');
  rmSync(root, { recursive: true, force: true });
});

// F15-R3-D34-03 收尾（cc 测试债）：l1 冻结态 purge → 写入被拒不产生半截清除（条目原样保留）
test('a19: l1 冻结状态下 purge → 中止并 ok:false（冻结层不可写，销毁不落成）', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '冻结态清除保护');
  plugin.deleteMemory(id, '删');
  plugin.sc.freeze('l1', '测试冻结');
  const r = plugin.archivePurge({ confirm: true });
  assert.equal(r.ok, false, '冻结层写入失败 → 销毁中止');
  assert.match(String(r.reason ?? ''), /物理删除失败/, '失败原因可读（BK-D09 防线文案）');
  assert.equal(plugin.getMemories().some((m) => m.id === id && m.status === 'deleted'), true, '软删条目原样保留');
  rmSync(root, { recursive: true, force: true });
});

test('a9: web 三路由——列表 / 恢复 / purge 确认门', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '测 web');
  plugin.deleteMemory(id, '删');
  const list = plugin.web.handle('GET', '/archive');
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].id, id);
  assert.ok(list.items[0].text, '隔离区视图给原文预览（软删原文在场）');
  const rs = plugin.web.handle('POST', '/archive/restore', { id });
  assert.equal(rs.ok, true);
  const pg = plugin.web.handle('POST', '/archive/purge', {});
  assert.equal(pg.status, 400, 'purge 缺 confirm 走确认门');
  const pg2 = plugin.web.handle('POST', '/archive/purge', { confirm: true });
  assert.equal(pg2.ok, true);
  rmSync(root, { recursive: true, force: true });
});

test('a10: lint 顺带报软删体量（archiveStats 进报告与返回值）', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '测 lint 报隔离区');
  plugin.deleteMemory(id, '删');
  const r = plugin.runLint({ trigger: 'manual' });
  assert.ok(r.archiveStats, '返回值带软删统计');
  assert.ok(r.archiveStats.count >= 1);
  const report = plugin.readLedger().lint.lastReport;
  const txt = plugin.reportIo.read(report);
  assert.match(txt, /隔离区/, '报告文本含隔离区行');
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

test('a12: 恢复后再删 → 同条原地二次软删（reason/deletedAt 更新为最新一次）', async () => {
  const { root, plugin } = rig();
  const id = await addOne(plugin, '反复横跳');
  plugin.deleteMemory(id, '一删');
  plugin.restore(id);
  plugin.deleteMemory(id, '二删');
  const recs = plugin.getMemories().filter((m) => m.id === id);
  assert.equal(recs.length, 1, '原地软删不产生第二条');
  assert.equal(recs[0].status, 'deleted');
  assert.equal(recs[0].reason, '二删', '删除元数据=最新一次');
  rmSync(root, { recursive: true, force: true });
});
