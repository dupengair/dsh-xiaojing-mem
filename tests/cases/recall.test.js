// recall.test.js — F8 第二关检索注入引擎（红→绿）
// docs/12 §8 六步流水：extract→gate→evaluate→allocate→render→traces
// 三保留：1.5s 缓存 / 「一直：」标注 / 慈悲条款；全注入制零真 IO
// R2 评审修正（2026-12-10，处置表 F-01~F-12）：
//   mock 语义保真——decay 用真纯函数、toL1File 用真 store-l1.toFile、writeGuarded 整库替换语义
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRecall } from '../../src/engine/recall.js';
import { normalize } from '../../src/schema.js';
import { current as decayCurrent, strengthen as decayStrengthen } from '../../src/engine/decay.js';
import { toFile as l1ToFile } from '../../src/store/store-l1.js';

// ---------- rig：单字切分 fake 词典（中文没空格，词像度可控） ----------
const T0 = Date.parse('2026-12-10T12:00:00Z');
const DAY = 86400000;

function fakeLexicon({ common = [], speech = 0.9, idfVal = 1, idfMap = null, n = 100 } = {}) {
  const commonSet = new Set(common);
  return {
    tokenize: (s) => new Set(String(s || '').toLowerCase().match(/[\u4e00-\u9fa5]|[a-z0-9]+/g) || []),
    commonRarity: (k) => (commonSet.has(k) ? 0.1 : 1),
    speechRarity: () => speech,
    idf: (k) => (idfMap && k in idfMap ? idfMap[k] : idfVal),
    feed: () => {},
    speechReady: () => n >= 20,
  };
}

let disk = [];
let traces = [];
let strengthened = [];
let savedToDisk = 0;

function mem(id, text, { importance = 0.5, emotion = null, daysAgo = 0 } = {}) {
  const m = normalize(
    { id, text, layer: 'L1', importance, emotion },
    { now: T0 - daysAgo * DAY, sessionName: 't' }
  );
  m.id = id; // normalize 恒自生成 id，测试覆盖回可读名
  return m;
}

function rig({ memories, lexicon, traces0 = [], failWrite = false } = {}) {
  disk = [...(memories || [])];
  traces = [...traces0];
  strengthened = [];
  savedToDisk = 0;
  const decay = {
    current: (m, t) => decayCurrent(m, t ?? T0), // 真纯函数（R2-F-03/F-10：mock 保真）
    strengthen: (m, t) => {
      const r = decayStrengthen(m, t ?? T0); // 真纯函数（R2-F-02：对象签名+新对象）
      if (!r.重复) strengthened.push(r.memory.id);
      return r;
    },
  };
  return createRecall({
    getMemories: () => disk,
    lexicon: lexicon || fakeLexicon(),
    decay,
    readTraces: () => traces,
    saveTraces: (list) => {
      traces = list;
    },
    // R2-F-01：整库替换语义——收 (layer, body)，body 是整层外壳 JSON
    writeGuarded: (layer, content) => {
      if (layer !== 'l1') throw new Error(`意外层：${layer}`);
      if (failWrite) throw new Error('模拟落盘失败');
      disk = JSON.parse(content).body.memories;
      savedToDisk += 1;
      return { ok: true };
    },
    toL1File: (mems) => l1ToFile(mems), // 真格式转换（产出 {version,body:{memories}}）
    now: () => T0,
  });
}

function daysAgoOf(m) {
  return Math.round((T0 - Date.parse(m.recordedAt)) / DAY);
}

