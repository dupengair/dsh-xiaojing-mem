// scripts/restore-from-snapshot.mjs —— 从 snapshot 底片手动恢复 l1 主文件（F15-D29 配套，开发期自用工具不随发布分发）
// 用法：node scripts/restore-from-snapshot.mjs <底片目录> [--data-dir <数据根>]
//   底片目录=灰度手册 purge/replace 完成文案里给出的 snapshot/<戳>-… 目录（内含 <yyyy-mm>.json 月卷）
//   默认 data-dir=C:\Users\<你>\.dsh\xiaojing-mem（--data-dir 可覆盖）；仅支持 l1（其余层退出并提示）。
// 月卷/主文件形态（F15-D29 定案）：
//   底片月卷 = JSON 数组，元素=记忆条目扁平化+deletedAt/reason 同层（F15-D32 方向 a）；旧 wrapped 底片（含 original）仍兼容；
//   l1.json  = 外壳对象 {version, policy, purgeEpoch, body:{memories}}（store-l1 toFile/fromFile 口径）。
// 行为：解包 original → 与现库 body.memories 按 id 合并（recordedAt 新者胜，不清新记忆）
//   → 写回外壳（保留原 version/policy/purgeEpoch）→ sig 侧车写 <层目录>/l1.sig（store-common 口径，
//   按 body 写前内容 hash——与 writeGuarded 的 sig 口径一致，不触发冻结链）。
// 注意：恢复前请关闭 DSH 或停用本插件，避免并发写。
import { readFileSync, writeFileSync, readdirSync, existsSync, renameSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { homedir } from 'node:os';

const argv = process.argv.slice(2);
const snapDir = argv[0];
let dataDir = join(homedir(), '.dsh', 'xiaojing-mem');
for (let i = 1; i < argv.length; i++) {
  if (argv[i] === '--data-dir') dataDir = argv[++i];
}
if (!snapDir || !existsSync(snapDir)) {
  console.error('用法：node scripts/restore-from-snapshot.mjs <底片目录> [--data-dir <数据根>]');
  process.exit(1);
}
const layerDir = join(dataDir, 'l1_memory');
const mainPath = join(layerDir, 'l1.json');
const sigPath = join(layerDir, 'l1.sig'); // store-common 口径：pSig('l1') = <层目录>/l1.sig（不是 l1.json.sig）
const sha = (s) => createHash('sha256').update(s).digest('hex');

// 1) 底片月卷（*.json 数组）→ 解墓碑包装取 original
const restored = [];
for (const f of readdirSync(snapDir).filter((x) => x.endsWith('.json'))) {
  let arr;
  try { arr = JSON.parse(readFileSync(join(snapDir, f), 'utf8')); } catch (e) { console.warn(`跳过坏月卷（${f}）：${e.message}`); continue; }
  if (!Array.isArray(arr)) { console.warn(`跳过非数组月卷（${f}）`); continue; }
  for (const wrap of arr) {
    const m = wrap?.original ?? wrap; // F15-D33（复审 FIX-D03 复发修正）：双形态兼容——D32 扁平化后元素直接是记忆条目（旧 wrapped 底片仍可解）
    if (m && m.id) restored.push(m);
    else console.warn(`跳过无 original/id 的包装元素（${f}）`);
  }
}
console.log(`底片解析：${restored.length} 条记忆（已解墓碑包装）`);

// 2) 现库外壳 → body.memories 合并（recordedAt 新者胜；外壳其余字段原样保留）
if (!existsSync(mainPath)) { console.error(`现库不存在：${mainPath}`); process.exit(1); }
const shell = JSON.parse(readFileSync(mainPath, 'utf8'));
if (!shell?.body?.memories) { console.error('现库不是预期外壳形态（缺 body.memories）——中止以防写坏'); process.exit(1); }
const keyOf = (m) => m.id ?? `${m.recordedAt ?? ''}|${(m.text ?? '').slice(0, 40)}`;
const byId = new Map();
for (const m of shell.body.memories) byId.set(keyOf(m), m);
let fromSnap = 0; let newer = 0;
for (const m of restored) {
  const cur = byId.get(keyOf(m));
  if (!cur) { byId.set(keyOf(m), m); fromSnap += 1; }
  else if ((m.recordedAt ?? '') > (cur.recordedAt ?? '')) { byId.set(keyOf(m), m); newer += 1; }
}
const merged = [...byId.values()].sort((a, b) => (a.recordedAt ?? '').localeCompare(b.recordedAt ?? ''));

// 3) 写回外壳 + sig（store-common 同口径：sig.h = sha(body 之外的主文件全文？——writeGuarded 对 l1 的 content
//    即整个外壳 json 文本，sig.h=hash(该文本)。此处按「写回后的文件全文」重算，保证 judge 通过）
const bodyText = JSON.stringify({ ...shell, body: { ...shell.body, memories: merged } }, null, 2);
const tmp = `${mainPath}.restore-tmp`;
writeFileSync(tmp, bodyText);
renameSync(tmp, mainPath); // F15-D33（复审脚本质量 P2）：同步改名——异步 fire-and-forget 会让 sig 先于主文件落盘（竞态）
writeFileSync(sigPath, `${sha(bodyText)}\n`);
console.log(`恢复完成：合计 ${merged.length} 条（底片新增 ${fromSnap}、底片较新覆盖 ${newer}、现库保留 ${merged.length - fromSnap - newer}）`);
console.log(`主文件：${mainPath}\nsig 侧车：${sigPath}（已按内容重算）`);
console.log('请完全重启 DSH 后查看总览确认条数。');
