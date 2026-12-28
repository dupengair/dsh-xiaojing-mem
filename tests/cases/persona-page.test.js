// tests/cases/persona-page.test.js —— 记录11 §4.4b 强语义人格页验收标准（2026-12-28，TDD 用例从验收标准长出）
// 覆盖：parseFileSource 三元组 / GET 零副作用 / 半区保存（字节不变·乐观锁·合体守卫·短路·CRLF 归一）
// / 半区恢复默认（confirm 门） / 非 ok 态拒绝 / web 路由转发。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlugin } from '../../src/index.js';
import { PERSONA_DEFAULT_SOURCE, personaDefaultParts } from '../../src/store/store-persona-default.js';
import * as L0 from '../../src/store/store-l0.js';

const HEAD = '<!-- 用户自写头注释，不许丢 -->\n';
const SRC_OK = `${HEAD}<!-- 上半区开始 -->\n上半内容甲。\n<!-- 上半区结束 -->\n<!-- 下半区开始 -->\n下半内容乙。\n<!-- 下半区结束 -->\n`;
const SRC_OLD = `${HEAD}<!-- 上半区 -->\n旧格式上半。\n<!-- 下半区 -->\n旧格式下半。\n`;

const rig = (sourceText = null) => {
  const root = mkdtempSync(join(tmpdir(), 'xj-persona-page-'));
  if (sourceText !== null) {
    mkdirSync(join(root, 'l0_persona'), { recursive: true });
    writeFileSync(join(root, 'l0_persona/persona.source.md'), sourceText);
  }
  const plugin = createPlugin({
    DATA_DIR: root,
    nowClock: () => new Date('2026-12-28T12:00:00'),
    tagSession: '日常对话',
    expander: async () => [],
    lexiconTexts: { freq: '虾皮 10\n', dict: '虾皮\n' },
  });
  return { root, plugin };
};
const srcPath = (root) => join(root, 'l0_persona/persona.source.md');
const cleanup = (root) => rmSync(root, { recursive: true, force: true });
const shaOk = (r) => r.baseHash; // GET 回执里的乐观锁指纹

test('parseFileSource 三元组：head=标记前原文，往返重组字节不变（§4.4a-08）', () => {
  const { head, top, bottom } = L0.parseFileSource(SRC_OK);
  assert.equal(head, HEAD);
  assert.equal(top, '上半内容甲。');
  assert.equal(bottom, '下半内容乙。');
  assert.equal(head + L0.toFileSource(top, bottom), SRC_OK, '重组=原文');
  assert.deepEqual(L0.fromFileSource(SRC_OK), { top: '上半内容甲。', bottom: '下半内容乙。' }, '旧口子兼容');
  assert.throws(() => L0.parseFileSource('# 坏源'), /分区标记缺失或顺序不对/);
});

test('§4.6：旧双标记兼容解析 + 保存重写落新四标记（装机版无损升级）', () => {
  const { root, plugin } = rig(SRC_OLD);
  assert.deepEqual(L0.fromFileSource(SRC_OLD), { top: '旧格式上半。', bottom: '旧格式下半。' });
  const g = plugin.personaGetSource();
  const r = plugin.personaSave({ half: 'top', content: '升级后的上半。', baseHash: g.baseHash });
  assert.equal(r.ok, true);
  const after = readFileSync(srcPath(root), 'utf8');
  assert.ok(after.includes('<!-- 上半区开始 -->'), '保存重写后落 v1.5 四标记');
  assert.ok(!after.includes('<!-- 上半区 -->\n'), '旧标记行不再出现在盘文');
  assert.ok(after.includes('旧格式下半。'), '未编辑半区内容平移');
  cleanup(root);
});

