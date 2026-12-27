// F1 功能点 A：schema+normalize —— 用例设计 8 条（1.3 对齐稿，小主拍板 2026-12-07）
// 行为描述不写函数名（2.2 粒度定调）；时钟与随机数注入（nowClock 注入制，docs/12 §0.3）。
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { L1_FIELDS, makeShell, normalize, toIso } from '../../src/schema.js';

// 固定时钟：2026-12-07T08:00:00.000Z（UTC ISO 定长，字典序=时间序）
const NOW = Date.UTC(2026, 11, 7, 8, 0, 0);
const NOW_ISO = '2026-12-07T08:00:00.000Z';
// 固定随机源：确定性测试（0.5 → 36 进制 3 位内某定值）
const rng = () => 0.5;
const ctx = (over = {}) => ({ now: NOW, sessionName: '工作室', rng, ...over });

describe('F1 一条记忆进来，出来就该是十八般齐全的（全参数 golden 快照）', () => {
  test('全参数输入 → 19 个字段一个不缺、值全部正确', () => {
    const m = normalize(
      {
        text: '晚安流程：只在真正告别时写日记',
        importance: 1,
        emotion: 0.8,
        factKey: '约定.晚安流程',
        validFrom: '2026-11-16T00:00:00.000Z',
      },
      ctx(),
    );
    assert.deepEqual(m, {
      id: m.id, // id 由时间戳+随机生成，格式在下方单独验
      text: '晚安流程：只在真正告别时写日记',
      importance: 1,
      related: [],
      activation0: 1,
      activationAnchor: 1,
      status: 'active',
      factKey: '约定.晚安流程',
      replacedBy: null,
      validFrom: '2026-11-16T00:00:00.000Z',
      recordedAt: NOW_ISO,
      emotion: 0.8,
      emotionSource: 'self',
      tag: '工作室',
      reinforcedAt: null,
      lastReinforcedDay: null,
      reinforceCount: 0,
      reason: null,
      deletedAt: null,
    });
    assert.deepEqual(Object.keys(m).sort(), [...L1_FIELDS].sort());
  });
});

describe('F1 只给我一句话，其余你补齐（最简参数默认值）', () => {
  test('只传 text → 默认值全部补齐', () => {
    const m = normalize({ text: '小主喜欢虾皮' }, ctx());
    assert.equal(m.importance, 0.5); // 两档参数默认 event
    assert.equal(m.emotion, null); // 聚光灯不亮
    assert.equal(m.factKey, null);
    assert.equal(m.validFrom, NOW_ISO); // 没说何时成立 → 即如今日
    assert.equal(m.recordedAt, NOW_ISO);
    assert.equal(m.status, 'active');
    assert.deepEqual(m.related, []);
    assert.equal(m.reinforceCount, 0);
  });
});

describe('F1 出格的数要按回来（clamp 三连）', () => {
  test('text 含换行 → 折叠为空格（R2-F-04：注入块反伪造，源头消毒）', () => {
    const m1 = normalize({ text: '第一行\n第二行' }, ctx());
    assert.equal(m1.text, '第一行 第二行');
    const m2 = normalize({ text: 'win\r\n换行也折' }, ctx());
    assert.equal(m2.text, 'win 换行也折');
    // 全空白行折叠后 trim 不为空才放行；纯换行算空 text 拒收
    assert.throws(() => normalize({ text: ' \n ' }, ctx()), /text/);
  });
  test('importance=2 → 1；emotion=-0.5 → 0；0.7 原样通过', () => {
    assert.equal(normalize({ text: 'x', importance: 2 }, ctx()).importance, 1);
    assert.equal(normalize({ text: 'x', emotion: -0.5 }, ctx()).emotion, 0);
    assert.equal(normalize({ text: 'x', emotion: 0.7 }, ctx()).emotion, 0.7);
  });
  test('importance=0.7 原样通过（R1.8 F-10：clamp 任意值，两档语义由工具 description 引导）', () => {
    assert.equal(normalize({ text: 'x', importance: 0.7 }, ctx()).importance, 0.7);
    assert.equal(normalize({ text: 'x', importance: 0.35 }, ctx()).importance, 0.35);
  });
});

describe('F1 没说情绪来源，就是我自己的（emotionSource 恒定）', () => {
  test('emotion=null 也标 emotionSource=self（V1 恒定，外部接入留给总开关）', () => {
    const m = normalize({ text: 'x' }, ctx());
    assert.equal(m.emotion, null);
    assert.equal(m.emotionSource, 'self');
  });
});

