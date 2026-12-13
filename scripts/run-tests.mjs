// 同进程测试 runner（沙箱内 node --test spawn EPERM 的替代；F13 起沿用）
import { readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const dir = new URL('../tests/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.test.js')).sort();
let pass = 0, fail = 0; const failed = [];
for (const f of files) {
  try {
    await import(pathToFileURL(fileURLToPath(new URL(f, dir))).href);
    console.log('OK  ' + f);
  } catch (e) {
    fail++; failed.push(f + ' :: ' + (e.message ?? e));
    console.error('FAIL ' + f + ' :: ' + (e.stack ?? e).toString().split('\n').slice(0, 6).join('\n'));
  }
}
console.log(`\nfiles: ${files.length} pass ${files.length - fail} fail ${fail}`);
if (fail) { console.log(failed.join('\n')); process.exit(1); }
