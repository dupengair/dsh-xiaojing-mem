// src/migrate/import-legacy.js —— F9-A：旧库（dsh-fish-memory ws_*.json）迁移桥
// 素材：docs/12 §12（六步流水/三设计点）+ 开站实测（旧库字段为 ISO 串；毫秒只出现在更老版本）。
// 哲学（架构期定稿）：插件对旧库零感知，只保留随时可用的导入；源库只读零触碰。
// 六步：①解析旧库 → ②字段映射（时间容错转换/importance/emotion 标 legacy/related 合并 tags）
//       → ③逐条走 addMemory 同一门（幂等）→ ④traces/policy 不搬；deleted 条目按 F15-D34 拍板 A 一并搬（透传 status/reason/deletedAt）
//       → ⑤批量扩词一轮（不逐条调后台）→ ⑥报告+台账记 import 一笔。
// 实现期发现（2026-12-11，已落测试）：normalize 需透传 recordedAt（衰减语义）；quota 快照恢复
// ——导入 N 条不污染当天日常配额记账（8/天 是「日常写入」的概念，导入是迁移动作，台账单记）。
// F10 收口（2026-12-11）：fs 三件套改注入（io:{readFile,readdir,exists}）——本模块不再裸 import
// node:fs；壳 index.js 装配时传真 host 包装（测试传内存版）。

import { join } from 'node:path';

/** 旧时间 → UTC ISO 定长串。容错三态：数字（毫秒，更老版本）→ 转换；ISO 串 → 原样；null/undefined → null */
function toIsoCompat(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return new Date(v).toISOString();
  return String(v); // 旧库实测已是 ISO 字符串
}