describe('F1 每条记忆都有自己独一无二的名字（id 格式与唯一性）', () => {
  test('id 以 m 开头：36 进制时间戳+随机 3 位', () => {
    const m = normalize({ text: 'x' }, ctx());
    assert.match(m.id, /^m[0-9a-z]+[0-9a-z]{3}$/);
    // 时间戳段=NOW 的 36 进制（id 去掉 m 和末 3 位随机段）
    const stamp = m.id.slice(1, -3);
    assert.equal(parseInt(stamp, 36), NOW);
  });
  test('同一毫秒、不同随机源 → id 不同', () => {
    const a = normalize({ text: 'x' }, ctx({ rng: () => 0.1 }));
    const b = normalize({ text: 'x' }, ctx({ rng: () => 0.9 }));
    assert.notEqual(a.id, b.id);
  });
});

describe('F1 时间一律 UTC 定长（字典序=时间序）', () => {
  test('toIso 输出 UTC ISO 8601 定长字符串', () => {
    assert.equal(toIso(NOW), NOW_ISO);
    assert.equal(toIso(Date.UTC(2026, 0, 1, 0, 0, 0)), '2026-01-01T00:00:00.000Z');
  });
});

describe('F1 过去的事今天才记下（补记场景，双时间戳的意义）', () => {
  test('显式 validFrom=过去 → 尊重传入值，recordedAt 仍=now', () => {
    const m = normalize(
      { text: '旧事', validFrom: '2026-01-01T00:00:00.000Z' },
      ctx(),
    );
    assert.equal(m.validFrom, '2026-01-01T00:00:00.000Z');
    assert.equal(m.recordedAt, NOW_ISO);
  });
});

describe('F1 半成品不许出厂（非法输入四连）', () => {
  test('text 为空字符串 → 抛错', () => {
    assert.throws(() => normalize({ text: '' }, ctx()), /text/);
  });
  test('text 缺失 → 抛错', () => {
    assert.throws(() => normalize({}, ctx()), /text/);
  });
  test('text 非字符串 → 抛错', () => {
    assert.throws(() => normalize({ text: 42 }, ctx()), /text/);
  });
  test('factKey 非法：空串/两个点 → 抛错（只查形：非空+点不超过一个）', () => {
    assert.throws(() => normalize({ text: 'x', factKey: '' }, ctx()), /factKey/);
    assert.throws(() => normalize({ text: 'x', factKey: '她.身高.170' }, ctx()), /factKey/);
    assert.doesNotThrow(() => normalize({ text: 'x', factKey: '约定.晚安流程' }, ctx()));
    assert.doesNotThrow(() => normalize({ text: 'x', factKey: '心情' }, ctx()));
  });
  test('importance 非数值 → 抛错（clamp 只管范围不管类型）', () => {
    assert.throws(() => normalize({ text: 'x', importance: '很高' }, ctx()), /importance/);
  });
});

describe('F1 库文件的外壳（makeShell）', () => {
  test('外壳四键齐全，purgeEpoch 从 0 起', () => {
    const shell = makeShell({ policy: { threshold: 0.3 } });
    assert.equal(shell.version, 1);
    assert.deepEqual(shell.policy, { threshold: 0.3 });
    assert.equal(shell.purgeEpoch, 0);
    assert.ok('body' in shell);
  });
});

// ===== F15-D14：装机实证两连（12-19 凌晨）=====
describe('F15-D14 装机实证补锁', () => {
  test('d14a: importance 数值字符串宽容收下（"0.5" → 0.5，落库仍为 number）', () => {
    const m = normalize({ text: 'D14 字符串数值测试', importance: '0.5', at: NOW_ISO }, ctx());
    assert.equal(typeof m.importance, 'number');
    assert.equal(m.importance, 0.5);
  });
  test('d14b: 非数值字符串照旧拒收（"高" 仍报必须是数值）', () => {
    assert.throws(() => normalize({ text: 'x', importance: '高', at: NOW_ISO }, ctx()), /必须是数值/);
  });
  test('d14c: 字符串化 null 视为未提供（F15-U-W6B2 新机实证："emotion":"null" 不再报必须是数值）', () => {
    const a = normalize({ text: 'x', emotion: 'null', at: NOW_ISO }, ctx()); // 字符串 "null"——真机穿透形态
    assert.equal(a.emotion, null);
    const b = normalize({ text: 'x', emotion: null, at: NOW_ISO }, ctx()); // 显式 null
    assert.equal(b.emotion, null);
    const c = normalize({ text: 'x', importance: 'null', at: NOW_ISO }, ctx()); // importance 同防线 → 默认 0.5
    assert.equal(c.importance, 0.5);
    const d = normalize({ text: 'x', importance: ' undefined ', at: NOW_ISO }, ctx());
    assert.equal(d.importance, 0.5);
    const e = normalize({ text: 'x', emotion: '', at: NOW_ISO }, ctx()); // 空串同视为未提供
    assert.equal(e.emotion, null);
  });
});