test('§4.6：stripForCard 剥注释/去格式——独立行·行内·跨行注释·标题符·强调·分隔线·空行', () => {
  const src = [
    '<!-- 独立行注释 -->',
    '## 一、关系',
    '<!-- 块注释开始',
    '跨行内容也剥 -->正文一行 <!-- 行内 --> 续写。',
    '**强调词**和*斜体*保留文字。',
    '---',
    '注释后的正文。<!-- 尾注释 -->',
    '',
    '### 小标题',
    '末行。',
  ].join('\n');
  assert.equal(
    L0.stripForCard(src),
    '一、关系\n正文一行 续写。\n强调词和斜体保留文字。\n注释后的正文。\n小标题\n末行。',
  );
});

test('§4.6：字数守卫非注释口径——注释堆到 4000+ 不占额，有效字超限才拒（2026-12-28 反馈②：单半区 2000 上限）', () => {
  const { root, plugin } = rig(SRC_OK);
  const g = plugin.personaGetSource();
  const pad = '<!-- '.concat('絮叨注释。', ' -->\n').repeat(900); // ~14000 字符的注释
  const r = plugin.personaSave({ half: 'top', content: `${pad}有效正文九个字。`, baseHash: g.baseHash });
  assert.equal(r.ok, true, '整半区都是注释→有效字≈9，放行');
  const g2 = plugin.personaGetSource();
  const r2 = plugin.personaSave({ half: 'top', content: '长'.repeat(2001), baseHash: shaOk(g2) });
  assert.equal(r2.ok, false);
  assert.match(r2.reason, /超出单区上限 2000 字/);
  assert.equal(readFileSync(srcPath(root), 'utf8').includes('有效正文九个字'), true, '拒存盘上不变');
  cleanup(root);
});

test('验收6: GET /persona/source 对坏文件零副作用——不冻结不覆盖不报错', () => {
  const { root, plugin } = rig('# 手改坏的源，标记没了\n');
  const before = readFileSync(srcPath(root), 'utf8');
  const r = plugin.personaGetSource();
  assert.equal(r.ok, true);
  assert.equal(r.state, 'bad');
  assert.equal(r.top, null);
  assert.equal(readFileSync(srcPath(root), 'utf8'), before, '盘上不变');
  assert.equal(plugin.sc.status('l0').mode, 'normal', '未触发冻结');
  cleanup(root);
});

test('验收1: ok 态保存上半区→下半区与头注释字节不变+sig 更新+回执 srcPath', () => {
  const { root, plugin } = rig(SRC_OK);
  const g = plugin.personaGetSource();
  const r = plugin.personaSave({ half: 'top', content: '改过的上半区。', baseHash: shaOk(g) });
  assert.equal(r.ok, true);
  assert.ok(String(r.srcPath).endsWith('persona.source.md'), '回执带 srcPath');
  const after = readFileSync(srcPath(root), 'utf8');
  assert.ok(after.includes('改过的上半区。'));
  assert.ok(after.includes(HEAD.trim()), '头注释保留（§4.4a-08）');
  assert.ok(after.includes('下半内容乙。'), '另一半小时不动');
  const sig = readFileSync(join(root, 'l0_persona/persona.source.sig'), 'utf8');
  assert.ok(sig.trim().length > 0, 'sig 侧车在（writeGuarded 全链）');
  cleanup(root);
});

test('验收2: 单半区超 2000 拒绝+盘上不变；含分区标记行 400 人话（2026-12-28 反馈②口径）', () => {
  const { root, plugin } = rig(SRC_OK);
  const g = plugin.personaGetSource();
  const big = '长'.repeat(2001);
  const r1 = plugin.personaSave({ half: 'top', content: big, baseHash: shaOk(g) });
  assert.equal(r1.ok, false);
  assert.match(r1.reason, /超出单区上限 2000 字/);
  assert.equal(readFileSync(srcPath(root), 'utf8'), SRC_OK, '盘上不变');
  const r2 = plugin.personaSave({ half: 'top', content: 'x <!-- 下半区开始 --> y', baseHash: shaOk(g) });
  assert.equal(r2.ok, false);
  assert.match(r2.reason, /分区标记/);
  cleanup(root);
});

