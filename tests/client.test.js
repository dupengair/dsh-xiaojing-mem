// tests/client.test.js —— F12 前端设置页静态结构冒烟（1.18 定案②：不做前端逻辑单测）
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'client.js'), 'utf8');

test('c1: 五分区齐备（总览/Lint/人设/备份/迁移）', () => {
  for (const sec of ['总览', 'Lint', '人设', '备份', '迁移']) assert.ok(src.includes(sec), sec);
});
test('c2: 死规矩 —— 无记忆列表展示页（V1 砍掉的三条之一）', () => {
  assert.ok(!src.includes('mem-list'), '不许有记忆列表元素');
  assert.ok(!src.includes('/memories'), '不许拉取记忆清单数据');
});
test('c3: 导入界面带「融合不删除」说明', () => {
  assert.ok(src.includes('融合不删除'));
});
test('c4: 常驻显示最近报告 + 打开所在目录按钮（§4.3）', () => {
  assert.ok(src.includes('最近报告') && src.includes('打开所在目录'));
});
// F15-R5 自检补（2026-12-23）：R5 P1（行注释吞 `});` → 整文件语法错误）在 c1~c4 字符串冒烟下全绿暴露盲区——
// 本用例=语法级解析锁，行内注释吞语句/括号失衡从此进 CI 就红。
test('c5: client.js 语法可解析（node vm.Script 冒烟，防行内注释吞语句类 P1）', () => {
  new vm.Script(src, { filename: 'client.js' }); // 解析失败即抛 SyntaxError
});
// F15-D34+ 手动操作说明页（2026-12-23 小主批复立项）：两条手动操作说明齐备
test('c6: 操作说明选项卡——解冻与隔离区还原两条说明齐备', () => {
  assert.ok(src.includes('操作说明'), '选项卡标题在');
  assert.ok(src.includes('xj-manual'), 'section 锚点在');
  // ① 解冻：确认内容 → 删指纹 → 自动锚定，含损坏时不删指纹的指路
  assert.ok(src.includes('删除指纹') && src.includes('自动重新生成'), '解冻步骤关键句在');
  assert.ok(src.includes('不要') && src.includes('回滚所选层到最近完好备份'), '损坏场景指路在');
  // ② 还原：snapshot 留底位置 + 覆盖回主文件 + 触发冻结后按 ① 解冻
  assert.ok(src.includes('snapshot/') && src.includes('-purge-l1'), '留底路径说明在');
  assert.ok(src.includes('覆盖回'), '还原动作在');
  // R7 修复锁（F15-R7-D01/D02/D03，2026-12-24 小主终判）：路径按实际布局、写入面重启语义不得回退成「无需其他操作」
  assert.ok(!src.includes('无需其他操作'), 'D02：不得承诺删指纹后写入面无需重启（frozen 缓存在内存 stateOf）');
  assert.ok(src.includes('l1_memory/l1.json') && src.includes('l1_memory/l1.sig'), 'D01/D03：主文件与指纹路径带 l1_memory/ 子目录');
  assert.ok(src.includes('l0_persona/persona.source.md') && src.includes('l2_diary/main.md') && src.includes('l3_session/l3.json'), 'D03：L0/L2/L3 实际布局');
  assert.ok(src.includes('重启插件服务') || src.includes('重启 DSH'), 'D02：写入面恢复需重启的语义在');
});
