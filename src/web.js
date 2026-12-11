// src/web.js —— F12 设置页后端：路由 `/xiaojing-mem/*` 的数据面
// 原则（docs/12 §4.1）：只做「读状态+转发动作」——写动作转手对应引擎，自己不碰文件。
import { join } from 'node:path';

export function createWeb(plugin, { now = () => new Date() } = {}) {
  const DAY = 86400000;

  function overview() {
    const mems = plugin.getMemories() ?? [];
    const count = mems.length;
    const led = plugin.readLedger();
    const last = led?.lint?.lastRunAt;
    const days = last ? Math.max(0, Math.ceil((now().getTime() - new Date(last).getTime()) / DAY)) : '从未巡检'; // 同刻/未来时刻 → 0（还没满一天）
    const bad = ['l0', 'l1', 'l2', 'l3'].map((l) => ({ l, s: plugin.sc.status(l) })).find((x) => x.s.mode !== 'normal');
    return {
      layers: {
        l0: led?.persona?.generatedAt ? 1 : 0,
        l1: count,
        l2: (led?.diary ?? []).length,
        l3: 0, // 旁听落盘壳未接（V1 围栏：l3 引擎在，壳侧 F12 不展示条数）
      },
      waterline: { count, level: count >= 500 ? 'hard' : count >= 200 ? 'soft' : 'ok' },
      daysSinceLint: days,
      lastReport: led?.lint?.lastReport ?? null,
      freeze: bad ? { layer: bad.l, reason: bad.s.freezeReason ?? '' } : null,
    };
  }

  return {
    prefix: '/xiaojing-mem',
    handle(method, path, body = {}) {
      if (method === 'GET' && path === '/state') return plugin.sessionState();
      if (method === 'GET' && path === '/overview') return overview();
      if (method === 'POST' && path === '/lint') return plugin.runLint({ trigger: 'manual' });
      if (method === 'GET' && path.startsWith('/reports/')) {
        const name = path.slice('/reports/'.length).replace(/[\\/]/g, ''); // 只取文件名，防目录穿越
        return { content: plugin.host.readText(join(plugin.paths.DATA_DIR, 'reports', name)) ?? '' };
      }
      if (method === 'POST' && path === '/backup/export') return plugin.exporter.exportZip(body.outDir);
      if (method === 'POST' && path === '/backup/import') return plugin.exporter.importZip(body.dir, { layers: body.layers, mode: body.mode ?? 'replace' });
      if (method === 'POST' && path === '/legacy/import') return plugin.importer.importLegacy(body.dir, body.opts ?? {});
      if (method === 'POST' && path === '/freeze/unfreeze') { plugin.sc.unfreeze(body.layer); return { ok: true }; }
      if (method === 'POST' && path === '/persona/generate') return { ok: true, message: '人设生成：V1.5 上线' };
      throw new Error(`未知道路由：${method} ${path}`);
    },
  };
}
