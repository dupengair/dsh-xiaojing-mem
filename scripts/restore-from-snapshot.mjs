// scripts/restore-from-snapshot.mjs —— 从 snapshot 底片手动恢复 l1 主文件（F15-D29 配套，开发期自用工具不随发布分发）
// 用法：node scripts/restore-from-snapshot.mjs <底片目录> [--data-dir <数据根>]
//   底片目录=灰度手册 purge/replace 完成文案里给出的 snapshot/<戳>-… 目录
//   默认 data-dir=C:\Users\<你>\.dsh\xiaojing-mem（--data-dir 可覆盖）；仅支持 l1（其余层退出并提示）。
// 底片形态（F15-R3-D34-05 定案=三形态全兼容）：
//   ① json 数组，元素=记忆条目扁平化+deletedAt/reason 同层（F15-D32 方向 a 的 purge 底片）；
//   ② json 数组，元素=墓碑包装 {deletedAt, reason, original}（更早 wrapped 底片）；
//   ③ l1.json 外壳对象 {version, policy, purgeEpoch, body:{memories}}（F15-D34 起 purge 留底=整层）。
// 行为：解包 → 与现库 body.memories 按 id 合并（recordedAt 新者胜，不清新记忆）
//   → 写回外壳（保留原 version/policy/purgeEpoch）→ sig 侧车写 <层目录>/l1.sig（store-common 口径）。
// 恢复 0 条=报错退出（F15-R3-D34-05：不再静默谎报「恢复完成」）。
// 注意：恢复前请关闭 DSH 或停用本插件，避免并发写。
import { readFileSync, writeFileSync, readdirSync, existsSync, renameSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const snapDir = argv[0];
let dataRoot = 'C:/Users/' + process.env.USERNAME + '/.dsh/xiaojing-mem';
const ddIdx = argv.indexOf('--data-dir');
if (ddIdx >= 0 && argv[ddIdx + 1]) dataRoot = argv[ddIdx + 1];
if (!snapDir || !existsSync(snapDir)) { console.error('用法：node restore-from-snapshot.mjs <底片目录> [--data-dir <数据根>]'); process.exit(1); }

const layerDir = join(dataRoot, 'l1_memory');
const mainFile = join(layerDir, 'l1.json');
const sigFile = join(layerDir, 'l1.sig');
if (!existsSync(mainFile)) { console.error(`找不到主文件：${mainFile}`); process.exit(1); }

// ① 读现库
const shell = JSON.parse(readFileSync(mainFile, 'utf8'));
const cur = new Map((shell.body?.memories ?? []).map((m) => [m.id, m]));

// ② 遍历底片目录，三形态解包，合并（recordedAt 新者胜）
const upsert = (m) => {
  if (!m || !m.id) return 0;
  const old = cur.get(m.id);
  if (!old || String(m.recordedAt ?? '') > String(old.recordedAt ?? '')) { cur.set(m.id, m); return 1; }
  return 0;
};
let restored = 0;
for (const f of readdirSync(snapDir).filter((x) => x.endsWith('.json'))) {
  let arr;
  try { arr = JSON.parse(readFileSync(join(snapDir, f), 'utf8')); } catch (e) { console.warn(`跳过坏文件（${f}）：${e.message}`); continue; }
  if (Array.isArray(arr)) {
    // 形态 ①/②：数组元素=扁平条目 或 墓碑包装
    for (const wrap of arr) {
      const m = wrap?.original ?? wrap; // F15-D33 双形态兼容：D32 扁平化后元素直接是记忆条目（旧 wrapped 底片取 original）
      restored += upsert(m);
    }
  } else if (f === 'l1.json' && Array.isArray(arr.body?.memories)) {
    // 形态 ③：F15-D34 起 purge 底片=整层 l1.json 外壳
    for (const m of arr.body.memories) restored += upsert(m);
  } else {
    console.warn(`跳过非底片文件：${f}`);
  }
}
if (restored === 0) {
  console.error('恢复 0 条——底片里没有可合并的新条目（或全部比现库旧）。未做任何写入。');
  process.exit(2);
}

// ③ 写回外壳+sig 侧车
const keptShell = { ...shell, body: { ...(shell.body ?? {}), memories: [...cur.values()] } };
const json = JSON.stringify(keptShell, null, 2);
writeFileSync(mainFile + '.restoring', json, 'utf8');
renameSync(mainFile + '.restoring', mainFile); // 原子落位（同目录 rename）
const sig = createHash('sha256').update(json, 'utf8').digest('hex');
writeFileSync(sigFile, sig + '\n', 'utf8'); // 首行纯文本指纹（store-common parseSig 契约；写 JSON 会触发冻结链——F15-R4/N1）

console.log(`恢复完成：合计 ${cur.size} 条（本次新增/更新 ${restored}），主文件已原子写回并重签 sig。`);
console.log('请重启 DSH（或停用再启用插件）让内存态重新装载。');