test('验收3: 非 ok 态 save/reset 拒绝+reset 无 confirm 拒+half/content 参数校验', () => {
  const { root, plugin } = rig('# 坏源');
  assert.equal(plugin.personaSave({ half: 'top', content: 'x', baseHash: 'a' }).ok, false, 'bad 态拒存');
  assert.equal(plugin.personaResetSource({ half: 'top', confirm: true }).ok, false, 'bad 态拒重置');
  cleanup(root);
  const rig2 = rig(SRC_OK);
  const { plugin: p2 } = rig2;
  assert.equal(p2.personaResetSource({ half: 'top' }).ok, false, '无 confirm 拒');
  assert.match(p2.personaResetSource({ half: 'top' }).reason, /二次确认/);
  assert.equal(p2.personaSave({ half: 'middle', content: 'x', baseHash: 'a' }).ok, false, 'half 白名单');
  assert.equal(p2.personaSave({ half: 'top', content: 42, baseHash: 'a' }).ok, false, 'content 类型');
  assert.match(p2.personaSave({ half: 'top', content: 42, baseHash: 'a' }).reason, /必须是文本/);
  cleanup(rig2.root);
});

test('验收4: 手改文件后首次保存→冻结人话；arm 后重存成功', () => {
  const { root, plugin } = rig(SRC_OK);
  // 先走一次真写入的合法保存，让 sig 侧车锚定（手改检测的前提=有指纹可比；同内容保存会短路不落盘）
  const g0 = plugin.personaGetSource();
  assert.equal(plugin.personaSave({ half: 'top', content: `${g0.top}锚`, baseHash: g0.baseHash }).ok, true);
  writeFileSync(srcPath(root), SRC_OK.replace('上半内容甲。', '手改的上半区。')); // 插件外手改
  const g = plugin.personaGetSource();
  assert.equal(g.modified, true, 'GET 亮出「文件在插件外被改过」');
  const r = plugin.personaSave({ half: 'bottom', content: '下半新内容。', baseHash: g.baseHash });
  assert.equal(r.ok, false, '门口预检判 unclear 冻结拒写');
  plugin.sc.arm('l0'); // 武装待解冻（下一次写入自动恢复）
  const r2 = plugin.personaSave({ half: 'bottom', content: '下半新内容。', baseHash: g.baseHash });
  assert.equal(r2.ok, true, 'arm 后重存成功');
  assert.ok(readFileSync(srcPath(root), 'utf8').includes('下半新内容。'));
  cleanup(root);
});

test('验收4b（cc-R11-2 红转绿）：modified+normal（未冻结）先 arm→保存一次成功（UI 真实顺序）', () => {
  const { root, plugin } = rig(SRC_OK);
  const g0 = plugin.personaGetSource();
  assert.equal(plugin.personaSave({ half: 'top', content: `${g0.top}锚`, baseHash: g0.baseHash }).ok, true, '先真写一次锚定 sig');
  writeFileSync(srcPath(root), SRC_OK.replace('上半内容甲。', '手改的上半区。'));
  const g = plugin.personaGetSource();
  assert.equal(g.modified, true);
  assert.equal(g.l0.mode, 'normal', '关键前提：modified 但尚未冻结（门口预检还没跑过）');
  plugin.sc.arm('l0'); // UI 顺序：用户在人格页点「确认解冻」
  const r = plugin.personaSave({ half: 'top', content: '以我框里的为准。', baseHash: g.baseHash });
  // 修复前：armed 只在 mode!=='normal' 被消费——这里门口预检 unclear→就地冻结拒写，前端谎报后第一次保存必败
  assert.equal(r.ok, true, 'arm 消费 defrost：normal 态也放行一次门口预检（写入+重锚）');
  assert.ok(readFileSync(srcPath(root), 'utf8').includes('以我框里的为准。'));
  cleanup(root);
});

