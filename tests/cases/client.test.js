// tests/client.test.js —— F12 前端设置页静态结构冒烟（1.18 定案②：不做前端逻辑单测）
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'client.js'), 'utf8');

test('c1: 五分区齐备（总览/Lint/人设/备份/迁移）', () => {
  for (const sec of ['总览', 'Lint', '人设', '备份', '迁移']) assert.ok(src.includes(sec), sec);
});
test('c2: 死规矩 —— 无记忆列表展示页（V1 砍掉的三条之一）', () => {
  assert.ok(!src.includes('mem-list'), '不许有记忆列表元素');
  assert.ok(!src.includes('/memories'), '不许拉取记忆清单数据');
});
test('c3: 导入界面带模式说明（融合=仅 L1 只增不删；2026-12-27 三章起默认覆盖恢复，语义等价旧「融合不删除」）', () => {
  // cr-ch3-fix N2：收紧到导入说明同一行锚定——两词分散匹配会因另一处存活假绿
  assert.ok(/覆盖恢复=整层还原[^\n]*融合=仅 L1 只增不删/.test(src));
});
test('c4: 常驻显示最近报告 + 复制路径按钮（§4.3；F15-D35 P-5① 宿主无 openPath，「打开所在目录」由「复制路径」替代）', () => {
  assert.ok(src.includes('最近报告') && src.includes('复制路径'));
  assert.ok(!src.includes('打开所在目录'), '宿主无 openPath，该按钮不得回潮');
});
// F15-R5 自检补（2026-12-23）：R5 P1（行注释吞 `});` → 整文件语法错误）在 c1~c4 字符串冒烟下全绿暴露盲区——
// 本用例=语法级解析锁，行内注释吞语句/括号失衡从此进 CI 就红。
test('c5: client.js 语法可解析（node vm.Script 冒烟，防行内注释吞语句类 P1）', () => {
  new vm.Script(src, { filename: 'client.js' }); // 解析失败即抛 SyntaxError
});
// F15-D34+ 手动操作说明页（2026-12-23 小主批复立项）：两条手动操作说明齐备
// F15-U 修订（2026-12-25）：解冻改 armed 方案（下一次写入自动恢复），文案锁同步
test('c6: 操作说明选项卡——解冻与隔离区还原两条说明齐备', () => {
  // F15-U 三章改版（2026-12-27 小主批复）：页签「操作说明」→「指引」，两区三段式
  assert.ok(src.includes("'指引'"), '页签名在（H1：2 字页签）');
  assert.ok(src.includes('xj-manual'), 'section 锚点在');
  assert.ok(src.includes('① 解冻') && src.includes('② 清空隔离区'), '两分区标题在（H1）');
  assert.ok(src.includes('说明：') && src.includes('操作：') && src.includes('注意：'), '三段式固定格式在（H4）');
  // ① 解冻：armed 语义——两下确认后待解冻，下一次写入自动恢复、无需重启
  assert.ok(src.includes('待解冻') && src.includes('下一次记忆写入时自动恢复'), 'armed 解冻语义在（U-D04）');
  assert.ok(src.includes('不要') && src.includes('「回滚」'), '损坏场景指路在');
  // ② 还原：snapshot 留底位置 + 覆盖回主文件 + status 改回 active（U-D14）+ 冻结期写入操作被拒
  assert.ok(src.includes('snapshot/') && src.includes('-purge-l1'), '留底路径说明在');
  assert.ok(src.includes('拷进') && src.includes('status') && src.includes('active'), '还原动作+status 改回 active 说明在（U-D14）');
  assert.ok(src.includes('都会被拒'), '冻结期写入操作被拒的说明在（U-D13③）');
  // R7 修复锁（F15-R7-D01/D02/D03，2026-12-24 小主终判）：路径按实际布局
  assert.ok(!src.includes('无需其他操作'), 'D02：不得承诺删指纹后写入面无需重启');
  assert.ok(src.includes('l1_memory/l1.json') && src.includes('l1_memory/l1.sig'), 'D01/D03：主文件与指纹路径带 l1_memory/ 子目录');
  assert.ok(src.includes('l0_persona/persona.source.md') && src.includes('l2_diary/main.md') && src.includes('l3_session/l3.json'), 'D03：L0/L2/L3 实际布局');
  // H5：固定大小滚动文本框——两个分区各自都有（CR F8：全局计数，防只锁住①区；上机微调 240→200 减 2 行）
  assert.ok((src.match(/max-height:200px;overflow-y:auto/g) ?? []).length >= 2, '指引两区固定高度滚动框在（H5）');
  assert.ok(src.includes('① 解冻') && src.includes('② 清空隔离区'), '两区标题在');
});
// F15-U-W6③（2026-12-25 真机 bug2 修复锁）：回滚成功判据=restoredPath 在——真机实证 400 失败体混 ok:true（desktop 桥注入），
// 旧判据 r.ok 把「无可用完好备份」渲染成「已回滚→（空路径）」假成功；静态字符串锁同 c1~c7 口径。
test('c8: 回滚显示判据锁 —— restoredPath 在才算成功，失败显示错误原文', () => {
  assert.ok(src.includes('r.restoredPath ?'), '成功判据必须是 restoredPath 存在');
  assert.ok(!src.includes('r.ok ? `已回滚'), '旧 r.ok 判据不得回潮（400 body 混 ok:true 会假成功）');
  assert.ok(src.includes('无可用完好备份'), '失败兜底文案在');
});
// F15-D35 R9 CR 修复锁（2026-12-24 cc CR P1）→ F15-U-D02 重构为三页签：
// 每页可含多个 section——结构锁改为：TABS 枚举的每个 section id 必须有 <section>，每个 section 必须归属某页。
test('c7: TABS 页签与 section 一一对应（防页签壳残留类 P1）', () => {
  const secIds = [...src.matchAll(/<section id="(xj-[a-z-]+)"/g)].map((m) => m[1]);
  assert.ok(secIds.length >= 5, `section 解析到 ${secIds.length} 个，须≥5`);
  const tabsBlock = src.match(/const TABS = \[([\s\S]*?)\];/);
  assert.ok(tabsBlock, 'TABS 定义在');
  const listed = [...tabsBlock[1].matchAll(/'xj-[a-z-]+'/g)].map((m) => m[0].replaceAll("'", ''));
  assert.ok(listed.length >= 4, `TABS 列出的 section 数 ${listed.length} 须≥4`);
  for (const id of listed) assert.ok(secIds.includes(id), `TABS 里的 ${id} 没有对应 section（挂载即崩）`);
  for (const id of secIds) assert.ok(listed.includes(id), `section ${id} 不在任何页签里（永远不可见）`);
  // F15-U 三章改版（2026-12-27 小主批复 T1）：页签 2 字——常规/人格/编辑/维测/迁移/指引（§4.4 加人格页）
  for (const label of ['常规', '人格', '编辑', '维测', '迁移', '指引']) assert.ok(tabsBlock[1].includes(`'${label}'`), `页签「${label}」在`);
  const firstPage = tabsBlock[1].match(/\['常规', \[([^\]]+)\]/);
  assert.ok(firstPage && !firstPage[1].includes('xj-mem-del'), '常规页不含检索区（已独立成页）');
});
// §4.4 强语义人格页结构锁（cc-R11-8③：前端静态冒烟兜底）
test('c9b: 人格页两半区状态机要素在（锁定/编辑/保存/恢复默认/preserved 抢救/beforeunload）', () => {
  for (const key of ['xj-persona-page', 'xj-p-half-ta', "setMode('edit')", "'恢复默认'", 'preserved', '__xjPersonaBeforeunload', 'persona/save', 'persona/reset']) {
    assert.ok(src.includes(key), `人格页要素「${key}」在`);
  }
  assert.ok(src.includes('baseHash: dCur().baseHash'), '保存闭包动态读最新 baseHash（cc-R11-1 配套，防 preserved 半区用过期指纹）');
  assert.ok(src.includes('h.ta?.isConnected'), 'beforeunload isConnected 兜底（cc-R11-5）');
});
// F15-U-D01：页签样式不得依赖白底（深色主题白底白字隐形——上机实证）
test('c8: 页签样式深色主题可见（不设白底，用半透明灰底+继承前景色）', () => {
  assert.ok(!/xj-tabs button \{[^}]*background:#f6f8fa/.test(src) && !/xj-tab-on \{[^}]*background:#fff/.test(src), '不得回潮白底');
  assert.ok(src.includes('rgba(127,127,127,.18)'), '选中态半透明灰底在');
  assert.ok(src.includes('color:inherit'), '继承前景色在');
});
// F15-U-D12/D05：消息区治理——导出消息独立（紧挨导出目录），软删提示滚动多行框
test('c9: 消息区分立（导出/导入独立消息位+del 滚动框）', () => {
  assert.ok(src.includes('xj-export-msg') && src.includes('xj-import-msg'), '导出/导入消息位分立');
  assert.ok(src.includes('xj-scroll'), '滚动消息框样式在');
  assert.ok(!src.includes('xj-backup-msg'), '旧合并消息位不得回潮');
});
// F15-U-D11：恢复成功不再挂常驻「已恢复回主库」提示
test('c10: 隔离区恢复成功不挂常驻提示（列表消失即反馈）', () => {
  assert.ok(!src.includes('已恢复回主库'), '旧常驻提示不得回潮');
});
// F15-U-W2②④（2026-12-25 复测小主定）：解冻 arm 后按钮隐藏；删除成功后按钮禁用；恢复成功清残留失败提示
test('c11: arm 后解冻按钮隐藏 + 删除成功禁按钮 + 失败提示随手清', () => {
  assert.ok(src.includes("if (o.freeze?.armed) { const ub = lst.querySelector('.xj-unfreeze'); if (ub) ub.style.display = 'none'; }"), 'armed 时隐藏解冻按钮'); // F15-U2（G5）：解冻按钮随状态行挪进巡检区 lst
  assert.ok(/delBtn\.disabled = true; delete delBtn\.dataset\.arm; delBtn\.textContent = '已删除'/s.test(src), '删除成功后禁用按钮（§六 改版后 delBtn）');
  assert.ok(src.includes("querySelectorAll('div:not([data-id])')"), '恢复成功清无 id 失败提示行');
});

test('c12: W3 批前端文案锁（R11-F14）', () => {
  assert.ok(src.includes('今天已巡检'), 'W3-01：0 天语义化文案在');
  assert.ok(src.includes("filter(([, v]) => v !== -1)"), 'W3-03：导出消息过滤跳过的空层');
  assert.ok(src.includes("LDIR = { l0: 'l0_persona'"), 'W3-04：回滚提示带磁盘目录名映射');
  assert.ok(src.includes('restore-failed'), 'R11-F6：restore-failed 人话映射在');
});

// C4-04（cc CR C4 轮必改）：会话矩阵客户端快照数据源静态锁——优先级/归档滤除/子会话滤除/懒取软口
test('c13: 矩阵数据源客户端快照优先 + 归档滤除 + 懒取软取口（C4-01/02/03 防回退）', () => {
  assert.ok(src.includes('capsLive = clientLive() ?? r.live ?? null'), '客户端快照优先于服务端 live（顺序不得回退）');
  assert.ok(src.includes('archivedSessionIds'), '归档名单滤除在 clientLive 内');
  assert.ok(/parentSessionId \?\? r\.parentSession/.test(src), '子会话滤除双字段防御（C4-06）');
  assert.ok(src.includes("origin !== 'subagent'"), 'subagent 行滤除');
  assert.ok(src.includes("clientCtx?.get?.(n, false)"), '懒取软取口（C4-01/07：不一次性捕获服务）');
  assert.ok(src.includes('const isMatrixRow'), '统一行谓词（C4-02：工作区与未分组共用）');
  // 2026-12-31 真机定谳：快照行 title=durable title（首句截断），侧栏名=displayTitle——会话名必须取显示名
  assert.ok(src.includes('r.displayTitle'), '会话名取 displayTitle（侧栏显示名，非 durable title 首句截断）');
});

// §六 记忆编辑增强（2027-01-01 小主批复）：检索区三维控件+列表渲染锁
test('c14: §六 三维检索控件 + 列表仿 fish-memory（相对时间/新鲜度/三档重要性/行内修改）', () => {
  assert.ok(src.includes("type=\"date\"") && src.includes('xj-del-from') && src.includes('xj-del-to'), '时间范围 date 控件双输入');
  assert.ok(src.includes('xj-del-tag'), '会话下拉（distinct tag）');
  assert.ok(src.includes("'/memory/list'") && src.includes("'/memory/update'"), '走 §六 新路由（不再用旧 /memory/search 渲染）');
  assert.ok(src.includes('relTime') && src.includes('impName'), '相对时间+重要性三档文字');
  assert.ok(src.includes('xj-edit-box'), '行内展开编辑框');
  assert.ok(src.includes('再点一次确认删除'), '删除二次确认条保留');
  // R11-10（2027-01-01 真机反馈批）：下拉挂载即填+活动会话同源+历史分组+日期直显+检索词行
  assert.ok(src.includes('fillSessionOptions'), '会话下拉填充函数（挂载即拉，不等检索）');
  assert.ok(src.includes('clientLive()'), '活动会话清单=会话矩阵同源快照（滤除归档/子会话/subagent）');
  assert.ok(src.includes('历史（库中残留）'), '历史 tag 归组显示（旧名快照不混入活动清单）');
  assert.ok(src.includes('能搜到它的词'), '检索词行可见（正文下小字）');
  assert.ok(!/diff < 30\) return `\$\{diff\} 天前`/.test(src), '>2 天不再显示「N 天前」（直接显日期）');
});
