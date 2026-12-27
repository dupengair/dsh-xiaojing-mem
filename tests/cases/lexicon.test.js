// F2 lexicon 用例（蓝图 1.6 对齐稿 8 条，行为级）
// 依据：docs/12 §6 + fish-memory lib/index.js 源码核实（:2556 通用稀有 / :2832 库IDF / :3100 说话尺 / :2629 分词）
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLexicon } from '../../src/engine/lexicon.js';

// 注入小数据表：测试零 IO、行为确定
const freq = new Map([['的', 0], ['今天', 35], ['打球', 54], ['生日', 54], ['婚礼', 55], ['胃', 52]]);
const dict = new Set(['打球', '生日', '婚礼', '心理医生', '公园', '明天', '肚子', '虾皮']);
const mk = (memories = [], opt = {}) =>
  createLexicon({ freqMap: freq, dictWords: dict, getMemories: () => memories, ...opt });

const mem = (id, text, tag, related) => ({ id, text, tag, related });

test('1. tokenize golden：中英混排按词典最大匹配+滤标点滤英文单字', () => {
  const lx = mk();
  const out = lx.tokenize('小主明天去公园打球，basketball!');
  assert.ok(out.has('明天'), '词表词「明天」');
  assert.ok(out.has('公园'), '词表词「公园」');
  assert.ok(out.has('打球'), '词表词「打球」');
  assert.ok(out.has('basketball'), '英文段收入');
  assert.ok(!out.has('，') && !out.has('!'), '标点不进词集');
  assert.ok(!out.has('basketbal') && !out.has('b'), '英文单词不被拆碎');
});

test('2. tokenize 鲁棒：空串/纯标点/null 不炸且返回空集', () => {
  const lx = mk();
  assert.equal(lx.tokenize('').size, 0);
  assert.equal(lx.tokenize('！！！？？？。。。').size, 0);
  assert.equal(lx.tokenize(null).size, 0);
});

test('3. commonRarity：表内= v/99；表外=1；空表恒 1', () => {
  const lx = mk();
  assert.ok(Math.abs(lx.commonRarity('打球') - 54 / 99) < 1e-12, '表内词 54/99');
  assert.equal(lx.commonRarity('酱紫'), 1, '表外词=1（20000 名之外=很具体）');
  const lxEmpty = mk([], { freqMap: new Map() });
  assert.equal(lxEmpty.commonRarity('打球'), 1, '词频表为空恒 1（门失效不误伤）');
});

test('4. speechRarity：喂过的词按公式；从未见过的词=1', () => {
  const lx = mk();
  // 喂 20 句，其中 5 句含「打球」
  for (let i = 0; i < 5; i++) lx.feed('今天去打球');
  for (let i = 0; i < 15; i++) lx.feed('今天天气不错');
  const v = lx.speechRarity('打球');
  const expect = Math.log(21 / 6) / Math.log(21);
  assert.ok(Math.abs(v - expect) < 1e-12, `df=5,n=20 → log(21/6)/log(21)`);
  assert.equal(lx.speechRarity('酱紫'), 1, '从未见过的词=最不稀有（压不住）');
  assert.ok(v >= 0 && v <= 1, '夹在 0~1');
});

test('5. speechReady 边界：19 句 false，第 20 句 true', () => {
  const lx = mk();
  for (let i = 0; i < 19; i++) lx.feed('句子' + i);
  assert.equal(lx.speechReady(), false);
  lx.feed('第 20 句');
  assert.equal(lx.speechReady(), true);
});

test('6. idf 单调性：df 越大 idf 越小；只在一条记忆出现=1', () => {
  const memories = [
    mem('m1', '小主的生日是 1104'),
    mem('m2', '小主喜欢吃虾皮'),
    mem('m3', '虾皮要带鳍印防伪'),
    mem('m4', '生日要吃虾皮宴'),
  ];
  const lx = mk(memories);
  // 「生日」出现在 m1、m4（df=2）；「1104」只在 m1（df=1）；「虾皮」在 m2,m3,m4（df=3）
  const rare = lx.idf('1104');
  const mid = lx.idf('生日');
  const common = lx.idf('虾皮');
  assert.equal(rare, 1, 'df=1 → 顶值 1.00');
  assert.ok(rare > mid && mid > common, `单调：${rare} > ${mid} > ${common}`);
  const expectMid = Math.log(5 / 3) / Math.log(5 / 2);
  assert.ok(Math.abs(mid - expectMid) < 1e-12, `df=2,N=4 → log(5/3)/log(5/2)`);
  assert.ok(common >= 0 && common <= 1, '夹在 0~1');
});

