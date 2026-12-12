// F10 host.js 路径总管+fs 包装+错误包装 —— docs/12 §3（口径修订：同步原子写，小主拍板）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, rmSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHost } from '../src/host.js';
import { createLexicon } from '../src/engine/lexicon.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'xj-host-'));

test('host 1: paths(root) 返回全部常量路径，改布局只动一处', () => {
  const root = tmp();
  const h = createHost({ root });
  const p = h.paths();
  assert.equal(p.DATA_DIR, root);
  assert.equal(p.l0, `${root}/l0/l0.md`);
  assert.equal(p.l1, `${root}/l1/l1.json`);
  assert.equal(p.l2, `${root}/l2/l2.md`);
  assert.equal(p.l3, `${root}/l3/main.md`);
  assert.equal(p.ledger, `${root}/ledger.json`);
  assert.equal(p.config, `${root}/config.json`);
  assert.equal(p.personaSource, `${root}/persona.source.md`);
  assert.equal(p.persona, `${root}/persona.md`);
  assert.equal(p.archive, `${root}/archive`);
  assert.equal(p.reports, `${root}/reports`);
  for (const l of ['l0', 'l1', 'l2', 'l3']) {
    assert.equal(p.loop(l), `${root}/${l}/${l}.loop`);
    assert.equal(p.daily(l), `${root}/${l}/${l}.daily`);
    assert.equal(p.quar(l), `${root}/${l}/${l}.quar`);
    assert.equal(p.sig(l), `${root}/${l}/${l}.sig`);
  }
  rmSync(root, { recursive: true, force: true });
});

test('host 2: writeTextAtomic 真目录落盘，无 .tmp 残留', () => {
  const root = tmp();
  const h = createHost({ root });
  const f = join(root, 'l1', 'l1.json');
  h.writeTextAtomic(f, '{"a":1}');
  assert.equal(readFileSync(f, 'utf8'), '{"a":1}');
  assert.ok(!existsSync(`${f}.tmp`));
  // 覆盖写也原子
  h.writeTextAtomic(f, '{"a":2}');
  assert.equal(readFileSync(f, 'utf8'), '{"a":2}');
  assert.ok(!existsSync(`${f}.tmp`));
  rmSync(root, { recursive: true, force: true });
});

test('host 3: readText ENOENT → null（「没写过」不算错）；有内容原样返回', () => {
  const root = tmp();
  const h = createHost({ root });
  assert.equal(h.readText(join(root, 'nope.txt')), null);
  const f = join(root, 'x.txt');
  h.writeTextAtomic(f, '你好');
  assert.equal(h.readText(f), '你好');
  rmSync(root, { recursive: true, force: true });
});

test('host 4: 写失败（目录是文件占位）→ 抛带层标签错误 {op, cause}', () => {
  const root = tmp();
  const h = createHost({ root });
  const blocker = join(root, 'l1');
  writeFileSync(blocker, '我是文件不是目录'); // 让 mkdirp 失败
  assert.throws(
    () => h.writeTextAtomic(join(blocker, 'l1.json'), 'x'),
    (e) => e.op === 'write' && e.cause !== undefined && e.layer === 'fs'
  );
  rmSync(root, { recursive: true, force: true });
});

test('host 5: exists / mkdirp / remove / rename 真冒烟', () => {
  const root = tmp();
  const h = createHost({ root });
  const dir = join(root, 'l2');
  assert.equal(h.exists(dir), false);
  h.mkdirp(dir);
  assert.equal(h.exists(dir), true);
  const f = join(dir, 'a.md');
  h.writeTextAtomic(f, '日记');
  const f2 = join(dir, 'b.md');
  h.rename(f, f2);
  assert.equal(h.exists(f), false);
  assert.equal(h.readText(f2), '日记');
  h.remove(f2);
  assert.equal(h.exists(f2), false);
  rmSync(root, { recursive: true, force: true });
});

test('host 6: 收口验证 —— src/ 里除 host.js 与 store-common（注入参数）外不得 import node:fs', () => {
  // 沙箱禁 spawn（EPERM 教训：host6 初版用 execSync grep 被拦）——用 node 自身递归扫描
  const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
  const hits = [];
  const walk = (d) => {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.js') && readFileSync(p, 'utf8').includes("from 'node:fs'")) hits.push(f.name);
    }
  };
  walk(srcDir);
  const violators = hits.filter((f) => f !== 'host.js' && f !== 'store-common.js');
  assert.deepEqual(violators, []);
});

test('host 8: lexicon 改造后——行数组注入可用，无注入=空表兜底（不再自己碰盘）', () => {
  const lex = createLexicon({ freqMap: ['虾皮 999', '水缸 888'] });
  assert.equal(lex.commonRarity('虾皮'), 999 / 99);
  assert.equal(lex.commonRarity('表外词'), 1);
  const lexEmpty = createLexicon({});
  assert.equal(lexEmpty.commonRarity('任意词'), 1); // 空表恒 1
});

test('host 7: paths 换根可移植（同函数不同 root 全套独立）', () => {
  const a = tmp(); const b = tmp();
  const pa = createHost({ root: a }).paths();
  const pb = createHost({ root: b }).paths();
  assert.ok(pa.l1 !== pb.l1 && pa.l1.startsWith(a) && pb.l1.startsWith(b));
  rmSync(a, { recursive: true, force: true });
  rmSync(b, { recursive: true, force: true });
});

test('host 8: lexicon / import-legacy 改走注入 fs（收口后不再裸 import）', () => {
  // 静态断言由 host 6 兜底；此处验证 lexicon 行数组注入可用（词表由壳装配传入）
  const lex = createLexicon({ freqMap: ['虾皮 999', '水缸 888'] });
  assert.equal(lex.commonRarity('虾皮'), 999 / 99);
  assert.equal(lex.commonRarity('表外词'), 1);
  const lexEmpty = createLexicon({});
  assert.equal(lexEmpty.commonRarity('任意词'), 1); // 无注入=空表兜底（不再自己碰盘）
});

// R5(1.48) F14 白盒补红：readText ENOENT→null、readdir ENOENT→[]（容错=「没写过」不算错）
test('R5(1.48) readText 不存在→null；readdir 不存在目录→[]；存在路径行为不变', () => {
  const root = tmp();
  const h = createHost({ root });
  assert.equal(h.readText(join(root, 'no-such-file.txt')), null);
  assert.deepEqual(h.readdir(join(root, 'no-such-dir')), []);
  // 存在路径行为不变（防容错吞掉真内容）
  mkdirSync(join(root, 'there'), { recursive: true });
  writeFileSync(join(root, 'there', 'f.txt'), 'hello');
  assert.equal(h.readText(join(root, 'there', 'f.txt')), 'hello');
  assert.deepEqual(h.readdir(join(root, 'there')), ['f.txt']);
  rmSync(root, { recursive: true, force: true });
});