// ---------- 用例 ----------
describe('F8 recall 检索注入', () => {
  test('1. 正常问句：gate 放行→非空文本块+trace 落一条（state=assembled）', () => {
    const r = rig({ memories: [mem('m1', '小主喜欢深海幽光的环境', { daysAgo: 1 })] });
    const text = r.assembleContext('深海');
    assert.ok(text.includes('你记得的事'));
    assert.ok(text.includes('小主喜欢深海幽光的环境'));
    assert.equal(traces.length, 1);
    assert.equal(traces[0].picked.length, 1);
    assert.equal(traces[0].gate.passed, true);
    assert.equal(traces[0].state, 'assembled'); // R2-F-07：状态机
  });

  test('2. 低信息问句（词全不在库）：gate 拦整轮→空串零 rows 零 picked', () => {
    const r = rig({ memories: [mem('m1', '小主喜欢深海幽光的环境', { daysAgo: 1 })] });
    const text = r.assembleContext('高高兴兴出门去'); // 与库零交集 → score=0<0.8
    assert.equal(text, '');
    assert.equal(traces.length, 1);
    assert.equal(traces[0].gate.passed, false);
    assert.equal(traces[0].picked.length, 0);
    assert.equal(traces[0].rows.length, 0); // R2-F-10 缺口：gate 轮 rows 空
  });

  test('3. gate 样本<20：放行不拦', () => {
    // n=100 时 score=2×0.3=0.6<0.8 会拦；n=10 说话尺未养起来 → 放行
    const L = fakeLexicon({ n: 10, speech: 0.3, idfVal: 2 });
    const r = rig({ memories: [mem('m1', '小主喜欢深海幽光的环境', { daysAgo: 1 })], lexicon: L });
    const text = r.assembleContext('环境怎么样'); // 交集{环,境}
    assert.ok(text.includes('你记得的事')); // 不拦，照常装配
    assert.equal(traces[0].gate.passed, true);
  });

  test('4. evaluate：通用词滤掉后只剩稀有词命中', () => {
    const L = fakeLexicon({ common: ['小', '主', '今', '天', '想', '了'] });
    const r = rig({
      memories: [
        mem('m1', '小主今天上班忙', { daysAgo: 0 }),
        mem('m2', '虾皮无限量供应', { daysAgo: 3 }),
      ],
      lexicon: L,
    });
    // query「小主今天想虾皮了」滤通用词后只剩{虾,皮} → 只命中 m2
    const text = r.assembleContext('小主今天想虾皮了');
    assert.ok(text.includes('虾皮无限量供应'));
    assert.ok(!text.includes('上班忙'));
  });

  test('5. C 公式数值：s=命中词数×idf×speech，手算断言', () => {
    const L = fakeLexicon({ speech: 0.9, idfVal: 1 });
    const r = rig({ memories: [mem('m1', '深海 幽光 灯', { daysAgo: 1 })], lexicon: L });
    r.assembleContext('深海幽光');
    // 单字切分：query{深,海,幽,光}∩m1 词面{深,海,幽,光,灯}=4 词
    // s=4×1×0.9=3.6 → C=3.6/4.4；text 5 字<6 不触发整句顶板
    const row = traces[0].rows.find((x) => x.id === 'm1');
    assert.ok(Math.abs(row.C - 3.6 / 4.4) < 1e-9, `C=${row.C}`);
  });

  test('6. 整句包含≥6字（方向①记忆⊆query）：C 顶 0.85', () => {
    const r = rig({ memories: [mem('m1', '小主喜欢深夜加班吃虾皮', { daysAgo: 1 })] });
    r.assembleContext('你还记得小主喜欢深夜加班吃虾皮吗');
    const row = traces[0].rows.find((x) => x.id === 'm1');
    assert.equal(row.C, 0.85);
  });

  test('6b. R2-F-06 方向②（query⊆记忆，query≥6字）：C 顶 0.85', () => {
    // 真实场景：记忆存约定原句，小主直接引用其中一截原话
    const r = rig({ memories: [mem('m1', '纸短情长爱意难平朝暮与共白首不相', { daysAgo: 1 })] });
    r.assembleContext('纸短情长爱意难平'); // 8 字逐字躺在正文里
    const row = traces[0].rows.find((x) => x.id === 'm1');
    assert.equal(row.C, 0.85);
  });

  test('6c. R2-F-06 门槛：query<6字不触发方向②顶格（走词面分）', () => {
    // 防「吃饭」两字架空 IDF——顶格必须留给逐字引用的强信号
    const r = rig({ memories: [mem('m1', '深海幽光柔和的灯', { daysAgo: 1 })] });
    r.assembleContext('幽光'); // 2 字<6，被正文包含但不顶格
    const row = traces[0].rows.find((x) => x.id === 'm1');
    // 词面 s=2×0.9=1.8 → C=1.8/2.6
    assert.ok(Math.abs(row.C - 1.8 / 2.6) < 1e-9, `C=${row.C}`);
  });

  test('7. allocate 门槛：gate 放行但 C<0.3 → below_threshold 空手', () => {
    const L = fakeLexicon({ speech: 0.24, idfVal: 0.05 });
    // gate score=4×0.24=0.96 放行；s=4×0.012=0.048 → C≈0.055<0.3，且<0.225 慈悲也不补
    const r = rig({ memories: [mem('m1', '深海 幽光 灯', { daysAgo: 1 })], lexicon: L });
    const text = r.assembleContext('深海幽光');
    assert.equal(text, '');
    assert.equal(traces[0].rows[0].reason, 'below_threshold');
    assert.equal(traces[0].picked.length, 0);
  });

  test('8. 分档名额：过线最高 C 落 0.5 档→名额 4', () => {
    const L = fakeLexicon({ speech: 0.55, idfVal: 1 });
    // s=2×0.55=1.1 → C=1.1/1.9≈0.579 → ≥0.5 档名额 4；gate=1.1≥0.8 放行
    const ms = Array.from({ length: 9 }, (_, i) => {
      const c1 = '甲乙丙'[Math.floor(i / 3)];
      const c2 = '子丑寅'[i % 3];
      return mem(`m${i}`, `深海${c1}${c2}站${i}号`, { daysAgo: 1 }); // 词像度 4/7≈0.57<0.8 不触发去重
    });
    const r = rig({ memories: ms, lexicon: L });
    r.assembleContext('深海');
    assert.equal(traces[0].picked.length, 4);
    assert.equal(traces[0].rows.filter((x) => x.reason === 'weak').length, 5);
  });

  test('8b. R2-F-10 名额 6 档（maxC≥0.6）', () => {
    const L = fakeLexicon({ speech: 0.9, idfVal: 1 });
    // s=2×0.9=1.8 → C=1.8/2.6≈0.692 ≥0.6 → 名额 6
    const ms = Array.from({ length: 9 }, (_, i) => mem(`m${i}`, `深海${'甲乙丙丁戊己庚辛壬'[i]}站${i}号`, { daysAgo: 1 }));
    const r = rig({ memories: ms, lexicon: L });
    r.assembleContext('深海');
    assert.equal(traces[0].picked.length, 6);
    assert.equal(traces[0].rows.filter((x) => x.reason === 'weak').length, 3);
  });

  test('8c. R2-F-10 名额 3 档（C∈[0.4,0.5)）', () => {
    const L = fakeLexicon({ speech: 0.24, idfVal: 0.8 });
    // s=4×0.192=0.768 → C=0.768/1.568≈0.490 ∈[0.4,0.5) → 名额 3；gate=0.96 放行
    const ms = Array.from({ length: 4 }, (_, i) => mem(`m${i}`, `深海幽光${'甲乙丙丁'[i]}站${i}号`, { daysAgo: 1 }));
    const r = rig({ memories: ms, lexicon: L });
    r.assembleContext('深海幽光');
    assert.equal(traces[0].picked.length, 3);
    assert.equal(traces[0].rows.filter((x) => x.reason === 'weak').length, 1);
  });

  test('8d. R2-F-10 名额 1 档（C∈[0.3,0.4)）', () => {
    const L = fakeLexicon({ speech: 0.24, idfVal: 0.5 });
    // s=4×0.12=0.48 → C=0.48/1.28=0.375 ∈[0.3,0.4) → 名额 1；gate=0.96 放行
    const ms = [mem('m1', '深海幽光甲站1号', { daysAgo: 1 }), mem('m2', '深海幽光乙站2号', { daysAgo: 1 })];
    const r = rig({ memories: ms, lexicon: L });
    r.assembleContext('深海幽光');
    assert.equal(traces[0].picked.length, 1);
    assert.equal(traces[0].rows.filter((x) => x.reason === 'weak').length, 1);
  });

  test('8e. R2-F-10 P 降序（IDF 定方向）：稀有 query 词压常见词，不靠库序', () => {
    // query「深海灯」：灯 idf=3（稀有），深/海 idf=0.5
    // m1 含灯 s=4→C 高；m2 不含灯 s=1→C 低；m2 排数组前面，仍应 m1 先 picked
    const L = fakeLexicon({ speech: 0.9, idfVal: 1, idfMap: { 深: 0.5, 海: 0.5, 灯: 3 } });
    const r = rig({
      memories: [mem('m2', '深海幽光的环境', { daysAgo: 1 }), mem('m1', '深海边的灯', { daysAgo: 1 })],
      lexicon: L,
    });
    const text = r.assembleContext('深海灯');
    assert.ok(text.indexOf('深海边的灯') < text.indexOf('深海幽光的环境'), 'P 高者先注入');
    assert.equal(traces[0].picked[0], 'm1');
  });

  test('9. 去重：词像度≥0.80 只留 P 最高', () => {
    const L = fakeLexicon({ speech: 0.9, idfVal: 1 });
    const r = rig({
      memories: [
        mem('m1', '深海幽光柔和的灯', { daysAgo: 1 }),
        mem('m2', '深海幽光柔和的灯呀', { daysAgo: 2 }),
      ],
      lexicon: L,
    });
    r.assembleContext('深海幽光');
    assert.equal(traces[0].picked.length, 1);
    assert.equal(traces[0].picked[0], 'm1'); // P 最高（更新）
    assert.equal(traces[0].rows.find((x) => x.id === 'm2').reason, 'duplicate');
  });

  test('10. 800 字预算：整条放下才放，超预算截断（断言收紧至 810）', () => {
    const L = fakeLexicon({ speech: 0.9, idfVal: 1 });
    const long1 = '深海' + '很'.repeat(300) + '一';
    const long2 = '深海' + '蓝'.repeat(300) + '二';
    const long3 = '深海' + '紫'.repeat(300) + '三';
    const r = rig({
      memories: [mem('m1', long1, { daysAgo: 1 }), mem('m2', long2, { daysAgo: 2 }), mem('m3', long3, { daysAgo: 3 })],
      lexicon: L,
    });
    const text = r.assembleContext('深海');
    assert.ok(text.length <= 810, `len=${text.length}`); // R2-F-08：800 预算+块头 8 字符
    assert.ok(!text.includes('三'), '第三条应被预算截断');
    assert.equal(traces[0].rows.find((x) => x.id === 'm3').reason, 'budget');
  });

  test('10b. R2-F-08 预算口径：「一直：」前缀计入，恰好超线要拒', () => {
    const L = fakeLexicon({ speech: 0.9, idfVal: 1 });
    // importance=1、text 794 字：真实行 = 2('- ')+2('昨天')+1(' ')+3('一直：')+794 = 802 > 800
    // 旧 len 公式(794+2+4=800)会误放；新公式(794+2+7=803)正确拒收
    const long = '深' + '海'.repeat(793);
    const r = rig({ memories: [mem('m1', long, { importance: 1, daysAgo: 1 })], lexicon: L });
    const text = r.assembleContext('深海');
    assert.equal(text, '', '超预算整条不放');
    assert.equal(traces[0].rows.find((x) => x.id === 'm1').reason, 'budget');
    assert.equal(traces[0].picked.length, 0);
  });

  test('11. 慈悲条款：全库 C<0.3 → 从 C≥0.225 补 1 条', () => {
    const L = fakeLexicon({ speech: 0.24, idfVal: 0.25 });
    // gate=4×0.24=0.96 放行；s=4×0.06=0.24 → C=0.24/1.04≈0.2308 ∈[0.225,0.3)
    const r = rig({ memories: [mem('m1', '深海 幽光 灯', { daysAgo: 1 })], lexicon: L });
    const text = r.assembleContext('深海幽光');
    assert.ok(text.includes('深海')); // 门槛没过但慈悲补 1
    assert.equal(traces[0].rows[0].reason, 'mercy');
    assert.equal(traces[0].picked.length, 1);
  });

  test('12. render：相对时间+「一直：」标注块首', () => {
    const L = fakeLexicon({ speech: 0.9, idfVal: 1 });
    const r = rig({
      memories: [
        mem('m1', '小主的生日是十一月四日', { importance: 1, daysAgo: 40 }),
        mem('m2', '深海幽光柔和的灯', { daysAgo: 3 }),
      ],
      lexicon: L,
    });
    const text = r.assembleContext('深海幽光与小主');
    assert.ok(text.startsWith('【你记得的事】'));
    const alwaysLine = text.split('\n').find((l) => l.includes('一直：'));
    assert.ok(alwaysLine && alwaysLine.includes('小主的生日是十一月四日'));
    assert.ok(alwaysLine.includes('40 天前'));
    assert.ok(text.includes('- 3 天前 深海幽光柔和的灯'));
  });

  test('13. traces FIFO 100 条封顶', () => {
    const seed = Array.from({ length: 100 }, (_, i) => ({ query: `q${i}`, gate: {}, picked: [], rows: [] }));
    const r = rig({ memories: [mem('m1', '深海幽光的灯', { daysAgo: 1 })], traces0: seed });
    r.assembleContext('深海');
    assert.equal(traces.length, 100);
    assert.equal(traces[0].query, 'q1'); // 最旧的 q0 被挤掉
    assert.equal(traces[99].query, '深海');
  });

  test('14. markConsumed：回复重合→真强化+整库落盘（内容已变）；无重合→不动', () => {
    const L = fakeLexicon({ speech: 0.9, idfVal: 1 });
    const r = rig({ memories: [mem('m1', '深海幽光柔和的灯', { daysAgo: 1 })], lexicon: L });
    r.assembleContext('深海');
    assert.equal(strengthened.length, 0); // 装配不强化
    r.markConsumed('深海', '嗯，深海幽光确实柔和。');
    assert.deepEqual(strengthened, ['m1']);
    assert.equal(savedToDisk, 1); // 落盘走 writeGuarded('l1', 整库) 唯一门
    // R2-F-02：落盘的是 strengthen 产出的新对象，强化真的进了库
    const m1 = disk.find((x) => x.id === 'm1');
    assert.equal(m1.reinforceCount, 1);
    assert.equal(m1.lastReinforcedDay, '2026-12-10');
    assert.equal(traces.at(-1).state, 'consumed'); // R2-F-07：状态机
    // 同日重复 markConsumed：strengthen 重复 → 不重复落盘
    r.markConsumed('深海', '深海幽光再说一遍。');
    assert.equal(savedToDisk, 1);
    assert.equal(m1.reinforceCount, 1);
    // 无重合分支
    const r2 = rig({ memories: [mem('m1', '深海幽光柔和的灯', { daysAgo: 1 })], lexicon: L });
    r2.assembleContext('深海');
    r2.markConsumed('深海', '这个问题与记忆无关。');
    assert.equal(strengthened.length, 0);
    assert.equal(savedToDisk, 0);
  });

  test('14b. R2-F-10 markConsumed 无 trace：从未装配过 → 不动', () => {
    const L = fakeLexicon({ speech: 0.9, idfVal: 1 });
    const r = rig({ memories: [mem('m1', '深海幽光柔和的灯', { daysAgo: 1 })], lexicon: L });
    r.markConsumed('从未问过的句子', '深海幽光。');
    assert.equal(strengthened.length, 0);
    assert.equal(savedToDisk, 0);
  });

  test('14c. R2-F-10 写失败不追：writeGuarded 抛错不冒泡（沿 write.js 先例）', () => {
    const L = fakeLexicon({ speech: 0.9, idfVal: 1 });
    const r = rig({ memories: [mem('m1', '深海幽光柔和的灯', { daysAgo: 1 })], lexicon: L, failWrite: true });
    r.assembleContext('深海');
    assert.doesNotThrow(() => r.markConsumed('深海', '深海幽光确实柔和。'));
    assert.deepEqual(strengthened, ['m1']); // 强化已算，落盘失败不追（下次命中再补）
    assert.equal(traces.at(-1).state, 'assembled'); // 没落成不标 consumed
  });

  test('17. R2-F-05 gate 放行轮：零交集条目也入 rows reason=hard_gate', () => {
    const L = fakeLexicon({ speech: 0.9, idfVal: 1 });
    const r = rig({
      memories: [mem('m1', '深海幽光的灯', { daysAgo: 1 }), mem('m2', '饭堂的新菜单', { daysAgo: 1 })],
      lexicon: L,
    });
    r.assembleContext('深海'); // gate=1×0.9=0.9 放行；m2 与 query 零交集
    const row2 = traces[0].rows.find((x) => x.id === 'm2');
    assert.ok(row2, '零交集条目也要留取证');
    assert.equal(row2.reason, 'hard_gate');
  });

  test('15. 1.5s 缓存：同 query 二调走缓存不落 trace；不同 query 重算', () => {
    const L = fakeLexicon({ speech: 0.9, idfVal: 1 });
    const r = rig({ memories: [mem('m1', '深海幽光柔和的灯', { daysAgo: 1 })], lexicon: L });
    const t1 = r.assembleContext('深海');
    const t2 = r.assembleContext('深海'); // 1.5s 内（now 恒定）
    assert.equal(t1, t2);
    assert.equal(traces.length, 1); // 只落一次
    const t3 = r.assembleContext('幽光'); // 不同 query → 重算
    assert.ok(t3.includes('深海幽光柔和的灯'));
    assert.equal(traces.length, 2);
  });

  test('16. 纯函数性：装配不原地改 memories', () => {
    const L = fakeLexicon({ speech: 0.9, idfVal: 1 });
    const ms = [mem('m1', '深海幽光柔和的灯', { daysAgo: 1 })];
    const snapshot = JSON.stringify(ms);
    const r = rig({ memories: ms, lexicon: L });
    r.assembleContext('深海');
    assert.equal(JSON.stringify(disk), snapshot);
    assert.equal(disk.length, 1);
  });
});