test('7. idf 空库与单条库：N=0 → 0；N=1 有它就算数（=1），没有=0', () => {
  assert.equal(mk([]).idf('生日'), 0, '空库任何词=0');
  const one = mk([mem('m1', '小主的生日是 1104')]);
  assert.equal(one.idf('生日'), 1, 'N=1 有它就算数（防首条记完想不起来）');
  assert.equal(one.idf('虾皮'), 0, 'N=1 没有=0');
});

test('8. 三尺互不污染：feed 只动说话尺', () => {
  const memories = [mem('m1', '打球记录')];
  const lx = mk(memories);
  const beforeCommon = lx.commonRarity('打球');
  const beforeIdf = lx.idf('打球');
  for (let i = 0; i < 25; i++) lx.feed('天天打球');
  assert.equal(lx.commonRarity('打球'), beforeCommon, '通用尺不变');
  assert.equal(lx.idf('打球'), beforeIdf, '库 IDF 不变');
  assert.notEqual(lx.speechRarity('打球'), 1, '说话尺确实动了（df 累计后 <1）');
});

test('9. idf 词面构成（R1.8 F-04 定案钉死，二轮 F2-03 重写）：text+tag+related 一起计数', () => {
  // 「卧室」只在 tag/related、不在任何正文；dict 必须含「卧室」token 才成形（否则单字回退 df=0）
  const memories = [
    mem('m1', '聊了别的', '卧室', ['卧室']),
    mem('m2', '又聊了别的', '卧室', []),
    mem('m3', '第三条', '客厅', []),
    mem('m4', '第四条', '客厅', []),
  ];
  const lx = mk(memories, { dictWords: new Set([...dict, '卧室']) });
  // df=2（词面含 tag+related）、N=4 → log(5/3)/log(5/2)≈0.550；若词面只取 text 则 df=0→顶值 1，断言即挂
  const expect = Math.log(5 / 3) / Math.log(5 / 2);
  const v = lx.idf('卧室');
  assert.ok(Math.abs(v - expect) < 1e-12, `tag+related 参与 df：idf=${v}≈${expect.toFixed(4)}≈0.557（≠顶值 1，区分「只取 text」的假实现 df=0→夹顶 1）`);
  // 反证：正文独有的词不因别条的 tag 抬高——「鳍印」只在正文一条（dict 注入「鳍印」保证 token 成形，df=1 → 顶值 1；若词面含 tag 也 df 仍=1，顶值不变）
  const m3 = [mem('m1', '带鳍印', '客厅', []), mem('m2', '别的', '卧室', ['卧室'])];
  const lx2 = mk(m3, { dictWords: new Set([...dict, '鳍印', '卧室']) });
  assert.equal(lx2.idf('鳍印'), 1, '正文独有词 df=1 → 顶值');
});

test('10. 单字回退（R1.8 F-11①）：词典无匹配时按单字切且滤单字虚词', () => {
  const lx = mk();
  const out = lx.tokenize('嘖嘖稱奇'); // 全部不在词典 → 逐字；「嘖」「稱」「奇」非虚词收入
  assert.ok(out.has('嘖') && out.has('稱') && out.has('奇'), '生僻串单字回退');
  const out2 = lx.tokenize('的了着'); // 全是单字虚词 → 滤光
  assert.equal(out2.size, 0, '纯虚词串滤空');
});

// ---- F14-R2 补红（PF14 清单 P2-2 / §1 1.7）：文本归一化 ----
test('R2-P2-2 (1.7): 归一化——大小写折叠/全半角折叠/换行折叠', () => {
  const lx = mk();
  // 大小写：大写英文与小写同词
  const a = lx.tokenize('basketball');
  const b = lx.tokenize('BasketBall');
  assert.ok(a.has('basketball') && b.has('basketball'), '大小写折叠后同词');
  // 全半角：全角字母数字折为半角
  const c = lx.tokenize('ＢＡＳＫＥＴＢＡＬＬ');
  assert.ok(c.has('basketball'), '全角折叠后与半角同词');
  // 换行：换行当作分隔，不粘词不断词
  const d = lx.tokenize('小主\n明天\n去公园');
  assert.ok(d.has('明天') && d.has('公园'), '换行分隔后照常切词');
  assert.ok(![...d].some((w) => w.includes('\n')), '词集里无换行残留');
});