export function createImportLegacy({
  addMemory,
  getMemories,
  toL1File,
  writeGuarded,
  flushEnrich,
  expanderBatch,
  readLedger,
  saveLedger,
  now,
  io, // F10 收口：{ exists(dir), readdir(dir)→string[], readFile(path)→string }（壳传真 host 包装；测试传内存版）
}) {
  const _exists = io?.exists ?? (() => false);
  const _readdir = io?.readdir ?? (() => []);
  const _readFile = io?.readFile ?? (() => { throw new Error('io 未注入'); });
  /** 列出目录里的合法旧库文件（.json 优先，排除 .bak；解析失败标记坏文件不中断） */
  function listLegacyFiles(dir) {
    if (!_exists(dir)) return [];
    return _readdir(dir)
      .filter((f) => f.endsWith('.json') && !f.endsWith('.bak'))
      .map((f) => {
        try {
          const doc = JSON.parse(_readFile(join(dir, f)));
          if (!Array.isArray(doc.memories)) return { file: f, err: 'memories 不是数组' };
          return { file: f, doc };
        } catch (e) {
          return { file: f, err: `解析失败：${e.message}` };
        }
      });
  }

  /** ①探测：零写入，返回每个库文件的条数与时间范围（设置页展示用） */
  function inspectLegacy(dir) {
    const found = listLegacyFiles(dir)
      .filter((x) => x.doc)
      .map(({ file, doc }) => {
        const times = doc.memories.map((m) => toIsoCompat(m.at)).filter(Boolean).sort();
        return {
          文件: file,
          模式: file.includes('ws_') ? 'workspace' : 'session',
          条数: doc.memories.length,
          时间范围: [times[0] ?? null, times[times.length - 1] ?? null],
        };
      });
    return { found };
  }

  /** ②字段映射：旧条 → addMemory 入参（19 字段 schema 由 normalize 兜底） */
  function mapEntry(m) {
    return {
      text: m.text,
      importance: m.importance, // ≥1 的旧条保持数值（decay 里 importance=1 永不衰减，层级的现代表达）
      emotion: m.emotion === undefined ? null : m.emotion,
      emotionSource: 'legacy', // 来源可查（normalize 只认 'legacy' | 'self'）
      factKey: null, // 旧库无事实键概念，不硬造
      related: [...(m.related ?? [])], // 旧 related 原样带入；空则留给 ⑤ 批量扩词
      status: m.status === 'deleted' ? 'deleted' : undefined, // F15-R3-D34-04（拍板 A）：旧墓碑一并搬，带软删标记
      reason: m.status === 'deleted' ? 'manual' : undefined, // 枚举归一（旧库人工删除）；F15-R4/N2
      deletedAt: m.status === 'deleted' ? (toIsoCompat(m.createdAt) ?? toIsoCompat(m.at)) : undefined,
      validFrom: toIsoCompat(m.at),
      recordedAt: toIsoCompat(m.createdAt) ?? toIsoCompat(m.at), // 衰减看它：透传旧值
    };
  }

  /** 全流程：探测 → 逐条导入 → 批量扩词 → 台账 → 报告 */
  async function importLegacy(dir, opts = {}) {
    const t0 = Date.now();
    const files = listLegacyFiles(dir).filter((x) => x.doc);
    if (files.length === 0) return { ok: false, reason: '未找到旧库文件（ws_*.json）——检查目录是否指对（F12 实现期定案：空目录=失败，设置页要给明确提示）' };
    let 新增 = 0, 吸收 = 0, 失败 = 0;
    const importedIds = [];

    // quota 快照：导入走 addMemory 同一门会逐条 +1 记账——迁移动作不污染日常配额，
    // 导完恢复原值，台账单记 import 一笔（实现期发现 2）
    const quotaSnapshot = readLedger().quota ?? null;

    for (const { file, doc } of files) {
      for (const m of doc.memories) {
        try {
          const r = await addMemory(mapEntry(m), { skipEnrich: true }); // 同一门+关逐条 enrich（批量一次，设计点 2）
          if (r?.ok) {
            if (r.kind === 'new') { 新增++; importedIds.push(r.id); }
            else 吸收++; // reinforced / superseded：同一门幂等吸收，重复导入安全
          }
        } catch {
          失败++; // 单条坏不中断（正文为空等 normalize 拒收的），报告里报数
        }
      }
    }

    // ⑤ 批量扩词一轮：对无 related 的导入条统一算一次（旧库 related 多为空；
    //   逐条调后台会节流很慢——设计点 2）。已有 related 的不覆盖。
    //   落库走 writeGuarded 同一门（格式归 toL1File，安全归 writeGuarded——分权铁律）。
    let 扩词 = 0;
    if (expanderBatch && 新增 > 0) {
      const targets = getMemories().filter((m) => importedIds.includes(m.id) && (!m.related || m.related.length === 0));
      if (targets.length > 0) {
        const map = await expanderBatch(targets);
        const updated = getMemories().map((m) => {
          const rel = map?.[m.id];
          return importedIds.includes(m.id) && Array.isArray(rel) && rel.length > 0 && (!m.related || m.related.length === 0)
            ? { ...m, related: rel }
            : m;
        });
        writeGuarded('l1', toL1File(updated));
        扩词 = targets.length;
      }
    }
    await flushEnrich?.();

    // ⑥ 台账记 import 一笔（键形态照 DEFAULT_LEDGER.import）+ quota 恢复
    const led = readLedger();
    saveLedger({
      ...led,
      quota: quotaSnapshot ?? led.quota,
      import: [...(led.import ?? []), { at: now(), source: dir, imported: 新增, skipped: 吸收 + 失败, kind: 'import' }],
    });

    return {
      ok: true,
      report: {
        条数: 新增 + 吸收,
        新增,
        吸收,
        失败,
        扩词,
        跳过: { traces: '旧检索日志留在原库，随时可翻', deleted: '旧删除名单带软删标记一并搬入（status=deleted、reason=legacy，F15-R3-D34-04）', policy: '旧 policy 不搬（新库配置独立）' },
        耗时ms: Date.now() - t0,
      },
    };
  }

  /** 测试/定制口：换扩词器重建（依赖不变式；io 一并透传——F10 收口后为必传依赖） */
  function rebuild(over = {}) {
    return createImportLegacy({ addMemory, getMemories, toL1File, writeGuarded, flushEnrich, expanderBatch, readLedger, saveLedger, now, io, ...over });
  }

  return { inspectLegacy, importLegacy, rebuild };
}
