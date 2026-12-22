// scripts/restore-from-snapshot.mjs —— 从 snapshot 底片手动恢复层主文件（F15-D29，P-9）
// 用法：node scripts/restore-from-snapshot.mjs <底片目录> [--layer l1] [--data-dir <数据根>]
//   底片目录=灰度手册 purge/replace 完成文案里给出的 snapshot/<戳>-… 目录
//   默认 layer=l1、data-dir=C:\Users\<你>\.dsh\xiaojing-mem（可用 --data-dir 覆盖）
// 行为：读底片月卷（jsonl 行式）→ 解析每行 → 与现库按 id 合并（recordedAt 新者胜，不丢新记忆）
//   → 以 store-common 同规格（两空格缩进 json + sha256 sig 侧车）原子写回主文件。
// 注意：恢复前请先关闭 DSH 或至少停用本插件，避免并发写。
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, basename } from 'node:path';
import { homedir } from 'node:os';

const argv = process.argv.slice(2);
const snapDir = argv[0];
let layer = 'l1';
let dataDir = join(homedir(), '.dsh', 'xiaojing-mem');
for (let i = 1; i < argv.length; i++) {
  if (argv[i] === '--layer') layer = argv[++i];
  if (argv[i] === '--data-dir') dataDir = argv[++i];
}
if (!snapDir || !existsSync(snapDir)) {
  console.error('用法：node scripts/restore-from-snapshot.mjs <底片目录> [--layer l1] [--data-dir <数据根>]');
  process.exit(1);
}
const sha = (s) => createHash('sha256').update(s).digest('hex');
const MAIN = { l0: 'persona.source.md', l1: 'l1.json', l2: 'main.md', l3: 'l3.json', ledger: 'ledger.json' };
const DIR_OF = { l0: 'l0_persona', l1: 'l1_memory', l2: 'l2_diary', l3: 'l3_session', ledger: 'ledger' };
const atomicPut = (p, text) => {
  mkdirSync(dirname(p), { recursive: true });
  const tmp = `${p}.tmp-${Math.random().toString(36).slice(2, 8)}`;
  writeFileSync(tmp, text);
  renameSync(tmp, p);
};

// 1) 收集底片里的月卷（*.jsonl），按行解析
const lines = [];
for (const f of readdirSync(snapDir).filter((x) => x.endsWith('.jsonl'))) {
  for (const line of readFileSync(join(snapDir, f), 'utf8').split('\n')) {
    const s = line.trim();
    if (!s) continue;
    try { lines.push(JSON.parse(s)); } catch (e) { console.warn(`跳过坏行（${f}）：${e.message}`); }
  }
}
console.log(`底片解析：${lines.length} 行`);

// 2) 读现库（如存在）按 id 合并——recordedAt 新者胜，两侧独有条目全保留
const mainPath = join(dataDir, DIR_OF[layer] ?? layer, MAIN[layer] ?? 'l1.json');
let current = [];
if (existsSync(mainPath)) {
  try { current = JSON.parse(readFileSync(mainPath, 'utf8')); } catch { console.warn('现库解析失败，按空库处理'); }
}
const byId = new Map();
const keyOf = (m) => m.id ?? `${m.recordedAt ?? ''}|${(m.text ?? '').slice(0, 40)}`;
for (const m of current) byId.set(keyOf(m), m);
let fromSnap = 0; let keptNewer = 0;
for (const m of lines) {
  const k = keyOf(m); const cur = byId.get(k);
  if (!cur) { byId.set(k, m); fromSnap += 1; }
  else if ((m.recordedAt ?? '') > (cur.recordedAt ?? '')) { byId.set(k, m); keptNewer += 1; }
}
const merged = [...byId.values()].sort((a, b) => (a.recordedAt ?? '').localeCompare(b.recordedAt ?? ''));

// 3) 以 store-common 同规格写回（两空格缩进 json + sha256 sig 侧车，原子写）
const body = JSON.stringify(merged, null, 2);
const tmp = `${mainPath}.restore-tmp`;
writeFileSync(tmp, body);
renameSync(tmp, mainPath);
writeFileSync(`${mainPath}.sig`, `${sha(body)}\n`);
console.log(`恢复完成：合计 ${merged.length} 条（底片新增 ${fromSnap}、底片较新覆盖 ${keptNewer}、现库保留 ${merged.length - fromSnap - keptNewer}）`);
console.log(`主文件：${mainPath}`);
console.log(`sig 侧车：${mainPath}.sig（已按内容重算，不会触发冻结链）`);
console.log('请完全重启 DSH 后查看总览确认条数。');
