// P3 批 L-01：L3 旁听接线 + 切片滚动（PF14.5c，2026-12-12 批复：observe / 2000 条或 1MB / l3/stream/l3.001.jsonl）
// L3=旁听日志：把我们每轮对话原文记下来的保险层（L1/L2 全坏了还能找回事实）。
// 两段接力：本批=插件侧入口+滚动；宿主 chatEvents(agent/inbox/inserted) 挂载=装机实测阶段。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtempSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlugin } from '../../src/index.js';
import * as L3 from '../../src/store/store-l3.js';

const rig = (over = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'xj-l3obs-'));
  const plugin = createPlugin({
    DATA_DIR: root,
    nowClock: () => new Date('2026-12-12T16:00:00'),
    tagSession: '日常对话',
    lexiconTexts: { freq: '虾皮 10\n', dict: '虾皮\n' },
    ...over,
  });
  return { root, plugin };
};

test('b1: observe 一条 → l3.json 落盘含四键行，readGuarded 读回一致', () => {
  const { root, plugin } = rig();
  const r = plugin.observe({ role: 'user', text: '小主说今天去看海' });
  assert.equal(r.ok, true);
  const body = plugin.sc.readGuarded('l3').body;
  assert.equal(body.rows.length, 1);
  const row = body.rows[0];
  for (const k of ['at', 'session', 'role', 'text']) assert.ok(row[k] !== undefined, k);
  assert.equal(row.role, 'user');
  assert.equal(row.text, '小主说今天去看海');
  assert.equal(row.session, '日常对话'); // 缺省=壳 tagSession
  rmSync(root, { recursive: true, force: true });
});

test('b2: 2000 条滚动 → 当前文件归档 stream/l3.001.jsonl，新文件只含最新一条', () => {
  const { root, plugin } = rig();
  for (let i = 0; i < 1999; i++) plugin.observe({ role: 'user', text: `旧话 ${i}` }); // 1999 条：不滚
  assert.equal(existsSync(`${root}/l3_session/history`), false);
  const r = plugin.observe({ role: 'user', text: '压垮的一句' }); // 第 2000 条后写满 → 滚
  assert.equal(r.ok, true);
  assert.ok(r.rolled, '应返回归档路径');
  const files = fs.readdirSync(`${root}/l3_session/history`).filter((f) => f.endsWith('.jsonl'));
  assert.deepEqual(files, ['l3.001.jsonl']);
  const arch = L3.fromFile(readFileSync(`${root}/l3_session/history/l3.001.jsonl`, 'utf8'));
  assert.equal(arch.rows.length, 1999); // 归档=写满前那一版的完整字节（第 2000 条进新本，零丢失）
  assert.equal(arch.rows[1998].text, '旧话 1998');
  const cur = plugin.sc.readGuarded('l3').body; // 新本第一行=本轮这句
  assert.equal(cur.rows.length, 1);
  assert.equal(cur.rows[0].text, '压垮的一句');
  plugin.observe({ role: 'assistant', text: '新本子第二句' });
  assert.equal(plugin.sc.readGuarded('l3').body.rows.length, 2);
  rmSync(root, { recursive: true, force: true });
});

test('b3: 1MB 阈值滚动（先到先滚的字节路）', () => {
  const { root, plugin } = rig();
  const chunk = '海'.repeat(60 * 1024); // 每条约 60KB（utf8 3 字节/字 ≈180KB？→ 用 6KB 字符控制）
  for (let i = 0; i < 8; i++) plugin.observe({ role: 'user', text: chunk }); // 8×~180KB ≈ 1.4MB → 应滚
  assert.equal(fs.readdirSync(`${root}/l3_session/history`).filter((f) => f.endsWith('.jsonl')).length, 1, '1MB 先到先滚');
  rmSync(root, { recursive: true, force: true });
});

test('b4: l3Stats 口径 = 当前 + 归档逐文件行数（不含 _meta 行）', () => {
  const { root, plugin } = rig();
  for (let i = 0; i < 2000; i++) plugin.observe({ role: 'user', text: `x${i}` }); // 滚一卷（第 2000 条进新卷）
  plugin.observe({ role: 'user', text: '新卷第二句' });
  const s = plugin.l3Stats();
  assert.equal(s.archivedFiles, 1);
  assert.equal(s.archived, 1999);
  assert.equal(s.current, 2);
  assert.equal(s.total, 2001);
  rmSync(root, { recursive: true, force: true });
});

test('b5: 未 observe 时无 l3 文件、l3Stats 全零、装配不炸', () => {
  const { root, plugin } = rig();
  assert.equal(existsSync(`${root}/l3_session/l3.json`), false);
  const s = plugin.l3Stats();
  assert.deepEqual(s, { current: 0, archivedFiles: 0, archived: 0, total: 0 });
  rmSync(root, { recursive: true, force: true });
});

test('b6: observe 走 writeGuarded 全套保险（F15-D24 备份分层：l3 只进 daily 不进 loop）', () => {
  const { root, plugin } = rig();
  plugin.observe({ role: 'user', text: '第一句' });
  plugin.observe({ role: 'user', text: '第二句' }); // 内容变更 → 旧版进 daily
  const loopBaks = existsSync(`${root}/l3_session/loop`)
    ? fs.readdirSync(`${root}/l3_session/loop`).filter((f) => f.endsWith('.bak'))
    : [];
  assert.equal(loopBaks.length, 0, 'l3 已退出 loop（备份分层）：目录无 .bak 留底');
  const daily = fs.readdirSync(`${root}/l3_session/daily`).filter((f) => f.endsWith('.bak'));
  assert.equal(daily.length, 1, 'l3 旧版进 daily');
  rmSync(root, { recursive: true, force: true });
});

test('b7: web 状态条数展示真数（不再是写死 0）', () => {
  const { root, plugin } = rig();
  plugin.observe({ role: 'user', text: '一句' });
  plugin.observe({ role: 'assistant', text: '一句' });
  const o = plugin.web.handle('GET', '/overview');
  assert.equal(o.layers.l3, 2);
  rmSync(root, { recursive: true, force: true });
});

test('b8: observe 抛错不炸主流程（返回 ok:false，旁听绝不反伤对话）', () => {
  const { root, plugin } = rig();
  const broken = plugin.observe({ role: 'user' }); // 缺 text → 内部容错路径
  assert.equal(broken.ok, false);
  assert.ok(broken.reason, '带原因返回');
  rmSync(root, { recursive: true, force: true });
});
