// F4 四层 store 格式转换 + config + ledger 用例（蓝图 1.8 对齐稿 11 条，行为级）
// 依据：docs/12 §5.1/5.5 + 1.8 讨论定案（G body={memories} / H 独立 ledger / I store-config / J 坏行抛错带行号）
// 职责边界：纯格式转换零 IO——读写/备份/熔断全归 F5 writeGuarded。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as l1 from '../../src/store/store-l1.js';
import * as l3 from '../../src/store/store-l3.js';
import * as l0 from '../../src/store/store-l0.js';
import * as l2 from '../../src/store/store-l2.js';
import * as config from '../../src/store/store-config.js';
import * as ledger from '../../src/store/store-ledger.js';

const mem = (over = {}) => ({
  id: 'm-test0001', text: '小主喜欢岩贵的低声吟唱', importance: 0.5, related: [],
  activation0: 1, activationAnchor: 1, status: 'active', factKey: null, replacedBy: null,
  validFrom: '2026-12-01T00:00:00.000Z', recordedAt: '2026-12-01T00:00:00.000Z',
  emotion: 0.8, emotionSource: 'self', tag: '卧室',
  reinforcedAt: null, lastReinforcedDay: null, reinforceCount: 0, ...over,
});

const expectCause = (fn, layer, op) => {
  assert.throws(fn, (e) => e.cause && e.cause.layer === layer && e.cause.op === op);
};

// —— l1 ——
test('1. l1 toFile golden：外壳四键齐全、body.memories 数组、可 JSON.parse', () => {
  const text = l1.toFile([mem()], { threshold: 0.3 });
  const shell = JSON.parse(text);
  assert.deepEqual(Object.keys(shell), ['version', 'policy', 'purgeEpoch', 'body']);
  assert.equal(shell.version, 1);
  assert.deepEqual(shell.policy, { threshold: 0.3 });
  assert.equal(shell.purgeEpoch, 0);
  assert.ok(Array.isArray(shell.body.memories));
});

test('2. l1 往返恒等：17 字段逐条不丢不变形', () => {
  const original = [mem(), mem({ id: 'm-test0002', emotion: null })];
  const back = l1.fromFile(l1.toFile(original, {}));
  assert.deepEqual(back, original);
});

test('3. l1 结构校验：缺 version / memories 非数组 → 抛错带 {layer,op}', () => {
  expectCause(() => l1.fromFile('{"policy":{},"purgeEpoch":0,"body":{"memories":[]}}'), 'l1', 'fromFile');
  expectCause(() => l1.fromFile(JSON.stringify({ version: 1, policy: {}, purgeEpoch: 0, body: { memories: 'x' } })), 'l1', 'fromFile');
});

// —— l3 ——
test('4. l3 toFile：首行 _meta、每行紧凑单行、无空行；往返恒等', () => {
  const rows = [
    { at: '2026-12-08T10:00:00.000Z', session: '卧室', role: 'user', text: '小鲸鲸早上好' },
    { at: '2026-12-08T10:00:05.000Z', session: '卧室', role: 'assistant', text: '早上好呀' },
  ];
  const text = l3.toFile(rows, { createdAt: '2026-12-01T00:00:00.000Z' });
  const lines = text.split('\n');
  assert.equal(lines.length, 3);
  assert.deepEqual(JSON.parse(lines[0]), { _meta: { version: 1, createdAt: '2026-12-01T00:00:00.000Z' } });
  assert.equal(lines[1], JSON.stringify(rows[0]), '紧凑单行无空格');
  assert.deepEqual(l3.fromFile(text), { meta: { version: 1, createdAt: '2026-12-01T00:00:00.000Z' }, rows });
});

test('5. l3 鲁棒：空串 → {meta:null,rows:[]}；中途空行跳过', () => {
  assert.deepEqual(l3.fromFile(''), { meta: null, rows: [] });
  const one = l3.fromFile('{"_meta":{"version":1,"createdAt":"c"}}\n\n{"at":"a","session":"s","role":"user","text":"t"}\n');
  assert.equal(one.rows.length, 1, '空行被跳过');
});