// ---- F14-A 批补红（cc 全量 review）：D-01 replaced 过滤 / D-02 E 走 7 天聚光灯 ----

describe('F14-A D-01：replaced 条目留库不召回（docs/12 §14.1/§14.2）', () => {
  test('R-D01：被取代条目不进注入、不进 picked、不给 gate 供词面', () => {
    const old = mem('old-1', '小主身高一米七五', { emotion: 0.6 });
    old.status = 'replaced';
    const now1 = mem('new-1', '小主身高一米七六', { emotion: 0.6 });
    const r = rig({ memories: [old, now1] });
    const text = r.assembleContext('小主身高是多少');
    assert.ok(text.includes('一米七六'), '活跃条应注入');
    assert.ok(!text.includes('一米七五'), '被取代条不得注入');
    const tr = traces[traces.length - 1];
    assert.ok(!tr.picked.includes('old-1'), 'picked 不含 replaced');
    assert.ok(tr.rows.every((x) => x.id !== 'old-1'), 'rows 取证也不含 replaced（过滤在 evaluate 前）');
  });

  test('R-D01b：全库 replaced → 注入为空不炸', () => {
    const o1 = mem('o1', '小主爱喝咖啡', {}); o1.status = 'replaced';
    const o2 = mem('o2', '小主养猫', {}); o2.status = 'replaced';
    const r = rig({ memories: [o1, o2] });
    assert.equal(r.assembleContext('小主爱喝什么'), '');
  });
});