test('验收5: persona_edit 式外部改动后旧 baseHash 保存→400 要求刷新（乐观锁）', () => {
  const { root, plugin } = rig(SRC_OK);
  const g = plugin.personaGetSource();
  writeFileSync(srcPath(root), SRC_OK.replace('下半内容乙。', '对话侧小鯨改的。')); // 模拟对话编辑
  const r = plugin.personaSave({ half: 'top', content: '新上半。', baseHash: g.baseHash });
  assert.equal(r.ok, false);
  assert.equal(r.stale, true);
  assert.match(r.reason, /在别处被改过/); // cc-R11-7：stale=显式二段确认（保留编辑区+最新基线），不再是「请刷新」死路
  cleanup(root);
});

test('cc-R11-8①：web 投影不丢错误体字段——save stale 透传 stale/reason（W6① 投影丢字段教训）', async () => {
  const { createWeb } = await import('../../src/web.js');
  const { root, plugin } = rig(SRC_OK);
  const web = createWeb(plugin);
  const g = plugin.personaGetSource();
  writeFileSync(srcPath(root), SRC_OK.replace('下半内容乙。', '对话侧改的。'));
  const res = await web.handle('POST', '/persona/save', { half: 'top', content: '新上半。', baseHash: g.baseHash });
  assert.equal(res.ok, false);
  assert.equal(res.stale, true, 'stale 字段必须穿投影活着（前端 stale 分支靠它）');
  assert.match(String(res.reason), /在别处被改过/);
  assert.equal(res.status ?? 400, 400);
  cleanup(root);
});

test('cc-R11-3 验收10 补强：CRLF 首存后盘文无 \\r（head 一并归一）', () => {
  const crlf = `# 记事本写的头\r\n${SRC_OK.replace(/\n/g, '\r\n')}`;
  const { root, plugin } = rig(crlf);
  const g = plugin.personaGetSource();
  assert.ok(!g.head.includes('\r'), 'head 归一');
  assert.equal(plugin.personaSave({ half: 'bottom', content: '下半新。', baseHash: g.baseHash }).ok, true);
  const after = readFileSync(srcPath(root), 'utf8');
  assert.ok(!after.includes('\r'), '盘文混合行尾清零');
  cleanup(root);
});

test('验收7: reset→对应半区回默认模板+另一半小时不动+回执 srcPath', () => {
  const { root, plugin } = rig(SRC_OK);
  const r = plugin.personaResetSource({ half: 'bottom', confirm: true });
  assert.equal(r.ok, true);
  assert.ok(String(r.srcPath).endsWith('persona.source.md'), '回执带 srcPath（分隔符随平台）');
  const after = readFileSync(srcPath(root), 'utf8');
  assert.ok(after.includes(personaDefaultParts().bottom.split('\n')[0]), '下半区=默认模板');
  assert.ok(after.includes('上半内容甲。'), '上半区不动');
  cleanup(root);
});

test('验收8: 未修改短路——同内容保存回成功且不滚新备份', () => {
  const { root, plugin } = rig(SRC_OK);
  const g = plugin.personaGetSource();
  const loopBefore = readdirLen(join(root, 'l0_persona/loop'));
  const r = plugin.personaSave({ half: 'top', content: g.top, baseHash: g.baseHash });
  assert.equal(r.ok, true);
  assert.equal(r.unchanged, true);
  assert.equal(readdirLen(join(root, 'l0_persona/loop')), loopBefore, '无新备份');
  cleanup(root);
});

test('验收9: 空半区合法（buildCard filter(Boolean)）+ 注入卡只带剥离后有效正文（§4.6）', () => {
  const { root, plugin } = rig(SRC_OK);
  const g = plugin.personaGetSource();
  const r = plugin.personaSave({ half: 'bottom', content: '', baseHash: g.baseHash });
  assert.equal(r.ok, true);
  const { top, bottom } = L0.fromFileSource(readFileSync(srcPath(root), 'utf8'));
  assert.equal(bottom, '');
  assert.equal(L0.buildCard(top, bottom), top, '空半区注入=只有上半区');
  const messyTop = '## 标题行\n<!-- 注释行 -->\n**加粗**正文。\n\n<!-- 尾注释 -->';
  assert.equal(L0.buildCard(messyTop, ''), '标题行\n加粗正文。', '注入卡=剥离注释去格式');
  cleanup(root);
});

