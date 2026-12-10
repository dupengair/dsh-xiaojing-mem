// recall.test.js — F8 第二关检索注入引擎（红→绿）
// docs/12 §8 六步流水：extract→gate→evaluate→allocate→render→traces
// 三保留：1.5s 缓存 / 「一直：」标注 / 慈悲条款；全注入制零真 IO
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRecall } from '../src/engine/recall.js';
import { normalize } from '../src/schema.js';

// ---------- rig：单字切分 fake 词典（中文没空格，词像度可控） ----------
const T0 = Date.parse('2026-12-10T12:00:00Z');
const DAY = 86400000;

function fakeLexicon({ common = [], speech = 0.9, idfVal = 1, n = 100 } = {}) {
  const commonSet = new Set(common);
  return {
    tokenize: (s) => new Set(String(s || '').toLowerCase().match(/[\u4e00-\u9fa5]|[a-z0-9]+/g) || []),
    commonRarity: (k) => (commonSet.has(k) ? 0.1 : 1),
    speechRarity: () => speech,
    idf: () => idfVal,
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

function rig({ memories, lexicon, traces0 = [] } = {}) {
  disk = [...(memories || [])];
  traces = [...traces0];
  strengthened = [];
  savedToDisk = 0;
  const decay = {
    current: (m) => (daysAgoOf(m) <= 7 ? 1 : 0.5), // 简化：7 天内满激活
    strengthen: (id) => strengthened.push(id),
  };
  return createRecall({
    getMemories: () => disk,
    lexicon: lexicon || fakeLexicon(),
    decay,
    readTraces: () => traces,
    saveTraces: (list) => {
      traces = list;
    },
    writeGuarded: (m) => {
      const i = disk.findIndex((x) => x.id === m.id);
      if (i >= 0) disk[i] = m;
      else disk.push(m);
      savedToDisk += 1;
      return { ok: true };
    },
    toL1File: () => 'l1',
    now: () => T0,
  });
}

function daysAgoOf(m) {
  return Math.round((T0 - Date.parse(m.recordedAt)) / DAY);
}

// ---------- 用例 ----------
describe('F8 recall 检索注入', () => {
  test('1. 正常问句：gate 放行→非空文本块+trace 落一条', () => {
    const r = rig({ memories: [mem('m1', '小主喜欢深海幽光的环境', { daysAgo: 1 })] });
    const text = r.assembleContext('深海');
    assert.ok(text.includes('你记得的事'));
    assert.ok(text.includes('小主喜欢深海幽光的环境'));
    assert.equal(traces.length, 1);
    assert.equal(traces[0].picked.length, 1);
    assert.equal(traces[0].gate.passed, true);
  });

  test('2. 低信息问句（词全不在库）：gate 拦整轮→空串零 rows', () => {
    const r = rig({ memories: [mem('m1', '小主喜欢深海幽光的环境', { daysAgo: 1 })] });
    const text = r.assembleContext('高高兴兴出门去'); // 与库零交集 → score=0<0.8
    assert.equal(text, '');
    assert.equal(traces.length, 1);
    assert.equal(traces[0].gate.passed, false);
    assert.equal(traces[0].picked.length, 0);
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

  test('6. 整句包含≥6字：C 顶 0.85', () => {
    const r = rig({ memories: [mem('m1', '小主喜欢深夜加班吃虾皮', { daysAgo: 1 })] });
    r.assembleContext('你还记得小主喜欢深夜加班吃虾皮吗');
    const row = traces[0].rows.find((x) => x.id === 'm1');
    assert.equal(row.C, 0.85);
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

  test('10. 800 字预算：整条放下才放，超预算截断', () => {
    const L = fakeLexicon({ speech: 0.9, idfVal: 1 });
    const long1 = '深海' + '很'.repeat(300) + '一';
    const long2 = '深海' + '蓝'.repeat(300) + '二';
    const long3 = '深海' + '紫'.repeat(300) + '三';
    const r = rig({
      memories: [mem('m1', long1, { daysAgo: 1 }), mem('m2', long2, { daysAgo: 2 }), mem('m3', long3, { daysAgo: 3 })],
      lexicon: L,
    });
    const text = r.assembleContext('深海');
    assert.ok(text.length <= 900, `len=${text.length}`);
    assert.ok(!text.includes('三'), '第三条应被预算截断');
    assert.equal(traces[0].rows.find((x) => x.id === 'm3').reason, 'budget');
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

  test('14. markConsumed：回复重合→strengthen+writeGuarded；无重合→不动', () => {
    const L = fakeLexicon({ speech: 0.9, idfVal: 1 });
    const r = rig({ memories: [mem('m1', '深海幽光柔和的灯', { daysAgo: 1 })], lexicon: L });
    r.assembleContext('深海');
    assert.equal(strengthened.length, 0); // 装配不强化
    r.markConsumed('深海', '嗯，深海幽光确实柔和。');
    assert.deepEqual(strengthened, ['m1']);
    assert.equal(savedToDisk, 1); // 落盘走 writeGuarded 唯一门
    const r2 = rig({ memories: [mem('m1', '深海幽光柔和的灯', { daysAgo: 1 })], lexicon: L });
    r2.assembleContext('深海');
    r2.markConsumed('深海', '这个问题与记忆无关。');
    assert.equal(strengthened.length, 0);
    assert.equal(savedToDisk, 0);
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