test('5b. l3 坏行抛错带行号（口径 J：证据层宁可炸不可吞）', () => {
  expectCause(() => l3.fromFile('{"_meta":{"version":1,"createdAt":"c"}}\n{oops\n'), 'l3', 'fromFile');
  try { l3.fromFile('{"_meta":{"version":1,"createdAt":"c"}}\n{"at":"a","session":"s","role":"user","text":"t"}\n{x}'); } catch (e) { assert.match(String(e.cause.line), /3/, '报第 3 行'); }
});

test('5c. l3 结构校验（R1.8 F-07）：合法 JSON 但缺键的行抛错带行号；toFile 缺 createdAt 抛错', () => {
  expectCause(() => l3.fromFile('{"_meta":{"version":1,"createdAt":"c"}}\n{"at":"a","session":"s","role":"user"}'), 'l3', 'fromFile', '缺 text 抛错');
  expectCause(() => l3.fromFile('{"_meta":{"version":1,"createdAt":"c"}}\n{"at":"a","text":"只有两个键","junk":1}'), 'l3', 'fromFile', '缺 session/role 抛错');
  expectCause(() => l3.toFile([{ at: 'a', session: 's', role: 'user', text: 't' }], {}), 'l3', 'toFile', '缺 createdAt 抛错');
});

// —— l0 ——
test('6. l0 toFile：上半/下半按四标记拼接（§4.6 v1.5）；fromFile 缺标记抛错', () => {
  const text = l0.toFileSource('上半区内容', '下半区内容');
  assert.equal(text, '<!-- 上半区开始 -->\n上半区内容\n<!-- 上半区结束 -->\n<!-- 下半区开始 -->\n下半区内容\n<!-- 下半区结束 -->\n');
  const back = l0.fromFileSource(text);
  assert.equal(back.top, '上半区内容');
  assert.equal(back.bottom, '下半区内容');
  expectCause(() => l0.fromFileSource('没有注释的普通文件'), 'l0', 'fromFileSource');
});

test('7. l0 长度闸：单半区 >2000 字抛错，恰好 2000 放行（2026-12-28 反馈②：每半区 2000/合计 4000，§4.6 起口径=剥离注释后有效字）', () => {
  expectCause(() => l0.toFileSource('上'.repeat(2001), ''), 'l0', 'toFileSource');
  expectCause(() => l0.toFileSource('', '下'.repeat(2001)), 'l0', 'toFileSource');
  const ok = l0.toFileSource('上'.repeat(2000), '下'.repeat(2000));
  assert.ok(ok.length > 0, '两半区各恰 2000 放行');
  const commented = '<!-- '.concat('注'.repeat(5000), ' -->\n上').repeat(1); // 5000 字注释 + 1 有效字
  assert.doesNotThrow(() => l0.toFileSource(commented, ''), '注释不计入有效字');
});

test('8. l0 往返恒等：新格式字节级恒等；旧双标记兼容解析（装机版无损升级）', () => {
  const source = '<!-- 上半区开始 -->\n第一行\n<!-- 上半区结束 -->\n<!-- 下半区开始 -->\n第二行\n<!-- 下半区结束 -->\n';
  const back = l0.fromFileSource(source);
  assert.equal(l0.toFileSource(back.top, back.bottom), source);
  const old = '<!-- 上半区 -->\n第一行\n<!-- 下半区 -->\n第二行\n';
  assert.deepEqual(l0.fromFileSource(old), { top: '第一行', bottom: '第二行' }, '旧格式可解析');
});

test('8b. l0 分隔标记防错位 + 顺序颠倒（R1.8 F-08）', () => {
  expectCause(() => l0.toFileSource('内容里含 <!-- 下半区 --> 字面量', '正常'), 'l0', 'toFileSource', '上半区含标记');
  expectCause(() => l0.toFileSource('正常', '下半区含 <!-- 上半区 --> 字面量'), 'l0', 'toFileSource', '下半区含标记');
  expectCause(() => l0.fromFileSource('<!-- 下半区 -->\n下\n<!-- 上半区 -->\n上\n'), 'l0', 'fromFileSource', '顺序颠倒抛错');
});

