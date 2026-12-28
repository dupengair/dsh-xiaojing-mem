// tests/persona-card.test.js —— F15-D35 人设生成器（2026-12-24 小主定稿口径）
// 产物 l0_persona/l0.md + 指纹 l0_persona/l0.sig={card, source}；缺失/产物损坏/source 变更 → 重生成；
// 产物不进备份池/导出包；注入只读产物，坏源回退现拼；无手动按钮（/persona/generate 已删）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlugin } from '../../src/index.js';
import { PERSONA_DEFAULT_CARD } from '../../src/store/store-persona-default.js';
import * as L0 from '../../src/store/store-l0.js';

const SRC_OK = '<!-- 上半区 -->\n# 上半区\n上半内容。\n<!-- 下半区 -->\n# 下半区\n下半内容。\n';

const rig = (sourceText = SRC_OK) => {
  const root = mkdtempSync(join(tmpdir(), 'xj-persona-'));
  if (sourceText !== null) {
    mkdirSync(join(root, 'l0_persona'), { recursive: true });
    writeFileSync(join(root, 'l0_persona/persona.source.md'), sourceText);
  }
  const plugin = createPlugin({
    DATA_DIR: root,
    nowClock: () => new Date('2026-12-24T12:00:00'),
    tagSession: '日常对话',
    expander: async () => [],
    lexiconTexts: { freq: '虾皮 10\n', dict: '虾皮\n' },
  });
  return { root, plugin };
};
const cardPath = (root) => join(root, 'l0_persona/l0.md');
const sigPath = (root) => join(root, 'l0_persona/l0.sig');
const cleanup = (root) => rmSync(root, { recursive: true, force: true });

test('pc1: buildCard 纯拼卡 —— 上下半区剥离后紧凑相接（§4.6 注入卡不带空行）', () => {
  assert.equal(L0.buildCard('上半A', '下半B'), '上半A\n下半B');
  assert.equal(L0.buildCard('只有上半', ''), '只有上半');
});

test('pc2: buildCard 单半区超上限 2000 → 拒绝生成（手动改源不经 toFileSource，这里守门；2026-12-28 反馈②口径）', () => {
  const big = 'x'.repeat(2001);
  assert.throws(() => L0.buildCard(big, ''), /超出单区上限 2000/);
});

test('pc3: 装配期自动生成 —— 产物与双指纹在位，注入读产物', () => {
  const { root, plugin } = rig();
  assert.ok(existsSync(cardPath(root)), '产物 l0.md 已生成');
  assert.ok(existsSync(sigPath(root)), '指纹 l0.sig 已生成');
  const card = readFileSync(cardPath(root), 'utf8');
  assert.equal(card, '上半区\n上半内容。\n下半区\n下半内容。', '产物=双半区剥离注释去格式紧凑拼（§4.6）');
  const sig = JSON.parse(readFileSync(sigPath(root), 'utf8'));
  assert.equal(typeof sig.card, 'string');
  assert.equal(typeof sig.source, 'string');
  assert.equal(plugin.getPersonaCard(), card, '注入只读产物文本');
  cleanup(root);
});

test('pc4: 产物缺失 → 注入时现场补生成', () => {
  const { root, plugin } = rig();
  rmSync(cardPath(root), { force: true }); rmSync(sigPath(root), { force: true });
  assert.ok(plugin.getPersonaCard().includes('上半内容'), '注入触发重生成并返回卡');
  assert.ok(existsSync(cardPath(root)), '产物已补');
  cleanup(root);
});

test('pc5: 产物被手改（card 指纹对不上）→ 重生成覆盖', () => {
  const { root, plugin } = rig();
  writeFileSync(cardPath(root), '被人手滑改坏的产物');
  const card = plugin.getPersonaCard();
  assert.ok(card.includes('上半内容'), '损坏产物被重生成');
  assert.equal(card, readFileSync(cardPath(root), 'utf8'));
  cleanup(root);
});

test('pc6: source 变更 → 重生成（source 指纹对不上）', () => {
  const { root, plugin } = rig();
  const before = readFileSync(cardPath(root), 'utf8');
  writeFileSync(join(root, 'l0_persona/persona.source.md'), SRC_OK.replace('上半内容。', '改过的新上半。'));
  const after = plugin.getPersonaCard();
  assert.ok(after.includes('改过的新上半'), 'source 变更被感知，产物随新源重生成');
  assert.notEqual(before, after);
  cleanup(root);
});

test('pc7: 指纹文件损坏 → 不炸，走重生成', () => {
  const { root, plugin } = rig();
  writeFileSync(sigPath(root), '{ not json');
  assert.ok(plugin.getPersonaCard().includes('上半内容'));
  assert.equal(JSON.parse(readFileSync(sigPath(root), 'utf8')).card.length, 64, '指纹已被重生成为合法 JSON');
  cleanup(root);
});

test('pc8: 坏源（双注释缺失）→ 装配不炸、产物不生成、注入回退为空不抛错', () => {
  const { root, plugin } = rig('# 没有注释的坏源');
  assert.ok(!existsSync(cardPath(root)), '坏源不生成产物');
  assert.equal(plugin.getPersonaCard(), '', '回退解析也失败 → 空卡，不炸注入');
  cleanup(root);
});

test('pc9: source 超限 → 生成拒绝，注入回退现拼也拒绝 → 空卡（守卫两处一致）', () => {
  const big = '<!-- 上半区 -->\n' + 'x'.repeat(4001) + '\n<!-- 下半区 -->\n下半\n';
  const { root, plugin } = rig(big);
  assert.ok(!existsSync(cardPath(root)));
  assert.equal(plugin.getPersonaCard(), '');
  cleanup(root);
});

test('pc10: 无 source（净装未写人设）→ 装配不炸，注入默认卡+零落盘（D12 契约翻转，docs/12 §2a）', () => {
  const { root, plugin } = rig(null);
  assert.equal(plugin.personaState(), 'missing', 'D01 磁盘派生：missing');
  const card = plugin.getPersonaCard();
  assert.ok(card.length > 0, '默认卡顶上，注入不被打断');
  assert.equal(card, PERSONA_DEFAULT_CARD, '默认卡=buildCard 剥离口径（F-4.6-D05 与用户卡同构）');
  assert.ok(!card.includes('\n\n'), '剥离口径无连续空行（与 buildCard 产物形态一致）');
  assert.ok(!existsSync(cardPath(root)), '零落盘：产物保持未生成，磁盘等一键生成/手建');
  cleanup(root);
});

test('pc11: 导出包永不含产物 —— export.js 代码行不再引用 persona.md.gz（打包与导入两段均已废止）', async () => {
  // 本用例锁「产物=缓存不进包」的模块口径；注释里的废止记录字样不算引用（滤掉 // 行后查）
  const src = readFileSync(new URL('../../src/migrate/export.js', import.meta.url), 'utf8');
  const code = src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  assert.ok(!code.includes('persona.md.gz'), 'export.js 代码不再产生 persona.md.gz');
});
