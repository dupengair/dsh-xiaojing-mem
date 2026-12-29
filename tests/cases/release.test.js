// tests/release.test.js —— 版本发布检查（灰度 D00 复盘产出：A 自动化+B 流程检查单）
// 依据：灰度手册 §2.2 步2 过程记录 D00——本机有≠仓库有≠新机有，分发前锁死文件完备性。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dirname, '..', '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

/** glob 极简展开：只支持 files 声明用到的 <字面路径> / <dir>/ 递归 / *.ext 单层通配 */
function expandGlob(pattern) {
  const abs = path.join(root, pattern);
  if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return [pattern];
  const base = pattern.replace(/\/\*\*?.*$/, ''); // 目录前缀
  const baseAbs = path.join(root, base);
  if (!fs.existsSync(baseAbs) || !fs.statSync(baseAbs).isDirectory()) return [];
  const tail = pattern.slice(base.length + 1); // 如 **/*.json 或 *.json
  const out = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (tail.startsWith('**')) walk(path.join(dir, e.name), r);
      } else if (matchTail(tail, e.name)) out.push(`${base}/${r}`);
    }
  };
  walk(baseAbs, '');
  return out;
}
function matchTail(tail, name) {
  if (tail.startsWith('**/')) return matchTail(tail.slice(3), name) || tail === `**/${name}`;
  if (tail.startsWith('*.')) return name.endsWith(tail.slice(1));
  return tail === name;
}

test('R-发布 1: files 声明的每个文件磁盘存在且被 git 追踪（D00 防回归：本机有≠仓库有）', () => {
  const declared = (pkg.files ?? []).flatMap((p) => (p.includes('*') ? expandGlob(p) : [p]));
  assert.ok(declared.length > 0, 'files 声明非空');
  const missing = declared.filter((f) => !fs.existsSync(path.join(root, f)));
  assert.deepEqual(missing, [], `files 声明了但磁盘不存在: ${missing.join(', ')}`);
  // git 追踪核对（沙箱 spawn 被拦时跳过并注明——本机/新机实跑环境必过）
  const git = spawnSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' });
  if (git.error || git.status !== 0) return; // 环境无 git 时不在沙箱内强求
  const tracked = new Set(git.stdout.split('\n').map((s) => s.trim()).filter(Boolean));
  // 只对「文件」条目对账——files 声明目录合法（npm 递归打包），目录不会出现在 git ls-files（只列文件）
  const fileEntries = declared.filter((f) => fs.statSync(path.join(root, f)).isFile());
  const untracked = fileEntries.filter((f) => !tracked.has(f));
  assert.deepEqual(untracked, [], `磁盘存在但未被 git 追踪（.gitignore 白名单吞文件?）: ${untracked.join(', ')}`);
});

test('R-发布 2: bundle 关键件齐备——cordis.patch.yml 声明 + apply 导出 + client 导出（D01/D03/D04 防回归）', () => {
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml', 'dsh.bundle.patch 声明');
  assert.ok(fs.existsSync(path.join(root, 'cordis.patch.yml')), 'cordis.patch.yml 在包内');
  const patch = fs.readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8');
  assert.ok(patch.includes(`name: ${pkg.name}`), 'patch insert 行指向本包');
  const idx = fs.readFileSync(path.join(root, 'src', 'index.js'), 'utf8');
  assert.ok(idx.includes('export function apply'), 'apply 导出存在（G1）');
  assert.ok(!/export default/.test(idx), '不得混用 default 导出（D01 教训：do not mix forms）');
  assert.equal(pkg.exports['./client'], './src/client.js', 'client 导出');
  const client = fs.readFileSync(path.join(root, 'src', 'client.js'), 'utf8');
  assert.ok(client.includes('__ModuleLoader__.load'), 'client 为 ModuleLoader 形态（G3）');
});

test('R-发布 2a: web.handle 的每个 exact 路径都在 index.js routePaths 注册（真机 404 空 body 盲区防回归，2026-12-30）', () => {
  const idx = fs.readFileSync(path.join(root, 'src', 'index.js'), 'utf8');
  const web = fs.readFileSync(path.join(root, 'src', 'web.js'), 'utf8');
  // routePaths 数组项
  const registered = new Set([...idx.matchAll("'(/xiaojing-mem/[^']+)'")].map((m) => m[1]));
  // web.handle 分支里的 exact 路径（=== '/xxx' 形态；startsWith 的动态段不计）
  const handled = [...web.matchAll(/path === '(\/[^']+)'/g)].map((m) => `/xiaojing-mem${m[1]}`);
  const missing = handled.filter((p) => !registered.has(p));
  assert.deepEqual(missing, [], `web.handle 支持但 routePaths 漏注册（宿主 404 空 body）: ${missing.join(', ')}`);
});

test('R-发布 3: 工具 schema 卫生——parameters 全为结构化对象，值不得是字符串（D06 防回归）', () => {
  const idx = fs.readFileSync(path.join(root, 'src', 'engine', 'write.js'), 'utf8');
  const dis = fs.readFileSync(path.join(root, 'src', 'engine', 'distill.js'), 'utf8');
  for (const [name, src] of [['remember', idx], ['write_diary', dis]]) {
    const i = src.indexOf(`name: '${name}'`);
    assert.ok(i >= 0, `${name} 工具存在`);
    const seg = src.slice(i, i + 2000);
    const pi = seg.indexOf('parameters: {');
    assert.ok(pi >= 0, `${name} 声明了 parameters`);
    const segP = seg.slice(pi, pi + 300);
    assert.ok(!/parameters: \{ \w+: '/.test(segP), `${name} parameters 值不得是字符串（D06 真凶）`);
    assert.ok(/type: '/.test(segP), `${name} parameters 字段带 type 声明`);
  }
});

// ---- F15-D15：发布检查——文件名不许再穿马甲（src 里 main.md 只允许出现在 L2 日记镜像语境）----
test('R-发布 4 (F15-D15): src 里 main.md 只允许出现在 l2 语境——L1/L3 内容是 JSON，不得再叫 main.md', () => {
  const walk = (dir, rel = '') => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const r = rel ? `${rel}/${e.name}` : e.name;
    return e.isDirectory() ? walk(path.join(dir, e.name), r) : (e.name.endsWith('.js') ? [r] : []);
  });
  const offenders = [];
  for (const rel of walk(path.join(root, 'src'))) {
    fs.readFileSync(path.join(root, 'src', rel), 'utf8').split('\n').forEach((line, i) => {
      const cm = line.search(/(^|\s)\/\//); // 行注释起点（行首或空白后的 //）
      const code = cm === -1 ? line : line.slice(0, cm);
      if (/\bmain\.md\b/.test(code) && !/\bl2(_\w+)?\b/.test(code)) offenders.push(`src/${rel}:${i + 1}  ${line.trim()}`); // l2(_diary)=F15-D19 混合名目录后守卫跟上（R7 自检 2026-12-24）
    });
  }
  assert.deepEqual(offenders, [], '以下代码行的 main.md 不在 l2 语境（L1/L3 主文件应为 .json）');
});