// —— l2 ——
test('9. l2 直通：markdown 原样 to/from 恒等', () => {
  const diary = '# 2026-12-08 日记\n\n今晚聊了 F4。\n\n## 珍珠\n- 小主说测试要仔细';
  assert.equal(l2.toFile(diary), diary);
  assert.equal(l2.fromFile(diary), diary);
});

// —— 全层错误风格 ——
test('10. 全层错误风格统一：err.cause={layer,op,cause}', () => {
  expectCause(() => l0.fromFileSource('x'), 'l0', 'fromFileSource');
  expectCause(() => l1.fromFile('x'), 'l1', 'fromFile');
  expectCause(() => l3.fromFile('{bad}'), 'l3', 'fromFile');
});

// —— ledger ——
test('11. ledger：缺键补默认、多余键保留、往返恒等', () => {
  const defaults = ledger.fromFile('{}');
  assert.deepEqual(defaults, {
    diary: [], pearls: [], lint: { lastRunAt: null, lastReport: null },
    waterlineNotified: {}, missCheckNotified: null, persona: { generatedAt: null },
    quota: { day: null, count: 0 }, import: [],
  }, '全部键补默认');
  const partial = ledger.fromFile('{"diary":[{"file":"x.md","at":"t"}],"custom":"保留"}'); // L1 批起元素级校验：diary 元素需 file+at
  assert.equal(partial.diary.length, 1);
  assert.equal(partial.custom, '保留', '多余键保留');
  assert.deepEqual(partial.lint, { lastRunAt: null, lastReport: null }, '缺的键补默认');
  const full = { ...defaults, diary: [{ file: 'a.md', at: '2026-12-08T00:00:00.000Z' }] };
  assert.deepEqual(ledger.fromFile(ledger.toFile(full)), full);
});

test('11b. ledger 类型校验（R1.8 F-09）：坏类型抛错、null 放行补默认', () => {
  expectCause(() => ledger.fromFile('{"diary":"不是数组"}'), 'ledger', 'fromFile', 'diary 字符串抛错');
  expectCause(() => ledger.fromFile('{"pearls":42}'), 'ledger', 'fromFile', 'pearls 数值抛错');
  expectCause(() => ledger.fromFile('{"quota":"x"}'), 'ledger', 'fromFile', 'quota 字符串抛错');
  const nulled = ledger.fromFile('{"missCheckNotified":null,"diary":null}');
  assert.equal(nulled.missCheckNotified, null, 'null 放行（合法缺省）');
  assert.deepEqual(nulled.diary, [], 'diary null 补默认');
});

// —— config ——
test('12. config：默认值、数值校验、往返恒等', () => {
  assert.deepEqual(config.fromFile('{}'), {
    layers: { l0: true, l1: true, l2: true, l3: true },
    waterline: { soft1: 200, soft2: 400, hard: 500 },
    quota: 8,
    recallDebug: false, // §2.2 维测批：召回观测开关默认关
    sessionCaps: { global: true, workspaces: {} }, // 记录11 §5.3：会话管理矩阵默认（总闸开）
  }, '缺省全默认');
  expectCause(() => config.fromFile('{"waterline":{"soft1":"many"}}'), 'config', 'fromFile');
  const partial = config.fromFile('{"quota":6}');
  assert.equal(partial.quota, 6);
  assert.equal(partial.waterline.hard, 500, '未给的水线补默认');
  assert.deepEqual(config.fromFile(config.toFile(partial)), partial);
});

test('12b. config layers 校验（R1.8 F-09）：非布尔/未知层抛错', () => {
  expectCause(() => config.fromFile('{"layers":{"l1":"yes"}}'), 'config', 'fromFile', '非布尔抛错');
  expectCause(() => config.fromFile('{"layers":{"l5":true}}'), 'config', 'fromFile', '未知层抛错');
  const off = config.fromFile('{"layers":{"l3":false}}');
  assert.equal(off.layers.l3, false, '合法布尔放行');
  assert.equal(off.layers.l1, true, '未给的层补默认');
});