test('验收10: CRLF 盘文首存归一为 LF，二次保存稳定 unchanged', () => {
  const crlf = SRC_OK.replace(/\n/g, '\r\n');
  const { root, plugin } = rig(crlf);
  const g = plugin.personaGetSource();
  assert.ok(g.top.includes('上半内容甲。'));
  const r = plugin.personaSave({ half: 'top', content: g.top, baseHash: g.baseHash });
  assert.equal(r.ok, true, 'CRLF→LF 归一重写一次（记事本场景本仓有前科）');
  assert.notEqual(r.unchanged, true);
  const g2 = plugin.personaGetSource();
  const r2 = plugin.personaSave({ half: 'top', content: g2.top, baseHash: g2.baseHash });
  assert.equal(r2.ok, true);
  assert.equal(r2.unchanged, true, '归一后不再假写');
  cleanup(root);
});

test('§4.6 F-4.6-D02：旧格式正文嵌四标记字样→解析走旧格式（防错位切割固化）', () => {
  const tricky = `${HEAD}<!-- 上半区 -->\n教学示例见下：\n<!-- 上半区开始 -->\n示例正文。\n<!-- 上半区结束 -->\n<!-- 下半区 -->\n真下半。\n`;
  const { top, bottom } = L0.fromFileSource(tricky);
  assert.ok(top.includes('<!-- 上半区开始 -->'), '旧格式优先：新标记字样按正文对待');
  assert.equal(bottom, '真下半。');
  // 新格式文件不受影响（旧标记不在场）
  assert.equal(L0.fromFileSource(SRC_OK).top, '上半内容甲。');
});

test('§4.6 F-4.6-D03：未闭合 <!-- 注释→保存拒绝（人话）而非静默吞', () => {
  const { root, plugin } = rig(SRC_OK);
  const g = plugin.personaGetSource();
  const r = plugin.personaSave({ half: 'top', content: '正文一。<!-- 忘了闭合\n真正的正文。', baseHash: g.baseHash });
  assert.equal(r.ok, false);
  assert.match(r.reason, /未闭合/);
  assert.equal(readFileSync(srcPath(root), 'utf8'), SRC_OK, '盘上不变');
  cleanup(root);
});

test('§4.6 F-4.6-D01 回归：压线 2000 单半区合法源→保存+生成产物全链 ok（守卫口径一致；2026-12-28 反馈②）', () => {
  const { root, plugin } = rig(SRC_OK);
  const g0 = plugin.personaGetSource();
  // CR-P3-05（W6B8）：真压线——保存恰好 2000 有效字，断言 ok（旧版只存 1994，没锁住 personaSave 路径）
  const bigTop = '甲'.repeat(2000);
  const r = plugin.personaSave({ half: 'top', content: bigTop, baseHash: g0.baseHash });
  assert.equal(r.ok, true, 'personaSave 单半区恰 2000 压线放行');
  assert.equal(plugin.personaGetSource().oversize, null, '恰 2000 不算超限（预警不误报）');
  // 2001 立刻被拒（压线边界两侧都锁）
  const g1 = plugin.personaGetSource();
  const rOver = plugin.personaSave({ half: 'bottom', content: '乙'.repeat(2001), baseHash: g1.baseHash });
  assert.equal(rOver.ok, false, '单半区 2001 拒');
  // ok 态拒绝覆盖（D03+D06 守卫）——生成侧全链改走 store-l0 直测：产物口径与保存层一致
  const r2 = plugin.personaGenerate();
  assert.equal(r2.ok, false, 'ok 态拒绝覆盖（守卫先于生成，不触 buildCard）');
  const card = L0.buildCard('甲'.repeat(2000), '下半内容乙。');
  assert.equal(card.length, 2007, '产物=恰 2000 上半+6 字下半+1 连接换行（守卫不误伤压线合法源）');
  assert.ok(!L0.hasUnclosedComment(bigTop), '守卫链一致性冒烟');
  cleanup(root);
});

function readdirLen(p) {
  try { return readdirSync(p).length; } catch { return -1; }
}
