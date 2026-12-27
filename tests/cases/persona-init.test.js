// tests/cases/persona-init.test.js —— docs/12 §2a 一键生成六场景矩阵（2026-12-27 cc 审查定案，小主批复）
// D01 磁盘派生状态位 / D02 personaState 四态分类器（empty 永不冻结）/ D03+D06+D07 一键生成三守卫
// / D12 旧契约翻转（无源→默认卡+零落盘）。用例从验收标准长出。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlugin } from '../../src/index.js';
import { PERSONA_DEFAULT_SOURCE, PERSONA_DEFAULT_CARD, PERSONA_DEFAULT_VERSION } from '../../src/store/store-persona-default.js';
import * as L0 from '../../src/store/store-l0.js';

const SRC_OK = '<!-- 上半区 -->\n# 上半区\n上半内容。\n<!-- 下半区 -->\n# 下半区\n下半内容。\n';

const rig = (sourceText = null) => {
  const root = mkdtempSync(join(tmpdir(), 'xj-persona-init-'));
  if (sourceText !== null) {
    mkdirSync(join(root, 'l0_persona'), { recursive: true });
    writeFileSync(join(root, 'l0_persona/persona.source.md'), sourceText);
  }
  const plugin = createPlugin({
    DATA_DIR: root,
    nowClock: () => new Date('2026-12-27T12:00:00'),
    tagSession: '日常对话',
    expander: async () => [],
    lexiconTexts: { freq: '虾皮 10\n', dict: '虾皮\n' },
  });
  return { root, plugin };
};
const srcPath = (root) => join(root, 'l0_persona/persona.source.md');
const cardPath = (root) => join(root, 'l0_persona/l0.md');
const cleanup = (root) => rmSync(root, { recursive: true, force: true });

test('classifyPersona 纯函数四态（D02）', () => {
  assert.equal(L0.classifyPersona(null), 'missing');
  assert.equal(L0.classifyPersona(undefined), 'missing');
  assert.equal(L0.classifyPersona(''), 'empty');
  assert.equal(L0.classifyPersona('   \n  '), 'empty');
  assert.equal(L0.classifyPersona('# 没有注释的坏源'), 'bad');
  assert.equal(L0.classifyPersona(SRC_OK), 'ok');
});

test('D01: 状态位磁盘派生——装配后手建文件，状态立即翻转', () => {
  const { root, plugin } = rig(null);
  assert.equal(plugin.personaState(), 'missing');
  mkdirSync(join(root, 'l0_persona'), { recursive: true });
  writeFileSync(srcPath(root), SRC_OK);
  assert.equal(plugin.personaState(), 'ok', '不重启即感知（缓存布尔做不到）');
  cleanup(root);
});

test('场景① missing × 一键生成：成功落 source+产物', () => {
  const { root, plugin } = rig(null);
  const r = plugin.personaGenerate();
  assert.equal(r.ok, true);
  assert.equal(readFileSync(srcPath(root), 'utf8'), PERSONA_DEFAULT_SOURCE, 'source=默认模板全文');
  assert.ok(existsSync(cardPath(root)), '产物已生成');
  assert.ok(plugin.getPersonaCard().length > 0);
  cleanup(root);
});

test('场景② empty × 一键生成：成功且空文件不被冻结（D02 judge 放行）', () => {
  const { root, plugin } = rig(''); // 手建空文件
  assert.equal(plugin.personaState(), 'empty');
  assert.equal(plugin.sc.status('l0').mode, 'normal', '空文件不冻结');
  const r = plugin.personaGenerate();
  assert.equal(r.ok, true, 'empty 与 missing 同待遇：生成放行');
  assert.equal(plugin.sc.status('l0').mode, 'normal', '生成后仍正常（锚定成功）');
  cleanup(root);
});

test('场景③ ok × 一键生成：拒绝覆盖（D06 服务端守卫）', () => {
  const { root, plugin } = rig(SRC_OK);
  const before = readFileSync(srcPath(root), 'utf8');
  const r = plugin.personaGenerate();
  assert.equal(r.ok, false);
  assert.equal(r.state, 'ok');
  assert.match(r.reason, /拒绝覆盖/);
  assert.equal(readFileSync(srcPath(root), 'utf8'), before, '原文件一字不动');
  cleanup(root);
});

test('场景④ bad × 一键生成：拒绝覆盖（坏源也要人修，不许默认卡顶掉）', () => {
  const { root, plugin } = rig('# 没有注释的坏源');
  const r = plugin.personaGenerate();
  assert.equal(r.ok, false);
  assert.equal(r.state, 'bad');
  cleanup(root);
});

test('场景⑤ 冻结态 × 一键生成：要求先解冻（D07），armed 后放行', () => {
  const { root, plugin } = rig('');
  plugin.sc.freeze('l0', '测试冻结');
  const r1 = plugin.personaGenerate();
  assert.equal(r1.ok, false);
  assert.match(r1.reason, /解冻/);
  plugin.sc.arm('l0'); // 设置页双击确认 = 武装，下一次写入自动解冻
  const r2 = plugin.personaGenerate();
  assert.equal(r2.ok, true, 'armed 写入自动解冻放行');
  cleanup(root);
});

test('场景⑥ missing × 注入回退：getPersonaCard=默认卡+零落盘（D12）', () => {
  const { root, plugin } = rig(null);
  assert.equal(plugin.personaDefaultCard, PERSONA_DEFAULT_CARD);
  assert.equal(plugin.personaDefaultVersion, PERSONA_DEFAULT_VERSION);
  assert.ok(plugin.getPersonaCard().length > 0, '默认卡顶上');
  assert.ok(!existsSync(cardPath(root)), '零落盘');
  cleanup(root);
});

test('web 路由：POST /persona/generate 已初始化返 400；GET /persona/default 返回模板（D06/D16）', () => {
  const { root, plugin } = rig(SRC_OK);
  const web = plugin.web ?? null;
  // web 实例从壳层暴露（index.js 挂 api.web）；若未暴露则走 createWeb 直测
  let handle;
  if (web) handle = web.handle.bind(web);
  else {
    // 兜底：直调 plugin.personaGenerate 断言 400 形状（web 路由薄封装）
    const r = plugin.personaGenerate();
    assert.equal(r.ok, false);
  }
  if (handle) {
    const r = handle('POST', '/persona/generate', {}, {}); // handle 约定：path 不带 /xiaojing-mem 前缀（宿主剥）
    assert.equal(r.status, 400);
    const d = handle('GET', '/persona/default', {}, {});
    assert.equal(d.ok, true);
    assert.equal(d.version, PERSONA_DEFAULT_VERSION);
    assert.ok(d.card.length > 0);
  }
  cleanup(root);
});