// ================= L1 批：ledger 数组元素级校验（遗留 F2-05 P2 闭环）=================
test('ledger-e1: diary 元素缺 file/at → 丢弃坏元素保留好元素', () => {
  const r = ledger.fromFile(JSON.stringify({ diary: [{ file: 'a.md', at: 'x' }, { file: 'b.md' }, '坏字符串', null, { at: 'y' }] }));
  assert.deepEqual(r.diary, [{ file: 'a.md', at: 'x' }]);
});
test('ledger-e2: pearls 元素必须 {diaryFile, memoryIds}，memoryIds 非数组丢弃', () => {
  const r = ledger.fromFile(JSON.stringify({ pearls: [{ diaryFile: 'a.md', memoryIds: ['x1'] }, { diaryFile: 'a.md' }, { diaryFile: 'b.md', memoryIds: 'no' }] }));
  assert.deepEqual(r.pearls, [{ diaryFile: 'a.md', memoryIds: ['x1'] }]);
});
test('ledger-e3: import 元素必须 {at,source,imported,skipped} 数值字段', () => {
  const r = ledger.fromFile(JSON.stringify({ import: [{ at: 't', source: 'd', imported: 1, skipped: 0 }, { at: 't', imported: 'x', skipped: 0 }] }));
  assert.equal(r.import.length, 1);
});
test('ledger-e4: 元素级丢弃不抛错（坏元素丢弃即可，不株连 整条台账）', () => {
  const r = ledger.fromFile(JSON.stringify({ diary: [{ bad: 1 }, { file: 'k.md', at: 't' }] }));
  assert.equal(r.diary.length, 1);
});

// ================= F15-D15：存储文件诚实化与可读性（2026-12-19 小主批复）=================
// 背景：L1 落盘曾是挤成一行的 JSON（人没法读）；L3 是一行一条的流水账（靠行数滚动归档，不能拆缩进）。
test('d15b: L1 落盘为两空格缩进多行，且是规范形式（再格式化一次字节不变）', () => {
  const text = l1.toFile([mem()], { threshold: 0.3 });
  assert.equal(text, JSON.stringify(JSON.parse(text), null, 2), '规范形式：JSON.stringify(obj, null, 2) 的原样输出');
  assert.ok(text.split('\n').length > 10, '多行可读');
  assert.ok(text.includes('\n  "version"'), '两空格缩进');
  assert.match(text, /\n +"text": "小主喜欢岩贵的低声吟唱"/, '每条记忆的字段各占一行（人眼能找到）');
});

test('d15c: L1 规范形式稳定：toFile(fromFile(toFile(x))) 与 toFile(x) 字节一致（备份/恢复/重写不产生格式漂移）', () => {
  const original = [mem(), mem({ id: 'm-test0002', text: '含换行的记忆\n第二行', related: ['岩贵', '低声吟唱'] })];
  const once = l1.toFile(original, {});
  assert.equal(l1.toFile(l1.fromFile(once), {}), once);
});

test('d15d: L3 保持行式（不随 L1 多行化）：行数=条数+1，每行是合法 JSON，正文自带换行也不撑开行结构', () => {
  const rows = [
    { at: '2026-12-08T10:00:00.000Z', session: '卧室', role: 'user', text: '第一句\n第二句\n第三句' },
    { at: '2026-12-08T10:00:05.000Z', session: '卧室', role: 'assistant', text: '早上好呀' },
  ];
  const text = l3.toFile(rows, { createdAt: '2026-12-01T00:00:00.000Z' });
  const lines = text.split('\n');
  assert.equal(lines.length, rows.length + 1, '首行 _meta + 每条一行');
  for (const line of lines) assert.equal(typeof JSON.parse(line), 'object', '每行独立可解析');
  assert.ok(lines.every((line) => !line.startsWith(' ')), '行首无缩进（不是缩进多行格式）');
  assert.deepEqual(l3.fromFile(text).rows, rows);
});

test('d15e: 台账落盘为缩进多行（ledger.json 人可读），规范形式稳定', () => {
  const full = { ...ledger.fromFile('{}'), diary: [{ file: 'a.md', at: '2026-12-08T00:00:00.000Z' }] };
  const text = ledger.toFile(full);
  assert.equal(text, JSON.stringify(JSON.parse(text), null, 2));
  assert.ok(text.includes('\n  "diary": ['));
  assert.deepEqual(ledger.fromFile(text), full);
});