describe('F14-A D-02：E 用聚光灯衰减值，不用库存原始 emotion', () => {
  test('R-D02：decay.current 的 E 覆盖原始 emotion 参与排序', () => {
    // 库序 m1 在前；decay mock 对 m1 返回 E=0（聚光灯已冷）、对 m2 返回 E=1（聚光灯中）
    // 正确实现 → m2 P 更高排前；错误实现（都用原始 emotion=0.9）→ P 相同稳定排序保持库序 m1 在前
    const spy = {
      current: (m) => (m.id === 'm1' ? { A: 1, E: 0, P: 0 } : { A: 1, E: 1, P: 0 }),
      strengthen: (m) => ({ memory: m, 重复: false }),
    };
    const m1 = mem('m1', '小主喜欢吃草莓蛋糕', { emotion: 0.9 });
    const m2 = mem('m2', '小主喜欢吃芒果蛋糕', { emotion: 0.9 });
    const r = rig({ memories: [m1, m2] });
    // 用 spy decay 替换 rig 默认：手工重建
    const r2 = createRecall({
      getMemories: () => [m1, m2],
      lexicon: fakeLexicon(),
      decay: spy,
      readTraces: () => [],
      saveTraces: (l) => { traces = l; },
      writeGuarded: () => ({ ok: true }),
      toL1File: (x) => l1ToFile(x),
      now: () => T0,
    });
    const text = r2.assembleContext('小主喜欢吃什么蛋糕');
    const iM2 = text.indexOf('芒果');
    assert.ok(iM2 >= 0 && (text.indexOf('草莓') < 0 || iM2 < text.indexOf('草莓')), '聚光灯中的 m2 应排前');
  });
});
