// src/store/archive.js —— P4/L-02：墓碑冷宫（PF14.5d 批复定案）
// 定位：deleted 原文的按月隔离区 `archive/<yyyy-mm>.jsonl`（行式 JSON，一行={deletedAt, reason, original}）。
// 保险等级（批复②）：**不进五保险**——它是冷副本仓不是层；原子写直落（writeTextAtomic 自含 tmp+rename）；
//   风险敞口=「已删除未恢复」条目的原文，Lint 顺带报体量可见；彻底清除必须二次确认（web 层把门）。
// 恢复语义（批复③）：原 id 回库+墓碑移除；冷宫行**留底**（只增不减——恢复过的行只是冗余冷副本，丢了不伤）。
export function createArchive({ root, io }) {
  const dir = () => `${root}/archive`;
  const FILE = /^\d{4}-\d{2}\.jsonl$/;
  const monthFile = (iso) => `${dir()}/${String(iso).slice(0, 7)}.jsonl`;

  /** 追加一行（同月续写；跨月自动落新文件） */
  function append(rec) {
    io.mkdirp(dir());
    const f = monthFile(rec.deletedAt);
    const cur = io.readText(f);
    const line = JSON.stringify({ deletedAt: rec.deletedAt, reason: rec.reason, original: rec.original });
    io.writeTextAtomic(f, cur ? `${cur.replace(/\s+$/, '')}\n${line}\n` : `${line}\n`);
    return f;
  }

  /** 全量读回（按月序）；坏行丢弃不株连（lint 同款口径） */
  function listAll() {
    if (!io.exists(dir())) return [];
    return io.readdir(dir()).filter((f) => FILE.test(f)).sort()
      .flatMap((f) => (io.readText(`${dir()}/${f}`) ?? '')
        .split('\n').filter((l) => l.trim())
        .map((l) => { try { return JSON.parse(l); } catch { return null; } })
        .filter(Boolean));
  }

  const findById = (id) => listAll().find((r) => r.original?.id === id) ?? null;

  /** 体量统计（lint 报告用） */
  const stats = () => {
    const all = listAll();
    return { count: all.length, files: io.exists(dir()) ? io.readdir(dir()).filter((f) => FILE.test(f)).length : 0 };
  };

  /** 彻底清除：移除全部月文件（目录留空壳；web 层负责二次确认） */
  function purge() {
    if (!io.exists(dir())) return { ok: true, removed: 0 };
    const files = io.readdir(dir()).filter((f) => FILE.test(f));
    for (const f of files) io.remove(`${dir()}/${f}`);
    return { ok: true, removed: files.length };
  }

  return { append, listAll, findById, stats, purge };
}
