// src/store/archive.js —— P4/L-02：墓碑冷宫（PF14.5d 批复定案）
// 定位：deleted 原文的按月隔离区 `archive/<yyyy-mm>.jsonl`（行式 JSON，一行={deletedAt, reason, original}）。
// 保险等级（批复②）：**不进五保险**——它是冷副本仓不是层；原子写直落（writeTextAtomic 自含 tmp+rename）；
//   风险敞口=「已删除未恢复」条目的原文，Lint 顺带报体量可见；彻底清除必须二次确认（web 层把门）。
// 恢复语义（批复③）：原 id 回库+墓碑移除；冷宫行**留底**（只增不减——恢复过的行只是冗余冷副本，丢了不伤）。
export function createArchive({ root, io, now } = {}) {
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

  /**
   * 彻底清除：移除全部月文件（目录留空壳；web 层负责二次点击确认）。
   * F15-D23（2026-12-21 备份机制简化）：清除前自动快照到根级 `snapshot/<毫秒戳>-archive-purge/`
   *   （滚动留 20 份）——purge「彻底清除」=界面语义，机器侧永远留最后底片（fish-memory 9-23 事故教训）。
   * 返回 extra.snapshotDir 供完成文案告知底片位置（知情不设恢复按钮，恢复方式见灰度手册运维章）。
   */
  function purge() {
    if (!io.exists(dir())) return { ok: true, removed: 0 };
    const files = io.readdir(dir()).filter((f) => FILE.test(f));
    const stamp = (now ? now() : new Date()).toISOString().replace(/[:.]/g, '-').slice(0, 23);
    const snapDir = `${root}/snapshot/${stamp}-archive-purge`;
    let snapshotDir = null;
    if (files.length > 0) {
      // F15-D26（BK-D02）：底片失败=中止销毁——「机器侧永远留最后底片」的承诺不允许静默例外，
      // 半截底片也不行（写一半失败=底片不完整）。隔离区原样保留，用户修复环境后重试零损失。
      try {
        io.mkdirp(snapDir);
        for (const f of files) io.writeTextAtomic(`${snapDir}/${f}`, io.readText(`${dir()}/${f}`) ?? '');
        snapshotDir = `snapshot/${stamp}-archive-purge`;
      } catch (e) {
        return { ok: false, removed: 0, reason: `销毁留底写入失败，已中止清除（隔离区原样保留）：${e?.message ?? e}` };
      }
      // F15-D28（复审④）：修剪独立 try——修剪失败不冒充「留底写入失败」；此刻底片已落盘，失败返回也要带位置
      try { pruneSnapshots(); } catch { /* 池修剪失败不影响本次销毁与底片 */ }
    }
    // F15-D26（BK-D09）：删除循环兜底——Windows 文件占用等权限类失败不应炸穿 web 路由（前端悬挂）
    let removed = 0;
    try {
      for (const f of files) { io.remove(`${dir()}/${f}`); removed += 1; }
    } catch (e) {
      return { ok: false, removed, reason: `部分删除失败（已删 ${removed}/${files.length}，底片仍在 ${snapshotDir}）：${e?.message ?? e}` };
    }
    return { ok: true, removed, snapshotDir };
  }

  /** snapshot/ 滚动留 20 份（超出删最旧目录） */
  function pruneSnapshots() {
    const base = `${root}/snapshot`;
    if (!io.exists(base)) return;
    const dirs = io.readdir(base).filter((d) => /^\d{4}-\d{2}-\d{2}T/.test(d)).sort();
    for (const d of dirs.slice(0, Math.max(0, dirs.length - 20))) {
      for (const f of io.readdir(`${base}/${d}`)) io.remove(`${base}/${d}/${f}`);
      io.remove(`${base}/${d}`);
    }
  }

  return { append, listAll, findById, stats, purge, pruneSnapshots }; // F15-D25（BK-D03）：修剪工具暴露给 replace 留底路径共用
}
