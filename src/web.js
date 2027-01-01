// src/web.js —— F12 设置页后端：路由 `/xiaojing-mem/*` 的数据面
// 原则（docs/12 §4.1）：只做「读状态+转发动作」——写动作转手对应引擎，自己不碰文件。
import { join } from 'node:path';
import { WATERLINE_DEFAULT } from './store/store-config.js'; // 2026-12-30 配置瘦身：水位线代码内默认

export function createWeb(plugin, { now = plugin.nowClock ?? (() => new Date()) } = {}) { // F14-R2-D01：时钟与插件同源（真时钟缺省曾让 daysSinceLint 随跑动时刻漂移）
  const DAY = 86400000;

  function overview() {
    const wl = plugin.waterline ?? WATERLINE_DEFAULT; // 2026-12-30 配置瘦身：水位线收回代码内默认（plugin 透传），不再读 config.json
    const mems = plugin.getMemories() ?? [];
    const count = mems.length;
    const led = plugin.readLedger();
    const last = led?.lint?.lastRunAt;
    const dayStart = (t) => { const x = new Date(t); x.setHours(0, 0, 0, 0); return x.getTime(); }; // F15-U-W6②（2026-12-25 真机 bug1）：毫秒 ceil 曾把 47 分钟前的巡检也算成「1 天」——改按本地日历日差，同日=今天已巡检
    const days = last ? Math.max(0, Math.round((dayStart(now()) - dayStart(last)) / DAY)) : '从未巡检';
    // F15-U-D04（2026-12-25 小主定）：每次打开配置页重查一次指纹，刷新状态提示——
    // 冻结层若指纹已对上（含 sig 被手动删除的未锚定态=用户以删除指纹确认过内容），冻结判定已不成立，自动解除
    let bad = ['l0', 'l1', 'l2', 'l3'].map((l) => ({ l, s: plugin.sc.status(l) })).find((x) => x.s.mode !== 'normal');
    if (bad) {
      try {
        const chk = plugin.sc.checkIntegrity(bad.l);
        if (chk.ok) {
          plugin.sc.unfreeze(bad.l);
          bad = null; // 解除后重扫一遍（其余层可能也有异常态）
          bad = ['l0', 'l1', 'l2', 'l3'].map((l) => ({ l, s: plugin.sc.status(l) })).find((x) => x.s.mode !== 'normal') ?? null;
        }
      } catch { /* 重查失败按原状态展示 */ }
    }
    // CR P3-4：personaState 只调一次（各现读一次磁盘）
    const personaStateNow = typeof plugin.personaState === 'function' ? plugin.personaState() : 'ok';
    return {
      layers: {
        // CR P1-3：l0 计数按 personaState 派生——D12 翻转后 getPersonaCard 对未初始化库
        // 返回非空默认卡，旧算法会把「未初始化」报成 1（假信号）
        l0: (personaStateNow === 'ok') ? 1 : 0,
        l1: count,
        l2: (led?.diary ?? []).length,
        l3: plugin.l3Stats().total, // P3/L-01：旁听接线后展示真条数（当前+归档）
      },
      waterline: { count, level: count >= wl.hard ? 'hard' : count >= wl.soft1 ? 'soft' : 'ok' }, // F14-D-10：config 接线
      daysSinceLint: days,
      lastReport: led?.lint?.lastReport ?? null,
      lastReportAbs: led?.lint?.lastReport ? join(plugin.paths?.DATA_DIR ?? '', led.lint.lastReport) : undefined, // R11-15b：持久行显示绝对路径（小主改回保存状态）
      lastMetrics: led?.metrics?.lastReport ? { absPath: join(plugin.paths?.DATA_DIR ?? '', 'logs', led.metrics.lastReport), rounds: led.metrics.rounds } : undefined, // R11-15c：指标度量持久状态
      lastReportExists: led?.lint?.lastReport ? (plugin.host.readText(join(plugin.paths.DATA_DIR, 'reports', led.lint.lastReport.split(/[\\/]/).pop())) !== null) : false, // R9 禁用态依据
      freeze: bad ? { layer: bad.l, reason: bad.s.freezeReason ?? '', armed: bad.s.armed ?? false } : null,
      // 2026-12-30 真机事故（config 手编尾逗号锁死全插件）：装配期坏配置回默认后在此显式上报，前端黄条人话警告
      configBootError: plugin.configBootError ?? '',
      configPath: plugin.configPath ?? '',
      // §4.5 UI 批（2026-12-27 小主三口径）：一键生成区块数据面——状态+源文件路径
      persona: {
        state: personaStateNow,
        srcPath: plugin.paths?.personaSource ?? '', // host.paths 总管键（persona.source.md 源文件，非产物 l0.md）
        oversize: typeof plugin.personaOversize === 'function' ? plugin.personaOversize() : null, // CR-P2-02（W6B8）：单区超限预警
      },
      // R11-14（2027-01-01 小主）：日记查看入口——用户自行到资源管理器打开
      diaryDir: join(plugin.paths?.DATA_DIR ?? '', 'l2_diary', 'diary'), // R11-15：日记正本在 l2_diary/diary/ 子目录（index.js:69 DIARY_DIR 同源）
    };
  }

  // 架-4 准入检查（PF14 处置表 #3）：设置页只许本机访问——DSH 本机直调 Origin/Referer 缺省；浏览器来源必须 localhost/127.0.0.1
  function admit(headers = {}) {
    const hits = [headers.origin, headers.referer].filter(Boolean);
    if (hits.length === 0) return true; // 壳层直调（无浏览器头）放行
    return hits.every((h) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(h));
  }

  return {
    prefix: '/xiaojing-mem',
    handle(method, path, body = {}, headers = {}) {
      try {
        return this._route(method, path, body, headers);
      } catch (e) {
        if (e?.routeMiss) throw e; // 程序性路由错误继续抛
        // F15-U-D08（2026-12-25 小主上机实证）：路由异常必须转成用户可见消息，
        // 不许静默（此前非法导出路径 mkdirSync 抛错被吞，前端无任何反馈）
        return { status: 500, ok: false, error: String(e?.message ?? e) };
      }
    },

    _route(method, path, body = {}, headers = {}) {
      if (!admit(headers)) return { status: 403, error: '非本机来源，已拒绝（设置页仅限本机访问）' };
      if (method === 'GET' && path === '/archive') {
        // P4/L-02：隔离区页签数据面——只列关键面（原文全文给 text 供预览）
        return {
          items: (plugin.archiveList() ?? []).map((r) => ({
            id: r.id, deletedAt: r.deletedAt, reason: r.reason, // F15-D32 扁平化
            text: r.text ?? '', tag: r.tag ?? null,
          })),
        };
      }
      if (method === 'POST' && path === '/archive/restore') return plugin.restore(body?.id);
      if (method === 'POST' && path === '/archive/purge') {
        const r = plugin.archivePurge(body ?? {});
        if (!r.ok) return { status: 400, ok: false, error: r.reason }; // 二次确认门；F15-D28（复审⑥终修）：带 ok:false——前端按体展示失败而非误报成功
        return r;
      }
      if (method === 'GET' && path === '/state') return plugin.sessionState();
      if (method === 'GET' && path === '/diary-dir') return { ok: true, dir: join(plugin.paths?.DATA_DIR ?? '', 'l2_diary', 'diary') }; // R11-15：查看日记兜底路由（正本子目录 diary/）
      if (method === 'GET' && path === '/overview') return overview();
      if (method === 'POST' && path === '/lint') {
        const r = plugin.runLint({ trigger: 'manual' });
        // R11-15（2027-01-01 小主）：报告路径给绝对值（前端不再从 /overview 持久取——只显示本次新生成的）
        return r.ok ? { ...r, absPath: join(plugin.paths?.DATA_DIR ?? '', r.report ?? '') } : r;
      }
      if (method === 'GET' && path.startsWith('/reports/')) {
        const name = path.slice('/reports/'.length).replace(/[\\/]/g, ''); // 只取文件名，防目录穿越
        return { content: plugin.host.readText(join(plugin.paths.DATA_DIR, 'reports', name)) ?? '' };
      }
      if (method === 'POST' && path === '/backup/export') return plugin.exporter.exportZip(body.outDir, body.layers); // F15-D30（P-10）：按层导出
      if (method === 'POST' && path === '/backup/import') return plugin.exporter.importZip(body.dir, { layers: body.layers, mode: body.mode ?? 'replace' });
      if (method === 'POST' && path === '/legacy/inspect') { // F14-R1-D15：迁移预检（零写入，先看清单再确认）
        const r = plugin.importer.inspectLegacy(body.dir);
        return { ok: true, ...r };
      }
      if (method === 'POST' && path === '/backup/rollback') { // F14-R1-D14：回滚到最近完好备份（恢复链）
        const r = plugin.sc.restore(body.layer);
        // F15-D35（黑盒 4②）：成功消息带实际恢复的主文件路径——排查「提示成功但看的文件没变」（看错文件/路径不一致）
        return r.ok ? { ok: true, layer: body.layer, restoredPath: plugin.sc.realMainPath(body.layer) } : { status: 400, error: '无可用完好备份' }; // F2（R10）：删死防御三目——降级方向恰是错路径
      }
      if (method === 'POST' && path === '/legacy/import') return plugin.importer.importLegacy(body.dir, body.opts ?? {});
      if (method === 'POST' && path === '/freeze/arm') { plugin.sc.arm(body.layer); return { ok: true }; } // F15-U-D04：武装待解冻——下一次写入自动恢复（unfreeze 直解路由废止）
      // F15-D08：对话删除之外的第二入口——设置页「检索→展示→确认删除」三步
  // R11-8-D12：旧 /memory/search 已无调用者（§六 客户端迁 /memory/list），删除死路由（routes 26→25）
  if (method === 'POST' && path === '/memory/delete') {
    const r = plugin.deleteMemory(String(body?.id ?? ''), String(body?.reason ?? 'manual'));
    return { ...r, softDeleted: true };
  }
  // §六 记忆编辑增强（2027-01-01 小主批复）：三维检索列表 + 单条修改
  if (method === 'POST' && path === '/memory/list') {
    const q = String(body?.q ?? '').trim().toLowerCase();
    const tag = String(body?.tag ?? '').trim();
    // R11-8-D03：type=date 给本地日历日，纯日期形式 Date.parse 按 UTC 0 点=东八区平移 8h（边界日漏+重）——
    // 补 'T00:00:00' 走本地零点解析，to 含尾日即本地当日 24 点前
    const localMs = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(s + 'T00:00:00') : Date.parse(s));
    const from = localMs(String(body?.from ?? ''));
    const to = localMs(String(body?.to ?? ''));
    const mems = plugin.getMemories() ?? [];
    const nowTs = now().getTime();
    const LIMIT = 500; // 防卡上限（§六-2）
    const hitWord = (m) => !q || String(m.text ?? '').toLowerCase().includes(q) || (m.related ?? []).some((w) => String(w ?? '').toLowerCase().includes(q));
    const hitTag = (m) => !tag || m.tag === tag;
    const hitTime = (m) => {
      const t = Date.parse(m.recordedAt ?? '');
      if (Number.isNaN(t)) return !Number.isNaN(from) || !Number.isNaN(to) ? false : true; // 无时间条目：显式时间条件外可见
      if (!Number.isNaN(from) && t < from) return false;
      if (!Number.isNaN(to) && t >= to + DAY) return false; // to=含当日（本地零点起算 24h）
      return true;
    };
    const pass = (m) => hitWord(m) && hitTag(m) && hitTime(m);
    const allHits = mems.filter(pass); // R11-8-D07：filter 一遍，total 复用不再重算
    const hits = allHits
      .sort((a, b) => ((a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1)) || String(b.recordedAt ?? '').localeCompare(String(a.recordedAt ?? '')))
      .slice(0, LIMIT)
      .map((m) => {
        let fresh = null;
        try {
          const c = plugin.decayCurrent ? plugin.decayCurrent(m, nowTs) : null; // 与召回同一函数（§六-2 双口径禁令）
          fresh = c && Number.isFinite(c.A) ? c.A : null; // R11-8-D08：坏 recordedAt 的 NaN 不透传（JSON 会夹 null 但进程内消费者会看到 NaN）
        } catch { /* 计算失败显示 — */ }
        return { id: m.id, text: String(m.text ?? ''), importance: m.importance, recordedAt: m.recordedAt ?? null, tag: m.tag ?? null, related: m.related ?? [], status: m.status ?? 'active', fresh };
      });
    return { ok: true, total: allHits.length, shown: hits.length, limit: LIMIT, hits, tags: [...new Set(mems.map((m) => m.tag).filter(Boolean))].sort() };
  }
  if (method === 'POST' && path === '/memory/update') {
    const r = plugin.updateMemory(String(body?.id ?? ''), {
      text: body?.text,
      importance: body?.importance,
      related: body?.related,
    });
    // R11-8-D04：不返 status:400——真 400 会被客户端 post() 先抛不读 body，人话 reason 到不了界面（对齐 /memory/delete，HTTP 200 + ok:false）
    return r.ok ? r : { ok: false, reason: r.reason };
  }
  // §2a 一键生成（2026-12-27 cc 审查定案）：D06 服务端守卫已初始化拒覆盖，D16 预览口
  if (method === 'POST' && path === '/persona/generate') {
    const r = plugin.personaGenerate();
    return r.ok ? r : { status: 400, ok: false, ...r };
  }
  if (method === 'GET' && path === '/persona/default') {
    // CR P2-7：连 source 一起回——D15 预览「将写入盘上的全文」用
    return { ok: true, version: plugin.personaDefaultVersion, card: plugin.personaDefaultCard, source: plugin.personaDefaultSource };
  }
  // 记录11 §4.4 强语义人格页（2026-12-28 定稿）：GET 零副作用读半区 / POST 半区保存 / POST 半区恢复默认
  if (method === 'GET' && path === '/persona/source') return plugin.personaGetSource();
  if (method === 'POST' && path === '/persona/save') {
    const r = plugin.personaSave(body ?? {});
    return r.ok ? r : { status: 400, ok: false, ...r };
  }
  if (method === 'POST' && path === '/persona/reset') {
    const r = plugin.personaResetSource(body ?? {});
    return r.ok ? r : { status: 400, ok: false, ...r };
  }
      // §2.2 维测批（2026-12-27 小主定稿）：维测页签数据面——召回观测开关 + 在线指标度量
      if (method === 'GET' && path === '/debug/recall') {
        return { ok: true, enabled: plugin.recallDebug === true, files: plugin.recallLogFiles?.() ?? [], logsDir: join(plugin.paths?.DATA_DIR ?? '', 'logs') }; // R11-15：logsDir 绝对路径（观测期文件提示用）
      }
      if (method === 'POST' && path === '/debug/recall') {
        const r = plugin.setRecallDebug(body?.enabled);
        // W6B4b 诊断回显：真宿主对 POST body 的投影形状本机无法验证——enabled 丢失/变形时
        // Boolean(undefined)=false 会静默「成功」。回显收到的 body 形状，一次定位根因。
        const received = { hasEnabled: body != null && 'enabled' in body, type: typeof body?.enabled, value: body?.enabled ?? null };
        return r.ok ? { ok: true, enabled: r.recallDebug, received } : { status: 500, ok: false, error: r.reason, received };
      }
      if (method === 'POST' && path === '/debug/metrics') {
        const r = plugin.debugMetrics();
        return r.ok ? r : { status: 500, ok: false, error: r.reason ?? '指标计算失败' };
      }
      if (method === 'GET' && path === '/plugin-info') return plugin.pluginInfo(); // 常规页说明卡：{ok, version}
      // 记录11 §5.3 会话管理矩阵（2026-12-29）：GET 读矩阵 / POST 全量保存（归一校验在 sessionCapsSave）
      if (method === 'GET' && path === '/session-caps') return plugin.sessionCapsGet(); // async 方法（live 实况清单走异步服务）——返回 Promise，handle/宿主两侧 await 兜住
      if (method === 'POST' && path === '/session-caps') {
        const r = plugin.sessionCapsSave(body?.sessionCaps);
        return r.ok ? r : { status: 400, ok: false, ...r };
      }
      const miss = new Error(`未知道路由：${method} ${path}`);
      miss.routeMiss = true; // 程序性错误走 throw（外层 catch 不吞），不转用户消息
      throw miss;
    },
  };
}
