#!/usr/bin/env node
// tests/scripts/coverage-report.mjs —— V8 覆盖率 → 按源文件函数/行覆盖汇总（F14-R2 覆盖率基线）
// 用法：NODE_V8_COVERAGE=<dir> node tests/scripts/run-tests.mjs && node tests/scripts/coverage-report.mjs <dir>
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir || !fs.existsSync(dir)) { console.error('用法: node scripts/coverage-report.mjs <NODE_V8_COVERAGE 目录>'); process.exit(1); }
const root = path.resolve(decodeURIComponent(new URL('../..', import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1'));
const srcDir = path.join(root, 'src');

// 收集 V8 JSON
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
const perFile = new Map(); // src 路径 → {lines: Map(line→covered?), funcs: {total, hit}}

for (const f of files) {
  const data = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  for (const entry of data.result) {
    const url = decodeURIComponent(entry.url).replace(/\\/g, '/');
    if (!url.includes('/src/') || url.endsWith('.test.js')) continue;
    const key = url.split('/src/')[1];
    const rec = perFile.get(key) ?? { covered: new Set(), all: new Set(), funcTotal: 0, funcHit: 0 };
    for (const fn of entry.functions) {
      // 顶层伪函数（range 0..全文）会让行覆盖虚高 100%——跳过：函数计数与行覆盖都排除
      if (fn.functionName === '' && fn.ranges.length && fn.ranges[0].startOffset === 0) continue;
      if (fn.functionName === '' && fn.ranges.length === 1 && fn.ranges[0].startOffset === 0 && fn.ranges[0].endOffset === entry.scriptLength) {
        // 顶层伪函数：行级覆盖来源
      }
      rec.funcTotal += 1;
      if (fn.ranges.some((r) => r.count > 0)) rec.funcHit += 1;
      for (const r of fn.ranges) {
        const cov = r.count > 0;
        // offset → 行号
        const srcPath = path.join(srcDir, key);
        if (!rec._src) rec._src = fs.readFileSync(srcPath, 'utf8');
        if (!rec._lineStarts) {
          rec._lineStarts = [0];
          for (let i = 0; i < rec._src.length; i++) if (rec._src[i] === '\n') rec._lineStarts.push(i + 1);
        }
        const lineOf = (off) => { let lo = 0, hi = rec._lineStarts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (rec._lineStarts[mid] <= off) lo = mid; else hi = mid - 1; } return lo + 1; };
        // 粗粒度：按块覆盖范围内每行标记（start 到 end 的行）
        const s = rec._lineStarts.length, a = lineOf(r.startOffset), b = lineOf(Math.min(r.endOffset, rec._src.length - 1));
        for (let ln = a; ln <= b; ln++) { rec.all.add(ln); if (cov) rec.covered.add(ln); }
      }
    }
    perFile.set(key, rec);
  }
}

let tAll = 0, tCov = 0, tF = 0, tFH = 0;
const rows = [];
for (const [k, r] of [...perFile.entries()].sort()) {
  const lines = r.all.size, cov = r.covered.size;
  tAll += lines; tCov += cov; tF += r.funcTotal; tFH += r.funcHit;
  rows.push(`${k.padEnd(34)} 行 ${String(cov).padStart(4)}/${String(lines).padStart(4)} (${lines ? ((cov / lines) * 100).toFixed(1) : '0'}%)  函数 ${r.funcHit}/${r.funcTotal}`);
}
console.log('F14-R2 覆盖率基线（NODE_V8_COVERAGE，函数块近似行级）');
console.log('='.repeat(70));
console.log(rows.join('\n'));
console.log('='.repeat(70));
console.log(`合计: 行覆盖 ${tCov}/${tAll} (${((tCov / tAll) * 100).toFixed(1)}%)  函数覆盖 ${tFH}/${tF} (${((tFH / tF) * 100).toFixed(1)}%)`);
console.log('\n零覆盖/低覆盖行（<50% 文件即白盒核对表重点）已列于上表');
