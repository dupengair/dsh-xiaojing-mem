// src/client.js —— F12 设置页前端（G3 装机形态：window.__ModuleLoader__.load 懒注册，照 fish-memory/官方模板；分区 docs/12 §4.2）
// 死规矩：无记忆列表展示页（V1 砍掉的三条之一）；导入界面带模式说明（覆盖恢复/融合=仅 L1，2026-12-27 三章起默认覆盖）。
window.__ModuleLoader__.load({
  id: 'dsh-xiaojing-mem',
  factory(require) {
    const React = require('react');
    const BASE = '/xiaojing-mem';
    // W6B4a（新机实证）：请求层异常（403 准入/404/非 JSON 响应）会让 r.json() 抛错——
    // 旧版无 catch，异常静默飞掉，UI「点了没反应」连失败原因都不显示。统一在此兜成
    // {ok:false,error}，所有调用方的 r.ok 分支自然接住并显示原因。
    const get = (p) => fetch(BASE + p, { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}（${r.status === 404 ? '插件接口未注册——插件可能加载失败，查 diag.log' : r.statusText}）`); return r.json(); }).catch((e) => ({ ok: false, error: `请求失败：${e?.message ?? e}` }));
    const post = (p, body = {}) => fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}（${r.status === 404 ? '插件接口未注册——插件可能加载失败，查 diag.log' : r.statusText}）`); return r.json(); }).catch((e) => ({ ok: false, error: `请求失败：${e?.message ?? e}` }));

    function mount(el) {
  el.innerHTML = `
  <style>
  /* 上机微调（2026-12-27 小主拍板）：按钮改 fish-memory 同款绿框绿字透明底 */
  .xj-settings button { background:transparent; border:1px solid rgba(143,208,160,.5); color:#8fd0a0; border-radius:6px; padding:3px 10px; cursor:pointer; }
  .xj-settings button:hover { background:rgba(143,208,160,.12); }
  /* F15-U-D01：页签配色不再依赖白底（深色主题下白底白字隐形）——选中=半透明灰底+加粗，未选中=透明底+继承前景色 */
  .xj-settings .xj-tabs { display:flex; gap:2px; flex-wrap:wrap; border-bottom:1px solid rgba(127,127,127,.4); margin-bottom:8px; }
  .xj-settings .xj-tabs button { border:none; border-bottom:2px solid transparent; border-radius:4px 4px 0 0; background:transparent; color:inherit; padding:4px 12px; cursor:pointer; }
  .xj-settings .xj-tabs button.xj-tab-on { background:rgba(127,127,127,.18); color:inherit; font-weight:600; border-bottom:2px solid currentColor; }
  .xj-settings .xj-copy { font-size:12px; padding:1px 6px; }
  .xj-settings h5 { margin:10px 0 4px; }
  .xj-settings .xj-scroll { max-height:90px; overflow-y:auto; white-space:pre-wrap; margin:4px 0; }
  /* F15-U1（2026-12-27 三章小主定稿）：标题统一大小加粗、内容统一大小；标题与内容间距小于一行 */
  .xj-settings h4 { font-size:1em; font-weight:700; margin:0 0 8px; }
  .xj-settings h5 { font-size:1em; font-weight:700; margin:0 0 6px; }
  /* 区与区之间间隔完整一行；区内不留整行空隙 */
  .xj-settings section { margin:0 0 22px; }
  .xj-settings section:last-child { margin-bottom:0; }
  /* T2 三档语义色（小主批复+2026-12-27 上机微调）：状态/注意=正常字号，说明=略小一号；
     font-size:1em 显式钉死——微调④：pre 消息区（旧库迁入）会被宿主全局 pre 样式改小字号 */
  .xj-settings .xj-note { color:#7fb3d5; font-size:0.9em; margin:4px 0; }
  .xj-settings .xj-status { color:#e6c86e; font-size:1em; margin:4px 0; }
  /* cc-P3-1：新增的 .xj-warn 规则已删——与下方既有 .xj-warn 重复且同特异性会被后者压掉 */
  /* 滑动开关（真机反馈 2026-12-30：总闸与矩阵格子改滑动样式） */
  .xj-settings .xj-switch { position:relative; display:inline-block; width:34px; height:18px; vertical-align:middle; }
  .xj-settings .xj-switch input { opacity:0; width:0; height:0; position:absolute; }
  .xj-settings .xj-switch input:focus-visible + .xj-switch-track { outline:2px solid #4a9edb; } /* cc-P3-7：键盘焦点环 */
  .xj-settings .xj-switch-track { position:absolute; inset:0; border-radius:9px; background:rgba(127,127,127,.35); transition:background .15s; }
  .xj-settings .xj-switch-track::after { content:''; position:absolute; top:2px; left:2px; width:14px; height:14px; border-radius:50%; background:#cfd8dc; transition:transform .15s; }
  .xj-settings .xj-switch input:checked + .xj-switch-track { background:#4a9edb; }
  .xj-settings .xj-switch input:checked + .xj-switch-track::after { transform:translateX(16px); }
  .xj-settings .xj-caps-cell { width:52px; display:flex; justify-content:center; } /* cc-P3-2：与表头列宽对齐（C3-17：残断选择器已清） */
  .xj-settings .xj-warn { color:#e57373; font-size:1em; margin:4px 0; }
  /* 上机微调：区与区之间浅灰横线（编辑/维测/迁移/指引各区隔） */
  .xj-settings hr { border:none; border-top:1px solid rgba(127,127,127,.3); margin:14px 0; }
  /* T3：文本框内占位提示=灰色斜体 */
  .xj-settings .xj-placeholder { color:rgba(127,127,127,.75); font-style:italic; }
  /* 常规页插件说明卡（2026-12-31 小主跨年夜需求①；同日上机微调：背景透明、标题+字符画整体进 ASCII 框）：
     标题行=黄色（span 内联在 pre 里），介绍=蓝色说明字；pre 与说明文字零间距 */
  .xj-settings .xj-plugin-card { border:1px solid rgba(127,127,127,.4); border-radius:6px; padding:10px 12px; margin:0 0 22px;} /* 12-31 上机微调②：卡宽收到 2/3（小主：太宽） */
  .xj-settings .xj-plugin-card pre { margin:0 0 0; line-height:1.25; font-size:0.85em; }
  .xj-settings .xj-plugin-card .xj-plugin-title-inline { font-weight:700; font-size:1.35em; } /* 12-31 上机微调③：标题行加大（小主反馈字号小） */
  .xj-settings .xj-plugin-card .xj-plugin-desc { color:#7fb3d5; font-size:0.9em; line-height:1.6; margin:4px 0 0; }
  /* 2027-01-01 需求①（小主）：字符画右侧四层记忆示意——圆角框、灰框线、白字，从下到上 L0→L3；
     01-01 微调②：框高/字压小（0.78em、紧凑 padding）、四框均匀铺满与字符画等高 */
  .xj-settings .xj-layer-box { border:1px solid rgba(160,160,160,.55); border-radius:7px; padding:2px 10px; color:#fff; font-size:0.78em; white-space:nowrap; text-align:center; }
  </style>
  <div class="xj-settings">
    <h3>小鯨记忆</h3>
    <nav class="xj-tabs" id="xj-tabs"></nav>

    <!-- 常规页插件说明卡（2026-12-31 小主跨年夜需求①+同日上机四条微调）：
         标题+字符画整体进 ASCII 字符框（小主给版式）；框内中文按 2 列宽排右侧边线——
         ⚠ 未来改版本号时同步调整标题行右侧空格数（版本写死 v0.11.04=灰度第一版，接口只做同值回填）；
         字符画对齐为小主 12-31 手改版（勿动）；说明文字紧贴框下不留空行 -->
    <section id="xj-plugin-info" class="xj-plugin-card">
      <div style="display:flex;gap:16px;align-items:stretch">
      <pre style="margin:0">
 <span class="xj-plugin-title-inline">小鯨记忆     <span id="xj-plugin-ver">v0.11.04</span></span>
                                 
          ":"                    
        ___:____      |"\\/"|           
       ,'        \`.    \\  /           
       | ~  ~     |    |\\/|            
       |  O        \\___/  |            
 ~^~^~^~^~^~^~^~^~^~^~^~^~^~^~^~^~
</pre>
        <div style="display:flex;flex-direction:column;gap:3px;justify-content:flex-end;margin-left:60px;min-width:140px">
          <div class="xj-layer-box">L3 旁听 · 会话切片</div>
          <div class="xj-layer-box">L2 日记 · 每日沉淀</div>
          <div class="xj-layer-box">L1 记忆 · 长期事实</div>
          <div class="xj-layer-box">L0 人设 · 人格身份</div>
        </div>
      </div>
      <p class="xj-plugin-desc">给小鯨（DSH 里的伙伴人格）做一套长期记忆系统。核心不是「记得多」，是记得对——每条记忆都带来源和把握，会随时间降温而不是被抹掉，而且能看见。</p>
    </section>

    <!-- F15-U 三章改版（2026-12-27 小主批复 T1）：五页签 2 字——常规（总览/巡检）、编辑（检索/隔离区）、维测、迁移、指引 -->

    <section id="xj-overview" style="margin-bottom:10px"><h4>总览</h4><div id="xj-overview-body">加载中…</div><div id="xj-lint-status"></div>
      <!-- R11-14（2027-01-01 小主）：日记查看入口——点击显示日记文件夹路径，用户自行到资源管理器打开 -->
      <div style="margin:4px 0">
        <button id="xj-diary-view">查看日记</button>
        <span id="xj-diary-path" class="xj-placeholder"></span>
      </div>
      <div class="xj-note" style="margin:4px 0 0">晚上说晚安触发写日记动作，每天第一次聊天时补记昨天日记</div>
    </section>

    <!-- §4.5 一键生成（2026-12-27 小主三口径）：仅原始人格文件缺失时显示，平时整块隐藏 -->
    <section id="xj-persona-gen" style="display:none">
      <h4>生成人格</h4>
      <div id="xj-persona-warn" class="xj-warn"></div>
      <div id="xj-persona-actions" style="margin:6px 0"></div>
      <div id="xj-persona-msg" class="xj-status"></div>
    </section>

    <section id="xj-lint">
      <button id="xj-lint-run">立即巡检</button>
      <div id="xj-lint-result"></div>
      <div id="xj-lint-last" class="xj-placeholder">最近报告：（未加载）</div>
    </section>

    <!-- §4.5：一键生成区块在上方（xj-persona-gen）——仅原始人格文件缺失时显示；源文件手动编辑 -->

    <!-- 记录11 §4.4 强语义人格页（2026-12-28 双签定稿）：两半区统一锁定/编辑状态机+独立保存 -->
    <section id="xj-persona-page"><h4>人格</h4>
      <div id="xj-persona-page-status"></div>
      <div id="xj-persona-page-frozen"></div>
      <div id="xj-persona-half-top"></div>
      <div id="xj-persona-half-bottom"></div>
      <div id="xj-persona-page-msg" class="xj-status"></div>
    </section>

    <section id="xj-mem-del"><h4>检索区</h4>
<div class="xj-note">三个条件可单独或组合使用（全空=列出全部记忆）。条目可修改（文本/重要性/检索词）或删除（软删保留，下方隔离区可恢复）。</div>
<div style="display:flex;gap:6px;align-items:center;white-space:nowrap">
  <input id="xj-del-from" type="date" min="2000-01-01" max="2099-12-31" title="起始日期（用日历选择）" style="width:112px">
  <span>～</span>
  <input id="xj-del-to" type="date" min="2000-01-01" max="2099-12-31" title="结束日期（用日历选择）" style="width:112px">
  <select id="xj-del-tag" style="width:30%;min-width:90px;padding:1px 1px"><option value="">全部会话</option></select>
  <input id="xj-del-q" placeholder="关键词" style="width:30%;min-width:90px">
</div>
<div id="xj-del-list" class="xj-placeholder" style="max-height:320px;overflow-y:auto;border:1px solid rgba(127,127,127,.4);border-radius:6px;padding:6px;margin-top:6px">（未检索）</div>
<div style="display:flex;gap:6px;margin-top:6px">
  <button id="xj-del-search">发起检索</button>
  <button id="xj-del-clear">清除显示</button>
</div>
<pre id="xj-del-msg" class="xj-scroll xj-status" style="display:none"></pre>
<hr />
<h4>隔离区</h4>
      <div class="xj-note">已删除的记忆原地保留在主库（status='deleted'），此处只是它们的过滤视图；可恢复回主库，也可彻底清除（<b>不可逆</b>，清除前自动 snapshot 留底）。</div>
      <div id="xj-archive-list" class="xj-placeholder" style="max-height:260px;overflow-y:auto;border:1px solid rgba(127,127,127,.4);border-radius:6px;padding:6px">（未加载）</div>
      <button id="xj-archive-refresh">刷新列表</button>
      <button id="xj-archive-purge">彻底清除</button>
      <div id="xj-archive-msg" class="xj-status"></div>
    </section>

    <section id="xj-backup">
      <h5>导出</h5>
      <div class="xj-note">导出说明：勾选要导出的层打包到导出目录（不勾=导出全部；台账与人设产物不进包——可重建缓存，导入/装配后自动重建，包内只带原始人格 persona.source.md）。</div>
      <div>勾选要导出的层：<label><input type="checkbox" class="xj-export-layer" value="l0" checked />L0 人设</label><label><input type="checkbox" class="xj-export-layer" value="l1" checked />L1 记忆</label><label><input type="checkbox" class="xj-export-layer" value="l2" />L2 日记</label><label><input type="checkbox" class="xj-export-layer" value="l3" />L3 旁听</label></div>
      <div>导出目录：<input id="xj-export-dir" placeholder="留空 = 记忆库目录下 export/" style="width:55%" /><button id="xj-backup-export">导出</button></div>
      <div id="xj-export-msg" class="xj-status"></div>
      <hr />
      <h5>导入</h5>
      <div class="xj-note">导入说明：检测到合法备份后按层勾选恢复。覆盖恢复=整层还原（旧内容留底可回滚）；融合=仅 L1 只增不删。导入出错可用「回滚」退回最近完好备份。</div>
      <div>备份包所在目录：<input id="xj-import-dir" placeholder="备份包所在目录" style="width:55%" /></div>
      <div>勾选要导入的层：
        <label><input type="checkbox" class="xj-layer" value="l0" checked />L0 人设</label>
        <label><input type="checkbox" class="xj-layer" value="l1" checked />L1 记忆</label>
        <label><input type="checkbox" class="xj-layer" value="l2" />L2 日记</label>
        <label><input type="checkbox" class="xj-layer" value="l3" />L3 旁听</label>
      </div>
      <div><select id="xj-import-mode"><option value="replace" selected>覆盖恢复（整层还原，旧内容留底）</option><option value="merge">融合（仅 L1，只增不删）</option></select>
      <button id="xj-backup-import">导入</button>
      <button id="xj-backup-rollback" title="所选层损坏时，回滚到最近一次完好备份">回滚</button></div>
      <div id="xj-import-msg" class="xj-status"></div>
      <hr />
      <h5>旧库迁入</h5>
      <div class="xj-note">迁入说明：把开源插件 fish-memory 旧库的记忆文件并入本插件（只增不删）；先预检看清清单，再确认导入。</div>
      <div>旧库目录：<input id="xj-legacy-dir" placeholder="旧库 ws_*.json 所在目录" style="width:55%" /></div>
      <div><button id="xj-legacy-inspect">内容预检</button><button id="xj-legacy-run">确认导入</button></div>
      <pre id="xj-legacy-msg" class="xj-status" style="white-space:pre-wrap"></pre>
    </section>

    <section id="xj-debug">
      <h4>召回记录</h4>
      <div class="xj-note">「启用记录」开关打开后，每轮把 <b>query 原文 / 注入全文 / 命中条库内原文 / 回复正文</b> 聚合成轮块，写入记忆库 <code>logs/召回记录-&lt;日期&gt;.log</code>（按天分文件，同一天内开关切换追加进同一文件；日期为本地时区），并生成 config.json 的 <code>recallDebug</code> 字段持久化。轮块是语义抽检（人工对/错标注）的评判材料。</div>
      <div style="margin:6px 0"><label class="xj-switch"><input type="checkbox" id="xj-debug-toggle" /><span class="xj-switch-track"></span></label> <label for="xj-debug-toggle"><b>启用记录</b></label><span id="xj-debug-state" class="xj-status"></span></div>
      <div id="xj-debug-files" class="xj-status" style="white-space:pre-wrap"></div>
      <hr />
      <h4>指标度量</h4>
      <div class="xj-note">对当前已攒轮次批量计算 B 级指标（注入一致性 / trace 完整性 / consumed 率 / gate 拦截率 / 落选分布 / 注入负载），出快照报表 <code>logs/召回指标-&lt;时间&gt;.md</code>；多次点击出多份，历史可回看。</div>
      <div style="margin:6px 0"><button id="xj-debug-metrics">指标度量</button></div>
      <div id="xj-debug-metrics-msg" class="xj-status"></div>
    </section>

    <!-- 记录11 §5.3 会话管理矩阵（2026-12-29 小主定稿）：左会话树右功能格子，编辑即保存 -->
    <section id="xj-caps"><h4>会话管理</h4>
      <div style="margin:6px 0"><label class="xj-switch"><input type="checkbox" id="xj-caps-global" /><span class="xj-switch-track"></span></label> <label for="xj-caps-global"><b>全局生效</b></label></div>
      <div id="xj-caps-matrix" class="xj-placeholder" style="color:#d9dfe6">（未加载）</div>
      <div id="xj-caps-msg" class="xj-status"></div>
    </section>

    <section id="xj-manual">
      <h4>① 解冻</h4>
      <div style="line-height:1.8;max-height:200px;overflow-y:auto;border:1px solid rgba(127,127,127,.4);border-radius:6px;padding:8px">
        <span class="xj-note">说明：冻结 = 插件发现该层文件内容与上次写入的指纹对不上（可能被外部程序或手工改过），为防数据意外丢失先停下问人。常见于手工编辑过记忆文件之后。</span><br />
        <span class="xj-note">操作：常规页出现红色「⚠ 已冻结」提示时——<br />
        　1. 先打开该层主文件确认内容完好：L1 记忆 = <code>l1_memory/l1.json</code>；L0 人设 = <code>l0_persona/persona.source.md</code>；L2 日记 = <code>l2_diary/main.md</code>；L3 旁听 = <code>l3_session/l3.json</code>（记忆库目录下）；<br />
        　2. 点提示旁的「确认解冻」按钮（两下确认）→ 进入「待解冻」→ <b>下一次记忆写入时自动恢复，写入即时生效，无需重启</b>；每次打开配置页都会重查指纹，内容与指纹对得上时冻结提示自动消失；<br />
        　3. 手工方式（等价）：确认内容无误后，删除同目录下对应的指纹文件 <code>*.sig</code>（如 <code>l1_memory/l1.sig</code>）——删除指纹 = 你确认「内容没问题」。</span><br />
        <span class="xj-warn">注意：若打开发现内容确实损坏（乱码/截断/无法阅读），<b>不要</b>解冻——改用迁移页的「回滚」，或等 Lint 巡检自动恢复。</span>
      </div>
      <hr />
      <h4>② 清空隔离区</h4>
      <div style="line-height:1.8;max-height:200px;overflow-y:auto;border:1px solid rgba(127,127,127,.4);border-radius:6px;padding:8px">
        <span class="xj-note">说明：「彻底清除」物理删除已删除记忆且不可逆；但执行前会自动把<b>被删除的那些条目</b>留底到记忆库目录下的 <code>snapshot/</code>（子目录名 <code>时间戳-purge-l1</code>，内含 <code>被删条目.json</code>（JSON 数组，与 <code>l1.json</code> 同规格=合法 l1 片段）+<code>manifest.json</code>）。想找回时按下面步骤还原。</span><br />
        <span class="xj-note">操作：<br />
        　1. 打开 <code>snapshot/</code>，按时间戳找到清除前最近的那份 <code>*-purge-l1/</code>；<br />
        　2. 打开其中的 <code>被删条目.json</code>，把想要找回的条目对象拷进 <code>l1_memory/l1.json</code> 的 memories 数组（底片与主文件同格式，纯拷贝粘贴）；<b>同时把拷回条目里的 <code>"status": "deleted"</code> 手改为 <code>"active"</code></b>（不改回会一直显示在隔离区，恢复按钮也拉不回主库视图）；<br />
        　3. 手工覆盖回的旧文件与指纹对不上会触发冻结保护——重启插件服务（重启 DSH）后按 ① 确认内容并解冻（下一次写入自动恢复），<b>解冻前该层的删除/恢复/清除操作都会被拒</b>，属正常保护，先解冻再操作；<br />
        　4. （可选）从底片恢复的条目如需重新删除，走正常「检索 → 删除」流程即可。</span><br />
        <span class="xj-warn">注意：<code>snapshot/</code> 滚动保留 20 份，销毁类动作会挤掉最老的留底；确认数据无恙后可自行清理旧快照腾空间。</span>
      </div>
      <hr />
      <h4>③ 生成人格</h4>
      <div style="line-height:1.8;max-height:200px;overflow-y:auto;border:1px solid rgba(127,127,127,.4);border-radius:6px;padding:8px">
        <span class="xj-note">说明：此功能出现在插件判断<b>原始人格文件缺失或异常</b>的时候——通常发生于第一次安装、手动删除了人格文件、或文件内容为空/格式不对之后。缺失或为空时每轮对话注入的是内置默认人格；常规页会显示「生成人格」区块，一键生成或自己手建二选一。</span><br />
        <span class="xj-note">操作：<br />
        　· 一键生成：点常规页「生成默认人格」按钮——内置默认人格模板写入 <code>l0_persona/persona.source.md</code>，成功后提示文件路径，可直接编辑改成你自己的人格卡（注意保留文件里的上下半区标记）；成功后自动刷新状态并提示文件路径。<br />
        　· 手建文件：在记忆库目录下建 <code>l0_persona/persona.source.md</code>，内容含 <code>&lt;!-- 上半区开始 --&gt;</code>…<code>&lt;!-- 上半区结束 --&gt;</code> 与 <code>&lt;!-- 下半区开始 --&gt;</code>…<code>&lt;!-- 下半区结束 --&gt;</code> 四行标记（上半区=你们的关系事实与身份，下半区=人格的表达风格）；文件里 <code>&lt;!-- xxx --&gt;</code> 注释不进注入人设；<b>保存后无需重启</b>，打开配置页即被识别。</span><br />
        <span class="xj-warn">注意：已有原始人格时「生成默认人格」按钮不会出现，插件也拒绝生成覆盖——默认人格只补缺失，不冲掉已有内容；若源文件被截空但存在历史指纹，请先用迁移页「回滚」救回。上下半区各不超过 2000 字、合计不超过 4000 字（注释与格式不计入）。</span>
      </div>
      <hr />
      <h4>④ 人格页</h4>
      <div style="line-height:1.8;max-height:200px;overflow-y:auto;border:1px solid rgba(127,127,127,.4);border-radius:6px;padding:8px">
        <span class="xj-note">说明：人格页直接编辑人格卡的上下两半区——上半区是你们的关系事实与身份（你来写），下半区是小鯨的表达风格（平时小鯨在对话里商量后改）。每区可锁定浏览 / 点「编辑」修改 / 点「保存」写入，写入自动留底（迁移页可回滚）；「恢复默认」把该区换回内置模板内容（两下确认）。上下两区各不超过 2000 字、合计不超过 4000 字（注释与格式不计入）。</span><br />
        <span class="xj-note">操作：点「编辑」→ 改文本框 → 点「保存」；不想改了点「取消」。文件若在插件外被手工改过（指纹对不上），保存会被冻结保护拦下——按指引页①确认内容并解冻后再保存。</span><br />
        <span class="xj-warn">注意：想完全手工编辑文件也可以——直接改 <code>l0_persona/persona.source.md</code>（保留 <code>&lt;!-- 上半区开始/结束 --&gt;</code> 与 <code>&lt;!-- 下半区开始/结束 --&gt;</code> 四行标记，删了标记人格页会报格式异常）。手工改过之后同目录的 <code>persona.source.sig</code> 指纹会对不上：确认内容无误后删掉这个 <code>.sig</code> 文件即完成解冻（=你确认「内容没问题」），配置页即可正常保存。人格页里的未保存改动在关闭/刷新页面后丢失。</span>
      </div>
    </section>
  </div>`;

  const $ = (id) => el.querySelector(id);
  // F15-U-W2①（2026-12-25 小主定）：四页签——每页可含多个 section，点切整页显示
  const TABS = [
    ['常规', ['xj-plugin-info', 'xj-overview', 'xj-persona-gen', 'xj-lint']],
    ['人格', ['xj-persona-page']], // §4.4 强语义人格页
    ['会话', ['xj-caps']], // 记录11 §5.3 会话管理矩阵
    ['编辑', ['xj-mem-del']],
    ['维测', ['xj-debug']],
    ['迁移', ['xj-backup']],
    ['指引', ['xj-manual']],
  ];
  const ALL_SECTIONS = TABS.flatMap(([, secs]) => secs);
  const showTab = (secId) => {
    const page = TABS.find(([, secs]) => secs.includes(secId)) ?? TABS[0];
    for (const id of ALL_SECTIONS) $('#' + id).style.display = page[1].includes(id) ? '' : 'none';
    for (const b of el.querySelectorAll('.xj-tabs button')) b.classList.toggle('xj-tab-on', b.dataset.sec === page[0]);
  };
  for (const [label] of TABS) {
    const b = document.createElement('button');
    b.textContent = label; b.dataset.sec = label;
    // 2026-12-28 真机反馈①（小主，删人格文件复现链）：切页签不重拉数据，DOM 停在挂载时的旧状态——
    // 「切走再切回又变回缺失/正常」类错位全源于此。每次切页重拉对应页数据（人格页 pLoad 自带脏区保护）。
    const REFETCH = {
      '常规': () => refresh(),
      '人格': () => pLoad(),
      '会话': () => capsLoad(),
      '编辑': () => refreshArchive(),
      '维测': () => refreshDebug(),
    };
    b.onclick = () => {
      const [, secs] = TABS.find(([l]) => l === label);
      showTab(secs[0]);
      REFETCH[label]?.();
    };
    $('#xj-tabs').appendChild(b);
  }
  showTab('xj-overview');
  // 常规页插件说明卡（2026-12-31）：框内版本写死 v0.11.04（灰度第一版，小主定）；
  // 接口成功时同值回填——版本号变了需同步改框内字符画标题行右侧空格（见 HTML 注释）
  {
    get('/plugin-info').then((r) => {
      if (r && r.ok && r.version) $('#xj-plugin-ver').textContent = r.version;
    }).catch(() => { /* 框内已有写死版本，接口失败无感 */ });
  }
  // F15-D35（黑盒 P-5①）：复制路径按钮——hostdeps 定案宿主无 openPath，复制是 V1 能给的最短路径
  const copyBtn = (text) => {
    const b = document.createElement('button');
    b.className = 'xj-copy'; b.textContent = '复制路径';
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(text); b.textContent = '已复制'; }
      catch { b.textContent = '复制失败'; }
      setTimeout(() => { b.textContent = '复制路径'; }, 3000);
    };
    return b;
  };
  // 生成成功的回执提示（renderPersonaGen 在状态 ok 时单独亮一次；模块级，跨 refresh 存活）
  let genOkNote = '';
  let genOkSrc = ''; // CR-P3-04（W6B8）：成功回执的路径单独存——genOkNote 是纯文本挂不了复制按钮
  let staleWarn = ''; // CR-P3-03（W6B8）：复查警告在 show 分支曾被无条件清掉（不可达死文案）——暂存进 warn
  // §4.5 一键生成区块渲染（2026-12-27 小主三口径）：原始人格文件缺失才现身——
  // missing/empty=警告+生成按钮；truncated=只警告引导回滚（默认模板不许顶掉真身）；
  // bad=警告格式不对（文件在，不给按钮）；ok=整块隐藏。生成成功消息带路径，保留到下次刷新。
  const renderPersonaGen = (p) => {
    const sec = $('#xj-persona-gen');
    const warn = $('#xj-persona-warn');
    const actions = $('#xj-persona-actions');
    const msg = $('#xj-persona-msg');
    const show = p.state === 'missing' || p.state === 'empty' || p.state === 'truncated' || p.state === 'bad';
    if (!show) {
      // 生成成功后的回执提示：状态已 ok（生成区本该隐藏），把「已生成 → 路径」单独亮一次，下次刷新收起
      if (genOkNote) {
        sec.style.display = ''; warn.textContent = ''; actions.textContent = '';
        msg.textContent = genOkNote; msg.className = 'xj-status';
        if (genOkSrc) msg.appendChild(copyBtn(genOkSrc)); // CR-P3-04：补回「复制路径」按钮
        genOkNote = '';
      } else sec.style.display = 'none';
      return;
    }
    if (genOkNote.startsWith('⚠')) staleWarn = genOkNote; // CR-P3-03：复查警告不再被 show 分支吞掉
    genOkNote = ''; genOkSrc = ''; // 状态又异常了，旧的成功提示不再有意义
    sec.style.display = ''; // 真机反馈③：此前 ok 态设过 display:none，状态转 missing 后区块内容更新了但容器还藏着（切页签重挂才现身）
    warn.textContent = '';
    actions.textContent = '';
    msg.textContent = '';
    if (p.state === 'truncated') {
      warn.textContent = '⚠ 人格源文件被截空，但存在历史指纹（可能有真身）——请先用迁移页「回滚」救回内容，不要生成默认人格覆盖。';
    } else if (p.state === 'bad') {
      warn.textContent = `⚠ 人格源文件存在但格式不对（分区标记缺失或顺序不对）：${p.srcPath ?? ''}——在文件里补齐「上半区开始/结束」「下半区开始/结束」四行标记即可，无需删除重建。`;
      if (p.srcPath) actions.appendChild(copyBtn(p.srcPath));
    } else {
      warn.textContent = p.state === 'missing'
        ? '⚠ 人格源文件缺失（原始人格未初始化）——记忆注入用的是内置默认人格。可一键生成默认人格，或按指引页「生成人格」自己手建文件。'
        : '⚠ 人格源文件为空（原始人格未初始化）——可一键生成默认人格，或按指引页「生成人格」自己手建文件。';
      if (staleWarn) { // CR-P3-03：生成回执成功但复查异常的警告，在生成区重新现身时如实亮出
        const w = document.createElement('div');
        w.className = 'xj-warn';
        w.textContent = staleWarn;
        warn.appendChild(document.createElement('br'));
        warn.appendChild(w);
        staleWarn = '';
      }
      const gen = document.createElement('button');
      gen.textContent = '生成默认人格';
      gen.onclick = async () => {
        if (gen.disabled) return; // CR P1-1 遗留修法：请求在途被 refresh 重渲染出新按钮时防重入
        gen.disabled = true;
        const r = await post('/persona/generate');
        // CR P2-2（W6③ 真机 400 体混 ok:true 教训）：正向证据判据——r.ok && r.srcPath 才算成功；
        // 2026-12-28 真机反馈①：成功后立刻读回复查状态，回执 ok 但盘上没生效时如实亮出，不假报「已生成」
        if (r.ok && r.srcPath) {
          const v = await get('/persona/source').catch(() => null);
          if (v && v.ok && v.state === 'ok') {
            genOkNote = `默认人格已生成 → ${r.srcPath}`;
            genOkSrc = r.srcPath; // CR-P3-04：路径留给复制按钮
          } else {
            genOkNote = `⚠ 生成回执成功，但复查状态=${v?.state ?? '读取失败'}——请点「立即巡检」核对；仍异常请把路径发给小鯨排查`;
          }
          await refresh(); // 重拉总览+生成区（状态 ok 时回执提示单独亮出）
        } else {
          msg.textContent = `生成失败：${r.reason ?? r.error ?? ''}`;
          msg.className = 'xj-warn';
          gen.disabled = false;
        }
      };
      actions.appendChild(gen);
    }
  };
    const refresh = async () => {
    const o = await get('/overview');
    const body = $('#xj-overview-body');
    // 2026-12-30 真机事故（config 手编尾逗号锁死全插件）：装配期坏配置回默认后，常规页顶部黄条人话警告
    {
      const old = $('#xj-config-warn');
      if (old) old.remove();
      if (o.configBootError) {
        const w = document.createElement('div');
        w.id = 'xj-config-warn';
        w.className = 'xj-warn';
        w.style.cssText = 'margin:4px 0;padding:6px 8px;border:1px solid #e6c86e;border-radius:4px;white-space:pre-wrap';
        w.textContent = `⚠ 配置文件读取失败，已改用默认配置：${o.configBootError}\n请检查并修复 ${o.configPath} 后重启 DSH`;
        body.parentElement?.insertBefore(w, body.parentElement.firstChild);
      }
    }
    renderPersonaGen(o.persona ?? { state: 'ok' }); // §4.5：一键生成区块随状态显隐
    const freezeTxt = o.freeze
      ? `⚠ 已冻结：${o.freeze.layer}（${o.freeze.reason}）——删除/恢复/清除等写入操作会被拒${o.freeze.armed ? '；你已确认内容完好，下一次写入记忆时自动解冻' : ''}` // W3-06b：armed 后缀不再重复「下一次写入自动恢复」；2026-12-28 小主：UI 不用工程黑话，「武装」改人话
      : '各层正常';
    const lintTxt = o.daysSinceLint === 0 ? '今天已巡检' : typeof o.daysSinceLint === 'number' ? `距上次巡检 ${o.daysSinceLint} 天` : o.daysSinceLint; // W3-01：0 天不再显示成「距上次巡检 0 天」
    // F15-U2（G4/G5，2026-12-27 小主批复）：总览只留层计数——竖排冒号格式；第二行状态行（巡检天数｜冻结态）挪进巡检区
    body.className = ''; // 上机微调③：层名恢复正常前景色，仅数字用状态黄（span 内联）
    body.innerHTML =
      `L0 人设：<span style="color:#e6c86e">${o.layers.l0}</span><br>L1 记忆：<span style="color:#e6c86e">${o.layers.l1}（水位：${o.waterline.level}）</span><br>L2 日记：<span style="color:#e6c86e">${o.layers.l2}</span><br>L3 旁听：<span style="color:#e6c86e">${o.layers.l3}</span>`;
    const lst = $('#xj-lint-status');
    lst.textContent = '';
    // §4.5 真机反馈③（2026-12-27 小主）：人格源文件缺失/为空，总览状态行要报异常——不能只有巡检报告里可见
    const P_ST_ZH = { missing: '缺失', empty: '为空', truncated: '被截空', bad: '格式异常' };
    const pBad = o.persona && o.persona.state !== 'ok';
    const pOver = o.persona && !pBad && o.persona.oversize; // CR-P2-02：单区超限存量预警
    const personaTxt = pBad ? `⚠ 人格源文件${P_ST_ZH[o.persona.state] ?? o.persona.state}（注入用内置默认人格）`
      : pOver ? `⚠ 人格单区超限（上半 ${o.persona.oversize.top} 字／下半 ${o.persona.oversize.bottom} 字，上限各 2000）——超限半区注入用内置默认人格，去人格页删减` : null;
    const stLine = document.createElement('div');
    stLine.className = o.freeze || pBad || pOver ? 'xj-warn' : 'xj-status'; // X3：冻结=警告红 / 正常=状态黄
    stLine.textContent = `${lintTxt} ｜ ${freezeTxt}${personaTxt ? ` ｜ ${personaTxt}` : ''}`;
    lst.appendChild(stLine);
    // F15-U-D04（2026-12-25 小主定）：按钮改「确认解冻」=武装待解冻（armed）——
    // 两下确认后调 /freeze/arm，下一次记忆写入自动恢复；不再有「删除指纹重启」歧义。
    // 每次打开配置页 refresh 都重查指纹（overview 后端对冻结层 checkIntegrity，对得上自动解除）
    if (o.freeze && !lst.querySelector('.xj-unfreeze')) {
      const ub = document.createElement('button');
      ub.className = 'xj-unfreeze';
      const RESET = '确认内容完好？点此解冻';
      ub.onclick = async () => {
        if (!ub.dataset.armed) {
          ub.dataset.armed = '1'; ub.textContent = '⚠ 确认内容完好？再点一次确认解冻';
          setTimeout(() => { delete ub.dataset.armed; ub.textContent = RESET; }, 6000);
          return;
        }
        delete ub.dataset.armed;
        const r = await post('/freeze/arm', { layer: o.freeze.layer });
        await refresh(); // F1（R10）：先 refresh 再挂提示——否则文案随即被 refresh 重建抹掉，只闪现一次
        // CR F5（cr-ch3）：动态数据不再拼 innerHTML——createElement+textContent 兜住服务端错误原文
        const tip = document.createElement('div');
        tip.className = r.ok ? 'xj-status' : 'xj-warn';
        tip.textContent = r.ok ? '已解冻，下一次写入自动恢复，若内容实际损坏请改用迁移页「回滚」' : `操作失败：${r.reason ?? r.error ?? ''}`; // W3-06（小主定稿文案）
        lst.appendChild(tip);
      };
      ub.textContent = RESET;
      lst.appendChild(ub);
    }
    if (o.freeze?.armed) { const ub = lst.querySelector('.xj-unfreeze'); if (ub) ub.style.display = 'none'; } // F15-U-W2②：arm 过=确认完成，按钮不再可点
    const last = $('#xj-lint-last');
    // R11-15b（2027-01-01 小主改回）：恢复持久显示（与其他区块保存状态一致）；web overview 补了绝对路径 lastReportAbs
    last.textContent = '';
    if (o.lastReportAbs ?? o.lastReport) { last.classList.remove('xj-placeholder'); last.classList.add('xj-status'); last.append('最近报告：' + (o.lastReportAbs ?? o.lastReport)); last.appendChild(copyBtn(o.lastReportAbs ?? o.lastReport)); }
    else { last.classList.remove('xj-status'); last.classList.add('xj-placeholder'); last.textContent = '最近报告：（从未巡检）'; }
    // R11-15d（2027-01-01 小主）：日记路径也是持久状态——每次刷新都渲染（此前只在点击时写一次，关页即消失）
    renderDiaryPath();
  };

  // R11-15d：日记路径持久渲染（点击「查看日记」只是手动触发同一渲染）
  const renderDiaryPath = () => {
    get('/diary-dir').then((r) => {
      const el = $('#xj-diary-path');
      const dir = r?.dir;
      if (!dir) { el.textContent = '未能获取日记目录'; el.className = 'xj-warn'; return; }
      el.textContent = dir + ' ';
      el.className = 'xj-status';
      el.appendChild(copyBtn(dir));
    }).catch(() => { $('#xj-diary-path').textContent = '获取失败'; $('#xj-diary-path').className = 'xj-warn'; });
  };

  // R11-14（2027-01-01 小主）：查看日记——点击触发同一持久渲染（renderDiaryPath）
  $('#xj-diary-view').onclick = () => renderDiaryPath();

  // F15-D35（黑盒 P-5②）：/lint 返回的 report 是相对路径不是正文——结果区不再重复显示路径（路径统一在「最近报告」行）
  $('#xj-lint-run').onclick = async () => {
    const r = await post('/lint');
    if (r.ok) {
      $('#xj-lint-result').textContent = '巡检完成，问题详情见报告文件。';
      $('#xj-lint-result').className = 'xj-status';
      await refresh(); // 持久行由 refresh 从 overview 渲染（R11-15b 改回保存状态）
      return;
    }
    $('#xj-lint-result').textContent = '巡检失败';
    $('#xj-lint-result').className = 'xj-warn';
    await refresh();
  };
  $('#xj-backup-export').onclick = async () => {
    const layers = [...document.querySelectorAll('.xj-export-layer:checked')].map((c) => c.value); // F15-D30（P-10）：按层导出
    const r = await post('/backup/export', { outDir: $('#xj-export-dir').value, layers });
    const msg = $('#xj-export-msg'); // F15-U-D05：导出消息紧挨导出目录下，不再挤底部
    msg.textContent = '';
    if (r.ok) {
      // F15-D35（黑盒 P-3①+4③）：成功消息带完整落盘路径 + 复制按钮
      const packed = Object.entries(r.layers ?? {}).filter(([, v]) => v !== -1).map(([k]) => k); // R11-F9：跳过的空层（-1）不算打包层
      msg.append(`导出完成（${packed.join('/')}）→ ${r.outDir}`); // W3-03：显示实际打包层（未勾选=全量），不显示勾选值
      msg.className = 'xj-status'; // CR F1：成功分支重置语义色——上次失败的 xj-warn 残留会把成功消息染红
      msg.appendChild(copyBtn(r.outDir));
    } else { msg.textContent = '导出失败：' + (r.reason ?? r.error ?? ''); msg.className = 'xj-warn'; } // X4：失败红（成功保持 xj-status 黄）
  };
  const pickedLayers = () => [...el.querySelectorAll('.xj-layer:checked')].map((c) => c.value);
  $('#xj-backup-import').onclick = async () => {
    const layers = pickedLayers();
    if (layers.length === 0) { const m = $('#xj-import-msg'); m.textContent = '请至少勾选一层'; m.className = 'xj-warn'; return; }
    const mode = $('#xj-import-mode').value;
    if (mode === 'merge' && (layers.includes('l0') || layers.includes('l2') || layers.includes('l3'))) { const m = $('#xj-import-msg'); m.textContent = '融合模式仅支持 L1（文档层请用覆盖恢复）'; m.className = 'xj-warn'; return; } // CR F4：校验错误同款红
    if (mode === 'replace') {
      // F15-D25：二次点击确认取代 window.confirm（D06 家族）
      const b = $('#xj-backup-import');
      if (!b.dataset.armed) {
        b.dataset.armed = '1';
        b.textContent = '⚠ 再点一次确认覆盖恢复';
        setTimeout(() => { delete b.dataset.armed; b.textContent = '导入'; }, 6000);
        return;
      }
      delete b.dataset.armed; b.textContent = '导入';
    }
    const r = await post('/backup/import', { dir: $('#xj-import-dir').value, layers, mode });
    const im = $('#xj-import-msg');
    im.textContent = r.ok ? '导入完成' : ('导入失败：' + (r.reason ?? r.error ?? ''));
    im.className = r.ok ? 'xj-status' : 'xj-warn'; // X4：成功黄 / 失败红
    await refresh();
  };
  // F15-D25（BK-D07）：模式切换即解除覆盖确认臂——arm 状态只对 replace 有意义，残留会让文案与实际动作错位
  $('#xj-import-mode').onchange = () => {
    const b = $('#xj-backup-import');
    if (b.dataset.armed) { delete b.dataset.armed; b.textContent = '导入'; }
  };
  // F14-R1-D14：回滚按钮（二次确认；逐层恢复到最近完好备份）
  $('#xj-backup-rollback').onclick = async () => {
    const layers = pickedLayers();
    if (layers.length === 0) { const m = $('#xj-import-msg'); m.textContent = '请至少勾选一层'; m.className = 'xj-warn'; return; }
    const rb = $('#xj-backup-rollback'); // F15-D25（D06 家族清零）：二次点击确认取代 window.confirm
    if (!rb.dataset.armed) { rb.dataset.armed = '1'; rb.textContent = '⚠ 再点一次确认回滚'; setTimeout(() => { delete rb.dataset.armed; rb.textContent = '回滚'; }, 6000); return; }
    delete rb.dataset.armed; rb.textContent = '回滚';
    const rs = [];
    const LDIR = { l0: 'l0_persona', l1: 'l1_memory', l2: 'l2_diary', l3: 'l3_session' }; // W3-04：提示带磁盘目录名（与 store-common DIR_OF 同口径，改布局须同步）；R11-F10
    for (const l of layers) { const r = await post('/backup/rollback', { layer: l }); rs.push(`${l}(${LDIR[l] ?? l}):` + (r.restoredPath ? `已回滚 → ${r.restoredPath}` : (r.error ?? r.reason ?? '无可用完好备份'))); } // 黑盒4② + F15-U-W6③（2026-12-25 真机 bug2）：成功判据=拿到恢复路径——真机实证 400 失败体里混有 ok:true（desktop 桥注入），r.ok 不可信；失败如实显示错误原文，不再误报「已回滚」
    const im2 = $('#xj-import-msg'); // CR F9：拆行；回滚结果=混合成败，用状态黄
    im2.textContent = '回滚结果——' + rs.join('，');
    im2.className = 'xj-status';
    await refresh();
  };
  $('#xj-legacy-inspect').onclick = async () => { // F14-R1-D15：先预检展示清单，再确认导入
    const r = await post('/legacy/inspect', { dir: $('#xj-legacy-dir').value });
    const lm = $('#xj-legacy-msg'); // CR F3：预检为中性信息——按结果赋语义色，不吃上一次导入失败的 xj-warn 残留
    lm.textContent = (r.found ?? []).length
      ? '预检（未写入）——发现旧库文件：\n' + r.found.map((f) => `▪ ${f.文件}（${f.模式}）${f.条数} 条，${f.时间范围?.[0] ?? '?'} ~ ${f.时间范围?.[1] ?? '?'}`).join('\n') + '\n确认无误后再点「确认导入」。'
      : '未发现旧库文件（ws_*.json / session_*.json）';
    lm.className = (r.found ?? []).length ? 'xj-status' : 'xj-note';
  };
  $('#xj-legacy-run').onclick = async () => {
    // X2（2026-12-27 三章）：window.confirm 是 D06 家族漏网——装机实证宿主页面吞原生弹层，改二次点击确认
    const lb = $('#xj-legacy-run');
    if (!lb.dataset.armed) {
      lb.dataset.armed = '1';
      lb.textContent = '⚠ 再点一次确认导入（只增不删）';
      setTimeout(() => { delete lb.dataset.armed; lb.textContent = '确认导入'; }, 6000);
      return;
    }
    delete lb.dataset.armed; lb.textContent = '确认导入';
    const r = await post('/legacy/import', { dir: $('#xj-legacy-dir').value });
    const lm = $('#xj-legacy-msg');
    lm.textContent = r.ok ? ('迁移完成' + (r.count != null ? ('（并入 ' + r.count + ' 条）') : '')) : '迁移失败：未找到旧库文件';
    lm.className = r.ok ? 'xj-status' : 'xj-warn';
    await refresh();
  };

  // F15-D08：删除记忆三步（检索候选 → 展示 → 逐条二次点击确认删除）
  // F15-D35：检索动作抽出——隔离区恢复后联动重跑（黑盒问题1：恢复的条目要立即回到候选视图并标「已删除」状态）
  // §六（2027-01-01）：检索区升级三维（关键词+时间范围+会话 tag 任意组合）+ 结果列表仿 fish-memory
  // （相对时间/全文/新鲜度%/重要性三档 + 行内修改 + 二次确认删除）——服务端过滤（fish-memory 全量拉前端过滤的性能短板不搬）。
  const delList = $('#xj-del-list');
  let hasSearched = false; // R11-8-D06：检索发生过即 true（隔离区恢复联动的判定依据）
  const impName = (v) => (v >= 1 ? '非常重要' : v >= 0.5 ? '比较重要' : '随口提过'); // §六：三档文字口径同 fish-memory
  const relTime = (iso) => {
    if (!iso) return '—';
    const t = new Date(iso);
    if (Number.isNaN(t.getTime())) return '—';
    const day = (x) => { const d = new Date(x); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const diff = Math.round((day(Date.now()) - day(t)) / 86400000);
    if (diff <= 0) return `今天 ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
    if (diff === 1) return '昨天';
    // R11-10（小主 2027-01-01）：>2 天直接显日期——「47 天前」这种要用户自己心算，没人算
    const mmdd = `${t.getMonth() + 1}-${String(t.getDate()).padStart(2, '0')}`;
    return t.getFullYear() === new Date().getFullYear() ? mmdd : `${t.getFullYear()}-${mmdd}`;
  };
  // R11-10：会话下拉=活动会话（clientLive 快照，与设置页会话矩阵同源同滤除）∪ 库中历史 tag
  // （旧名快照/已归档会话的记忆仍在库，归「历史」组）——不再等检索后才出现（挂载即拉一次）。
  // R11-11（小主 2027-01-01）：活动会话按工作区分组（optgroup label=工作区名，会话页同款隔开）。
  const fillSessionOptions = (tags) => {
    const sel = $('#xj-del-tag');
    const cur = sel.value;
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const opt = (t) => `<option value="${esc(t)}">${esc(t)}</option>`;
    const liveNames = new Set();
    let liveHtml = '';
    const lv = clientLive();
    if (lv) {
      for (const w of lv.workspaces) {
        const names = w.sessions.map((s) => s.title).filter(Boolean);
        for (const n of names) liveNames.add(n);
        if (names.length) liveHtml += `<optgroup label="${esc(w.title)}">${names.map(opt).join('')}</optgroup>`;
      }
      const un = lv.ungrouped.map((s) => s.title).filter(Boolean);
      for (const n of un) liveNames.add(n);
      if (un.length) liveHtml += `<optgroup label="未分组会话">${un.map(opt).join('')}</optgroup>`;
    }
    const hist = (tags ?? []).filter((t) => !liveNames.has(t)).sort((a, b) => a.localeCompare(b, 'zh'));
    sel.innerHTML = '<option value="">全部会话</option>'
      + liveHtml
      + (hist.length ? `<optgroup label="历史（库中残留）">${hist.map(opt).join('')}</optgroup>` : '');
    sel.value = cur;
  };
  const runDelSearch = async () => {
    const q = $('#xj-del-q').value.trim();
    const from = $('#xj-del-from').value;
    const to = $('#xj-del-to').value;
    // R11-9（小主 2027-01-01）：日期只认日历选择器产物——格式闸 + 合理年域闸（2000~明年），
    // 手输 0001 这类合法格式但荒谬的值也拦下；不静默当空（防「想筛选却跑了全量」）
    const dateOk = (v) => {
      if (!v) return true;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
      const y = Number(v.slice(0, 4));
      return y >= 2000 && y <= 2099;
    };
    if (!dateOk(from) || !dateOk(to)) { delMsgAdd(null, '日期请用日历选择（有效范围：2000~2099 年），手输无效', 'xj-warn'); return; }
    const tag = $('#xj-del-tag').value;
    const r = await post('/memory/list', { q, from, to, tag }); // 全空=全量列出（小主口径「全部记忆」；服务端 500 条上限兜底）
    hasSearched = true;
    if (!r.ok) { delList.textContent = String(r.error ?? r.reason); delList.classList.add('xj-placeholder'); return; }
    fillSessionOptions(r.tags);
    if (!(r.hits ?? []).length) { delList.textContent = '（没有命中）'; delList.classList.add('xj-placeholder'); return; }
    delList.classList.remove('xj-placeholder');
    delList.innerHTML = '';
    // R11-8-D09：超限提示是「当前状态」消息——检索重跑先撤旧行，不随检索次数堆积
    delMsgBox.querySelectorAll('.xj-warn').forEach((el) => { if (el.textContent.includes('只显示前')) el.remove(); });
    if (r.total > r.shown) delMsgAdd(null, `命中 ${r.total} 条，只显示前 ${r.shown} 条（请加条件缩小范围）`, 'xj-warn');
    for (const h of r.hits) {
      const row = document.createElement('div');
      row.style.cssText = 'padding:4px 0;border-bottom:1px solid rgba(127,127,127,.2)';
      const head = document.createElement('div');
      const freshTxt = h.fresh == null ? '—' : `${Math.round(h.fresh * 100)}%`;
      const statusTxt = h.status === 'deleted'
        ? '　【已删除（隔离区可恢复）】'
        : h.status === 'replaced' ? '　【已被取代（旧值，仅供查看）】' : ''; // R11-8-D02：replaced 不是幽灵行，明示非现行事实
      head.textContent = `${relTime(h.recordedAt)}　·　鲜活 ${freshTxt}　·　${impName(h.importance)}${h.tag ? `　·　${h.tag}` : ''}${statusTxt}`;
      head.style.cssText = 'color:#9aa4b2;font-size:0.82em';
      const body = document.createElement('div');
      body.textContent = h.text;
      const relLine = document.createElement('div'); // R11-10：检索词行——「能搜到它的词」直接可见（fish-memory 同款）
      relLine.style.cssText = 'color:#9aa4b2;font-size:0.78em;margin-top:1px';
      relLine.textContent = (h.related ?? []).length ? `能搜到它的词：${h.related.join('、')}` : '';
      const ops = document.createElement('div');
      ops.style.cssText = 'display:flex;gap:8px;margin-top:2px';
      if (h.status === 'active') {
        const editBtn = document.createElement('button');
        editBtn.textContent = '修改';
        const delBtn = document.createElement('button');
        delBtn.textContent = '删除';
        delBtn.onclick = async () => {
          if (delBtn.dataset.arm !== '1') { delBtn.dataset.arm = '1'; delBtn.textContent = '⚠ 再点一次确认删除'; return; }
          const rr = await post('/memory/delete', { id: h.id, reason: 'manual' });
          if (rr.ok) { delMsgAdd(h.id, `已删除（软删保留，隔离区视图可恢复）：${h.text}`); delBtn.disabled = true; delete delBtn.dataset.arm; delBtn.textContent = '已删除'; }
          else delMsgAdd(null, `删除失败：${rr.reason ?? ''}`, 'xj-warn');
          await refreshArchive();
        };
        // §六：行内展开编辑框（文本/重要性/检索词）——fish-memory 同款交互，不弹窗
        editBtn.onclick = () => {
          const old = row.querySelector('.xj-edit-box');
          if (old) { old.remove(); editBtn.textContent = '修改'; return; }
          editBtn.textContent = '收起';
          const box = document.createElement('div');
          box.className = 'xj-edit-box';
          box.style.cssText = 'margin:6px 0;padding:8px;border:1px solid rgba(127,127,127,.4);border-radius:6px;display:flex;flex-direction:column;gap:6px';
          const ta = document.createElement('textarea');
          ta.value = h.text;
          ta.rows = 3;
          ta.style.width = '100%';
          const line2 = document.createElement('div');
          line2.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap';
          const selImp = document.createElement('select');
          [[1, '非常重要'], [0.5, '比较重要'], [0.2, '随口提过']].forEach(([v, name]) => {
            const o = document.createElement('option');
            o.value = String(v);
            o.textContent = name;
            selImp.appendChild(o);
          });
          selImp.value = h.importance >= 1 ? '1' : h.importance >= 0.5 ? '0.5' : '0.2';
          const relIn = document.createElement('input');
          relIn.placeholder = '能搜到它的词（空格分隔，可空）';
          relIn.value = (h.related ?? []).join(' ');
          relIn.style.flex = '1';
          line2.appendChild(selImp);
          line2.appendChild(relIn);
          const line3 = document.createElement('div');
          line3.style.cssText = 'display:flex;gap:8px';
          const save = document.createElement('button');
          save.textContent = '保存修改';
          save.disabled = !ta.value.trim();
          ta.oninput = () => { save.disabled = !ta.value.trim(); };
          const cancel = document.createElement('button');
          cancel.textContent = '算了';
          cancel.onclick = () => { box.remove(); editBtn.textContent = '修改'; };
          save.onclick = async () => {
            // R11-8-D01：部分补丁——只发改动过的字段（updateMemory 协议「至少一项」）。
            // 三字段恒发会把库里的小数 importance 量化到下拉档位（0.7→0.5，半衰期静默缩短）、
            // related 经 join/split 往返有损（迁移桥旧词带空格逗号会被切碎）。
            const patch = {};
            const ta2 = ta.value.trim();
            if (ta2 !== h.text) patch.text = ta.value;
            const impSel = Number(selImp.value);
            if (impSel !== h.importance) patch.importance = impSel;
            const relNew = relIn.value.trim() ? relIn.value.trim().split(/[\s,，、]+/) : [];
            if (JSON.stringify(relNew) !== JSON.stringify(h.related ?? [])) patch.related = relNew;
            if (!Object.keys(patch).length) { box.remove(); editBtn.textContent = '修改'; return; } // 无改动=不请求
            const rr = await post('/memory/update', { id: h.id, ...patch });
            if (rr.ok) { delMsgAdd(null, `已修改：${rr.memory.text}`); await runDelSearch(); }
            else delMsgAdd(null, `修改失败：${rr.reason ?? ''}`, 'xj-warn'); // D04 后 reason 走 HTTP 200 直达
          };
          line3.appendChild(save);
          line3.appendChild(cancel);
          box.appendChild(ta);
          box.appendChild(line2);
          box.appendChild(line3);
          row.appendChild(box);
        };
        ops.appendChild(editBtn);
        ops.appendChild(delBtn);
      }
      row.appendChild(head);
      row.appendChild(body);
      if (relLine.textContent) row.appendChild(relLine);
      row.appendChild(ops);
      delList.appendChild(row);
    }
  };
  $('#xj-del-search').onclick = runDelSearch;
  // R11-13（小主 2027-01-01 版式）：清除=只清检索区（输入框/列表/提示/hasSearched），隔离区不动
  $('#xj-del-clear').onclick = () => {
    $('#xj-del-q').value = '';
    $('#xj-del-from').value = '';
    $('#xj-del-to').value = '';
    $('#xj-del-tag').value = '';
    delList.textContent = '（未检索）';
    delList.classList.add('xj-placeholder');
    delMsgClear();
    hasSearched = false;
  };
  // R11-10：会话下拉挂载即填充——不再等首次检索（小主真机反馈：默认下拉空）
  post('/memory/list', {}).then((r) => { if (r?.ok) fillSessionOptions(r.tags); }).catch(() => { /* 挂载预取失败不挡页面，检索时仍会回填 */ });
  // F15-U-D12：操作提示改滚动多行框（pre.xj-scroll），多条消息不互相覆盖；
  // F15-U-D10：软删提示带 data-id，该条从隔离区恢复成功后对应提示行移除
  const delMsgBox = $('#xj-del-msg');
  const delMsgAdd = (id, text, cls) => {
    const line = document.createElement('div');
    if (id) line.dataset.id = id;
    if (cls) line.className = cls;
    line.textContent = text;
    delMsgBox.appendChild(line);
    delMsgBox.style.display = '';
    delMsgBox.scrollTop = delMsgBox.scrollHeight;
  };
  const delMsgDrop = (id) => {
    const hit = delMsgBox.querySelector(`[data-id="${CSS.escape(String(id))}"]`);
    if (hit) hit.remove();
    if (!delMsgBox.childElementCount) delMsgBox.style.display = 'none';
  };
  const delMsgClear = () => { delMsgBox.textContent = ''; delMsgBox.style.display = 'none'; };
  // F15-U-D13①：写拒类错误翻成人话——裸「frozen」没人看得懂（上机实证）
  const friendlyWriteErr = (msg) => {
    const s = String(msg);
    if (/frozen/.test(s)) return '该层处于冻结保护（内容与指纹对不上）——先到常规页巡检区确认内容并解冻（下一次写入自动恢复），再重试本操作';
    if (/circuit-broken/.test(s)) return '该层已熔断（连续恢复失败）——先到常规页巡检区确认内容并解冻，再重试本操作';
    if (/restore-failed/.test(s)) return '自动恢复失败（恢复链两次救不回）——建议到迁移页用备份回滚，或检查该层目录';
    return s;
  };
  // P4/L-02：隔离区页签（浏览 / 恢复 / 彻底清除二次确认——window.confirm 是浏览器的确认弹层）
  const refreshArchive = async () => {
    const a = await get('/archive');
    const list = $('#xj-archive-list');
    list.textContent = '';
    if (!(a.items ?? []).length) { list.textContent = '（空——没有已删除待恢复的原文）'; list.classList.add('xj-placeholder'); }
    else list.classList.remove('xj-placeholder');
    for (const it of a.items ?? []) { // F14-R1-D11：原文用 textContent 插入（防存储型 XSS），不进 innerHTML
      const row = document.createElement('div');
      const label = document.createElement('span');
      label.textContent = `▪ ${it.deletedAt?.slice(0, 10) ?? '?'} 删除（${it.reason ?? ''}）：`;
      const txt = document.createElement('em');
      txt.textContent = it.text ?? '';
      const btn = document.createElement('button');
      btn.textContent = '恢复'; btn.dataset.id = it.id; btn.className = 'xj-restore';
      row.append(label, txt, btn); list.append(row);
    }
    for (const b of el.querySelectorAll('.xj-restore')) {
      b.onclick = async () => {
        const r = await post('/archive/restore', { id: b.dataset.id });
        // F15-U-D11：恢复成功不再挂常驻提示（列表本身已消失即反馈）；
        // 失败仍要可见——frozen 写拒翻成人话（U-D13①：明示先解冻）
        const am = $('#xj-archive-msg');
        am.textContent = r.ok ? '' : `恢复失败：${friendlyWriteErr(r.reason ?? r.error ?? '')}`;
        am.className = r.ok ? 'xj-status' : 'xj-warn';
        if (r.ok) { delMsgDrop(b.dataset.id); delMsgBox.querySelectorAll('div:not([data-id])').forEach((x) => x.remove()); if (!delMsgBox.childElementCount) delMsgBox.style.display = 'none'; } // F15-U-W2④：失败提示也随手清，不留残渣
        await refreshArchive();
        // F15-D35（黑盒问题1）：恢复成功联动检索区——被恢复条目立即以「已删除」态回到候选视图
        if (r.ok && hasSearched) await runDelSearch(); // R11-8-D06：hasSearched 标志替代 DOM 嗅探（只筛日期/会话无关键词也要刷新；「没有命中」也算已检索）
      };
    }
  };
  $('#xj-archive-refresh').onclick = refreshArchive;
  // F15-D25（2026-12-21）：二次点击确认取代 window.confirm——装机实证宿主页面吞原生弹层（D06 家族）
  const armPurge = () => {
    const b = $('#xj-archive-purge');
    if (b.dataset.armed) { return true; }
    b.dataset.armed = '1';
    b.textContent = '⚠ 再点一次确认彻底清除（销毁前底片已存 snapshot/）';
    setTimeout(() => { delete b.dataset.armed; b.textContent = '彻底清除'; }, 6000);
    return false;
  };
  $('#xj-archive-purge').onclick = async () => {
    if (!armPurge()) return; // 二次点击确认（批复④：彻底清除必须显式两步）
    const b = $('#xj-archive-purge');
    delete b.dataset.armed; b.textContent = '彻底清除';
    const r = await post('/archive/purge', { confirm: true });
    const am = $('#xj-archive-msg');
    am.textContent = r.ok
      ? `已清除 ${r.purged ?? 0} 条（物理删除）${r.snapshot ? `。底片已存 ${r.snapshot}/（恢复方式见指引页②）` : ''}`
      : `清除失败：${r.error ?? r.reason ?? ''}`;
    am.className = r.ok ? 'xj-status' : 'xj-warn'; // X4：成功=状态黄 / 失败=警告红
    await refreshArchive();
    if (r.ok) { delList.textContent = '（未检索）'; delList.classList.add('xj-placeholder'); delMsgClear(); } // F15-D30（P-8，FIX-D01/D06 复审修正）：delMsg 裸标识符会 ReferenceError（id 含连字符不进 window 命名访问）；清空仅限清除成功——失败时旧提示仍有效
  };
  refreshArchive();

  // §2.2 维测批：召回观测开关（2026-12-31 小主：改会话全局使能同款滑动开关；直接切换无二次确认——
  // 误触最多混几条轮块，可用性优先；状态文字随切换即变，失败回滚开关位置）
  const dbgBtn = $('#xj-debug-toggle');
  const dbgState = $('#xj-debug-state');
  const dbgFiles = $('#xj-debug-files');
  const refreshDebug = async () => {
    const r = await get('/debug/recall');
    if (!r.ok) { dbgBtn.checked = false; dbgBtn.disabled = true; dbgState.textContent = '　状态获取失败'; dbgState.className = 'xj-warn'; return; }
    dbgBtn.disabled = false;
    dbgBtn.checked = r.enabled === true;
    dbgState.textContent = r.enabled ? '　当前：记录中' : '　当前：未记录';
    dbgState.className = 'xj-status';
    // R11-15（小主）：观测期文件提示=目录绝对路径+换行列文件名
    const fs = r.files ?? [];
    dbgFiles.textContent = fs.length ? `已攒观测期文件：${r.logsDir ?? '（目录未知）'}\n` + fs.map((f) => f).join('\n') : '';
    // R11-15c（小主）：指标度量持久状态——从台账读最近一次报表，与巡检同款
    const mm = $('#xj-debug-metrics-msg');
    try {
      const o = await get('/overview');
      mm.textContent = '';
      if (o?.lastMetrics?.absPath) {
        mm.append(`最近度量：${o.lastMetrics.absPath}（${o.lastMetrics.rounds ?? '?'} 轮） `);
        mm.className = 'xj-status';
        mm.appendChild(copyBtn(o.lastMetrics.absPath));
      } else { mm.textContent = '最近度量：（尚未度量）'; mm.className = 'xj-placeholder'; }
    } catch { /* overview 失败不覆盖既有状态 */ }
  };
  dbgBtn.onchange = async () => {
    dbgBtn.disabled = true; // 切换中防连点
    try {
      const target = dbgBtn.checked;
      const cur = await get('/debug/recall');
      if (!cur.ok) { dbgState.textContent = `　⚠ 状态读取失败：${cur.error ?? ''}`; dbgState.className = 'xj-warn'; return; }
      const r = await post('/debug/recall', { enabled: target });
      if (!r.ok) {
        // W6B4：切换失败必须显眼（旧版写在度量消息区，小主根本看不到→以为没生效反复点）
        dbgState.textContent = `　⚠ 切换失败：${r.error ?? '未知原因'}`;
        dbgState.className = 'xj-warn';
        return;
      }
      // W6B4b：切换「成功」也核对服务端状态——若与请求不符（body 投影丢字段嫌疑）显眼报告回显
      if (r.enabled !== target) {
        dbgState.textContent = `　⚠ 状态不符：请求 ${target}，服务端读回 ${r.enabled}；收到 body：${JSON.stringify(r.received ?? null)}`;
        dbgState.className = 'xj-warn';
        return;
      }
      await refreshDebug();
    } catch (e) {
      dbgState.textContent = `　⚠ 切换异常：${e?.message ?? e}`; // W6B4a：任何漏网异常也显眼，绝不静默
      dbgState.className = 'xj-warn';
    } finally {
      dbgBtn.disabled = false;
    }
  };
  $('#xj-debug-metrics').onclick = async () => {
    const r = await post('/debug/metrics');
    const msg = $('#xj-debug-metrics-msg');
    msg.textContent = '';
    if (r.ok) {
      // R11-15c：持久状态由 refreshDebug 从台账渲染；这里只闪一次成功提示
      msg.append('报表已生成，已更新下方「最近度量」。');
      msg.className = 'xj-status'; // CR F2：同 F1——成功分支重置语义色，防上次失败红残留
    } else { msg.textContent = `度量失败：${r.error ?? ''}`; msg.className = 'xj-warn'; }
    await refreshDebug(); // R11-15c：持久行立即刷出新报表
  };
  refreshDebug();

  // ==================== 记录11 §5.3 会话管理矩阵（2026-12-30 小主 7 条修订）====================
  const CAPS = [['persona', '人格'], ['memory', '记忆'], ['heartbeat', '心跳'], ['emotion', '情绪']]; // 2026-12-30：心跳/情绪照常编辑保存（能力矩阵与插件是否上线无关）
  let capsData = null; // 服务端归一后的真值（每次保存后用响应重建，绝不留本地脏态）
  let capsLive = null; // 实况会话清单（GET 响应的 live：{available,workspaces:[{id,title,path,sessions}],ungrouped}）
  const capsMsg = $('#xj-caps-msg');
  let capsSaveSeq = 0; // C3-23：请求序号——只认最新一次响应
  const capsSave = async () => { // 编辑即保存（§5.3）：全量发回，以服务端归一真值重建
    if (!capsData) return; // C3-13：清单加载失败时 capsData 为 null，拒绝空写
    // 2026-12-30 真机反馈①：保存前用 live 快照真名刷新登记行 title（旧版写入的 sid 片段名就地正名，UI 与 config 同名）
    if (capsLive?.available) {
      const liveTitle = new Map(); // 裸 sid 与带前缀键都收录——登记行键两形态都能命中
      for (const s of [...(capsLive.workspaces ?? []).flatMap((w) => w.sessions ?? []), ...(capsLive.ungrouped ?? [])]) {
        if (typeof s?.id === 'string') { liveTitle.set(s.id, s.title); liveTitle.set(`session-${s.id}`, s.title); }
      }
      for (const w of Object.values(capsData.workspaces ?? {})) {
        for (const [k, row] of Object.entries(w.sessions ?? {})) {
          const t = liveTitle.get(k);
          if (typeof t === 'string' && t !== '') row.title = t;
        }
      }
    }
    const seq = ++capsSaveSeq;
    const r = await post('/session-caps', { sessionCaps: capsData });
    if (seq !== capsSaveSeq) return; // 已有更新的保存，丢弃旧响应（C3-23 竞态）
    if (r?.ok) { capsData = r.sessionCaps; renderCaps(); capsMsg.textContent = ''; } // C3-06：成功清残留警告
    else { capsMsg.textContent = `⚠ 保存失败：${r?.reason ?? r?.error ?? '未知原因'}`; capsMsg.className = 'xj-warn'; }
  };
  // 登记行（2026-12-30 反转）：登记制——global=false 时只有勾选的组合生效，未登记/未勾=不生效。
  // C3-01：历史「默认工作区」节点（旧版挂载登记写入）作为第三回落查——旧行在时矩阵才显示得出已勾状态
  // R11-6-D04：配置行键已由 normalizeSessionCaps 统一为裸 sid——匹配/写入两侧同用裸键。
  const bareSid = (sid) => String(sid ?? '').replace(/^session-/u, '');
  const liveSessionOf = (ws, sid) => {
    const k = bareSid(sid);
    const w = capsData.workspaces ?? {};
    return w[ws.title]?.sessions?.[k] ?? w[ws.path]?.sessions?.[k] ?? w['默认工作区']?.sessions?.[k] ?? null;
  };
  const capsCell = (on, disabled, onChange) => { // 矩阵格子：框选勾选框（2026-12-30 小主：全开关难看，改框选）
    const c = document.createElement('input');
    c.type = 'checkbox'; c.checked = on === true; c.disabled = disabled === true;
    c.style.cssText = 'width:15px;height:15px;accent-color:#4a9eda;cursor:pointer';
    c.onchange = onChange;
    return c;
  };
  const renderCaps = () => {
    const box = $('#xj-caps-matrix');
    const g = $('#xj-caps-global');
    g.checked = capsData.global === true;
    box.textContent = '';
    const locked = capsData.global === true; // 2026-12-30：全局生效打开=禁止编辑且不改动当前选项（保留勾选随时切换）
    if (!capsLive?.available) {
      const p = document.createElement('div');
      p.className = 'xj-placeholder';
      p.textContent = capsData.global === true
        ? '（无法枚举会话——宿主缺 sessionQuery 服务，升级宿主后可用；当前全局生效开着，不影响使用）'
        : '（无法枚举会话——宿主缺 sessionQuery 服务；⚠ 当前未开全局生效 → 所有会话均不生效，可打开上方开关恢复）'; // C3-05：fail-closed 陷阱提示
      box.appendChild(p);
      return;
    }
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;gap:10px;padding:4px 0;border-bottom:1px solid rgba(127,127,127,.3)';
    head.innerHTML = '<span style="flex:1;font-weight:bold">会话 / 工作区</span>' + CAPS.map(([, t]) => `<span style="width:52px;text-align:center">${t}</span>`).join('');
    box.appendChild(head);
    // 登记写入（会话级）：勾/取消都登记（登记制显式值）；会话取消时工作区行自动取消（单向联动③）
    const setSessionCap = (ws, sid, title, k, on) => {
      // C3-18/19 合并收敛：收集 sid 在所有工作区节点下的行（含历史「默认工作区」），any-true 合并后
      // 统一写到实况键下、删除其余节点同 sid 行——杜绝键漂移孤儿 true 行遮蔽用户的取消操作
      // R11-6-D04：写键统一裸 sid（服务端 normalizeSessionCaps 归一，双形态收敛一处）
      const key = bareSid(sid);
      const w = capsData.workspaces;
      const merged = { title };
      for (const node of Object.values(w)) {
        const row = node?.sessions?.[key];
        if (!row) continue;
        for (const [ck] of CAPS) if (row[ck] === true) merged[ck] = true;
        delete node.sessions[key];
      }
      if (Object.keys(w[ws.title]?.sessions ?? {}).length === 0 && w['默认工作区'] && Object.keys(w['默认工作区'].sessions).length === 0) {
        delete w['默认工作区']; // 旧行全部迁空后清掉历史节点（config 可读性，小主④）
      }
      const cfg = w[ws.title] ?? (w[ws.title] = { caps: {}, sessions: {} });
      cfg.sessions[key] = merged;
      merged[k] = on;
      if (!on) cfg.caps[k] = false; // 会话有一个取消 → 工作区自动取消
    };
    const capsRow = (ws, sessions) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:4px 0;font-weight:bold';
      const name = document.createElement('span');
      name.style.cssText = 'flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      const label = ws.title || ws.path;
      name.textContent = `📁 ${label}（${sessions.length} 个会话）`;
      row.appendChild(name);
      const cfgWs = capsData.workspaces[ws.title] ?? capsData.workspaces?.[ws.path] ?? null;
      for (const [k] of CAPS) {
        const cellWrap = document.createElement('span'); cellWrap.className = 'xj-caps-cell'; // cc-P3-2 列对齐
        if (sessions.length === 0) { cellWrap.appendChild(capsCell(false, true, () => {})); row.appendChild(cellWrap); continue; } // cc-P3-3：空区禁点
        // 工作区行显示=显式勾选状态 ws.caps[k]（联动规则⑦：会话取消拉低，会话勾回不抬高）
        cellWrap.appendChild(capsCell(cfgWs?.caps?.[k] === true, locked, (e) => {
          // 2026-12-30 真机反馈②（小主拍板新语义）：工作区取消=清空该功能项下面所有会话（旧行为「取消无操作回弹」废弃）
          if (e.target.checked !== true) {
            for (const s of sessions) setSessionCap(ws, s.id, s.title, k, false); // setSessionCap 内部做跨节点合并收敛+工作区行拉低
            capsSave();
            return;
          }
          const wsLabel = ws.title;
          const cfg = capsData.workspaces[wsLabel] ?? (capsData.workspaces[wsLabel] = { caps: {}, sessions: {} });
          cfg.caps[k] = true;
          for (const s of sessions) { // 工作区勾选 → 下面的会话自动勾选（单向联动）
            // R11-7-D01：走 setSessionCap 统一写路径（bareSid 归一+跨节点合并收敛）——直接写 s.id 会
            // 生成带前缀键与既有裸键行并存，POST 后服务端撞键塌并静默丢用户显式勾选（D04 反例）
            setSessionCap(ws, s.id, s.title, k, true);
          }
          capsSave();
        }));
        row.appendChild(cellWrap);
      }
      box.appendChild(row);
    };
    const sessionRow = (ws, s) => {
      const srow = document.createElement('div');
      srow.style.cssText = 'display:flex;align-items:center;gap:10px;padding:3px 0 3px 22px';
      const sname = document.createElement('span');
      sname.style.cssText = 'flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      sname.textContent = `└ ${s.title || s.id.slice(0, 12)}`; // 显示会话名（标题快照），悬停看 id
      sname.title = s.id;
      srow.appendChild(sname);
      for (const [k] of CAPS) {
        const cellWrap = document.createElement('span'); cellWrap.className = 'xj-caps-cell'; // cc-P3-2 列对齐
        cellWrap.appendChild(capsCell(liveSessionOf(ws, s.id)?.[k] === true, locked, (e) => {
          setSessionCap(ws, s.id, s.title, k, e.target.checked === true);
          capsSave();
        }));
        srow.appendChild(cellWrap);
      }
      box.appendChild(srow);
    };
    for (const ws of capsLive.workspaces ?? []) {
      const withWs = (ws.sessions ?? []).map((s) => ({ ...s, ws })); // 会话行要带回所属 ws（查登记用）
      if (withWs.length > 0) {
        capsRow(ws, withWs);
        for (const s of withWs) sessionRow(ws, s);
      }
    }
    // 未分组工作区不显示（2026-12-30 小主⑥）
  };
  $('#xj-caps-global').onchange = async (e) => {
    capsData.global = e.target.checked === true;
    await capsSave(); // 保存后 renderCaps 会按新总闸态刷新整块
  };
  const capsLoad = async () => {
    const r = await get('/session-caps');
    if (r?.ok) {
      capsData = r.sessionCaps;
      capsLive = clientLive() ?? r.live ?? null; // 2026-12-30 数据源对齐 dsh-xiaojing：客户端快照优先（byId 全量行表自带 title），服务端 live 兜底
      renderCaps(); capsMsg.textContent = '';
    }
    else { $('#xj-caps-matrix').textContent = `（加载失败：${r?.error ?? ''}）`; }
  };
  capsLoad();

  // 记录11 §4.4 强语义人格页（2026-12-28 双签定稿）：两半区统一锁定/编辑状态机+独立保存。
  // 半区状态机=locked（只读浏览）↔ edit（编辑/保存/取消）；refresh() 不碰半区内容（脏内容不丢）。
  // 服务端接口：GET /persona/source（零副作用快照）· POST /persona/save（乐观锁+写滚备份）
  // · POST /persona/reset（两下确认换回内置模板）。
  const pPage = {
    data: null, // GET 快照：{state, srcPath, head, top, bottom, baseHash, modified}
    halves: {}, // half → { mode:'locked'|'edit', loaded:'', ta:null, lenEl:null, resetBtn:null }
  };
  const HALF_META = [
    ['top', 'xj-persona-half-top', '上半区（用户写）'], // 2026-12-28 真机反馈③：标题按小主口径
    ['bottom', 'xj-persona-half-bottom', '下半区（小鯨写）'], // 2026-12-29 真机反馈②：与上半区命名对齐
  ];
  const pMsg = () => $('#xj-persona-page-msg');
  const pSetMsg = (text, cls) => { const m = pMsg(); m.textContent = text; m.className = cls ?? 'xj-status'; };
  // 字数行：本半区 X 字 ｜ 合计 Y/4000（§4.4 验收②；§4.6 起口径=剥离注释后的有效字）
  // CR-P3-06（W6B8）：pEffLen 与后端 stripForCard 同口径（store-l0.js:31-53 逻辑复刻，浏览器半侧无模块导入）——
  // 跨行注释/行内注释/# 标题/*/连续空格/空行/--- 分隔线全剥，前端显示=后端守卫权威值，不再有「显示超线却能存」偏差
  const pEffLen = (v) => {
    const lines = String(v).replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let inComment = false;
    for (let line of lines) {
      if (inComment) {
        const end = line.indexOf('-->');
        if (end === -1) continue;
        line = line.slice(end + 3);
        inComment = false;
      }
      for (;;) {
        const s = line.indexOf('<!--');
        if (s === -1) break;
        const e = line.indexOf('-->', s + 4);
        if (e === -1) { line = line.slice(0, s); inComment = true; break; }
        line = line.slice(0, s) + line.slice(e + 3);
      }
      line = line.replace(/^\s*#{1,6}\s+/, '').replace(/\*/g, '').replace(/ {2,}/g, ' ').trim();
      if (!line || /^-{3,}$/.test(line)) continue;
      out.push(line);
    }
    return out.join('\n').length;
  };
  // 2026-12-29 真机反馈④：字数只留半区（合计多余）；口径=每半区 2000
  const pUpdateLen = () => {
    for (const [half] of HALF_META) {
      const h = pPage.halves[half];
      if (h?.lenEl) h.lenEl.textContent = `字数统计：${pEffLen(h.ta.value)}/2000`; // 12-31 上机微调⑤文案（小主定）
    }
  };
  const pLoad = async () => {
    const r = await get('/persona/source');
    if (!r.ok) { $('#xj-persona-page-status').textContent = `状态读取失败：${r.error ?? ''}`; $('#xj-persona-page-status').className = 'xj-warn'; return; }
    pPage.data = r;
    renderPersonaPage();
  };
  const renderPersonaPage = () => {
    const d = pPage.data;
    const status = $('#xj-persona-page-status');
    const frozen = $('#xj-persona-page-frozen');
    status.textContent = ''; status.className = '';
    frozen.textContent = '';
    pSetMsg('', 'xj-status'); // 2026-12-29 真机反馈②：重载即清操作回执（保存/解冻提示不跨页签残留）
    // cc-R11-1（P1）：重建前抢救「编辑中/有未保存改动」的半区——保留其 DOM 与状态，
    // 只重灌非脏半区（锁定态用磁盘现值）；否则 pLoad 全量重建会静默吃掉另一区正在编辑的内容
    const preserved = {};
    for (const [half, h] of Object.entries(pPage.halves)) {
      if (h?.ta && h.ta.isConnected && (h.mode === 'edit' || h.ta.value !== h.loaded)) preserved[half] = h;
    }
    for (const [, boxId] of HALF_META) { if (!Object.values(preserved).some((h) => h.box === boxId)) { const b = $(`#${boxId}`); b.textContent = ''; } }
    pPage.halves = { ...preserved }; // CR-P2-01（W6B8）：非 ok 早退也保登记——否则 ok→bad→ok 一圈后 preserved 为空、编辑草稿被冲
    if (d.state !== 'ok') {
      // 状态矩阵（§4.4 定稿）：missing/empty=引导生成；truncated=引导回滚；bad=格式异常+两条自救路径
      //（补回两行标记；或清空文件→转为未初始化，生成按钮即回来——D03 防覆盖保护下 bad 态 UI 无生成出口）
      status.className = 'xj-warn';
      status.textContent = d.state === 'missing' || d.state === 'empty'
        ? `⚠ 人格源文件${d.state === 'missing' ? '缺失' : '为空'}——去常规页「生成人格」一键生成，或按指引页③手建文件。`
        : d.state === 'truncated'
          ? '⚠ 人格源文件被截空但存在历史指纹——请先用迁移页「回滚」救回内容，不要生成默认人格覆盖。'
          : `⚠ 人格源文件格式异常（分区标记缺失或顺序不对）：${d.srcPath ?? ''}——自救两条：① 在文件里补回「上半区开始/结束」「下半区开始/结束」四行标记；② 不想要现有内容就把文件清空（转为未初始化，常规页生成按钮即恢复）。`;
      if (d.srcPath && d.state === 'bad') status.appendChild(copyBtn(d.srcPath));
      return;
    }
    // modified：文件在插件外被改过（指纹对不上）——不拦浏览，保存前需解冻（§4.4 定稿④；沿用 armed 残留修复：提示恒显示）
    if (d.modified) {
      frozen.className = 'xj-status';
      frozen.textContent = '人格文件在插件外被改过——保存会被冻结保护拦下，先确认内容并解冻（见下方按钮或指引页①）。';
      const ub = document.createElement('button');
      ub.className = 'xj-unfreeze';
      const RESET = '确认内容完好？点此解冻';
      ub.onclick = async () => {
        if (!ub.dataset.armed) { ub.dataset.armed = '1'; ub.textContent = '⚠ 确认内容完好？再点一次确认解冻'; setTimeout(() => { delete ub.dataset.armed; ub.textContent = RESET; }, 6000); return; }
        delete ub.dataset.armed;
        const r2 = await post('/freeze/arm', { layer: 'l0' });
        pSetMsg(r2.ok ? '已解冻，下一次写入自动恢复；现在可以保存了' : `解冻失败：${r2.reason ?? r2.error ?? ''}`, r2.ok ? 'xj-status' : 'xj-warn');
        await Promise.all([refresh(), pLoad()]);
      };
      ub.textContent = RESET;
      frozen.appendChild(ub);
    }
    // CR-P2-02（W6B8）：单区超限存量预警——旧口径合法源升级后保存/恢复默认会被拒，且超限半区
    // 注入静默回退内置默认人格；编辑前就亮出，别让用户改半天点保存才吃闭门羹
    if (d.oversize) {
      status.className = 'xj-warn';
      status.textContent = `⚠ 单区超限（上半 ${d.oversize.top} 字／下半 ${d.oversize.bottom} 字，上限各 2000）——保存/恢复默认会被拒，超限半区注入用内置默认人格；请删减到 2000 字内（注释与格式不计入）。`;
    }
    for (const [half, boxId, title] of HALF_META) {
      const box = $(`#${boxId}`);
      if (preserved[half]) { pPage.halves[half] = preserved[half]; continue; } // cc-R11-1：编辑中半区原样保留（含其闭包按钮）
      const h = { mode: 'locked', loaded: String(d[half] ?? ''), ta: null, lenEl: null, box: boxId };
      pPage.halves[half] = h;
      const h5 = document.createElement('h5');
      h5.textContent = title;
      // 2026-12-28 真机反馈⑧：锁定/编辑状态挂标题行右侧，状态字体（12-31 微调⑤对调后小主复验改回原位）
      const stBadge = document.createElement('span');
      stBadge.className = 'xj-status'; stBadge.style.cssText = 'float:right';
      stBadge.textContent = '锁定';
      h5.appendChild(stBadge); h.badge = stBadge;
      box.appendChild(h5);
      const ta = document.createElement('textarea');
      ta.className = 'xj-p-half-ta'; ta.readOnly = true; ta.value = h.loaded; ta.spellcheck = false;
      ta.style.cssText = 'width:98%;min-height:154px;white-space:pre;background:transparent;color:#7fb3d5;border:1px solid rgba(127,127,127,.4);border-radius:6px;padding:6px;font-size:0.9em;line-height:1.6'; // 反馈⑦加高 2 行；2026-12-29 反馈①：内容用说明蓝（内联必中，与指引 xj-note 同色）
      ta.oninput = () => { pUpdateLen(); };
      box.appendChild(ta); h.ta = ta;
      // 2026-12-28 真机反馈⑤：字数统计与按钮同一行——字数靠左、按钮靠右；12-31 文案改「字数统计：」
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-top:4px';
      const lenEl = document.createElement('span'); lenEl.className = 'xj-status'; lenEl.style.color = '#7fb3d5'; row.appendChild(lenEl); h.lenEl = lenEl; // 2026-12-29 小主：字数=状态字号+说明蓝（保 xj-status 字号，仅换色）
      const btnRow = document.createElement('div'); row.appendChild(btnRow);
      box.appendChild(row);
      const editBtn = document.createElement('button');
      editBtn.textContent = '编辑'; // 2026-12-28 真机反馈④：初始文字此前漏设，按钮渲染为空白
      const cancelBtn = document.createElement('button'); cancelBtn.textContent = '取消'; cancelBtn.style.display = 'none'; cancelBtn.style.marginLeft = '6px';
      const resetBtn = document.createElement('button'); resetBtn.textContent = '恢复默认'; resetBtn.style.marginLeft = '6px';
      // 闭包不捕获 d 快照对象——baseHash 一律动态读 pPage.data（preserved 半区跨 pLoad 存活时，
      // 旧快照的 baseHash 已过期，读旧值会把乐观锁打歪：cc-R11-1 配套）
      const dCur = () => pPage.data;
      const setMode = (m) => {
        h.mode = m;
        const editing = m === 'edit';
        ta.readOnly = !editing;
        editBtn.textContent = editing ? '保存' : '编辑';
        cancelBtn.style.display = editing ? '' : 'none';
        resetBtn.style.display = editing ? 'none' : '';
        stBadge.textContent = editing ? '编辑' : '锁定'; // 反馈⑧：状态跟模式走
        if (!editing) ta.value = h.loaded; // 取消/保存成功回锁定：回灌已存内容
        pUpdateLen();
      };
      editBtn.onclick = async () => {
        if (h.mode === 'locked') { setMode('edit'); ta.focus(); return; }
        // edit 态 → 保存
        const content = ta.value;
        if (content === h.loaded) { pSetMsg('内容未修改，无需保存'); setMode('locked'); return; }
        editBtn.disabled = true;
        const r2 = await post('/persona/save', { half, content, baseHash: dCur().baseHash });
        editBtn.disabled = false;
        if (r2.ok || r2.unchanged) {
          h.loaded = content;
          setMode('locked');
          await pLoad(); // 重新快照（baseHash/modified 变化）——cc-R11-1：编辑中的另一区被 preserved，不丢内容
          pSetMsg('已保存（自动留底，迁移页可回滚）');
        } else if (r2.stale) {
          // cc-R11-7：stale 不再是死路——载入最新基线（保留编辑区），用户再点一次保存即显式确认覆盖
          await pLoad();
          pSetMsg(r2.reason ?? '文件在别处被改过，已载入最新基线；再点一次「保存」以你框里的内容为准', 'xj-warn');
        } else {
          pSetMsg(`保存失败：${friendlyWriteErr(r2.reason ?? r2.error ?? '')}`, 'xj-warn');
        }
      };
      cancelBtn.onclick = () => { ta.value = h.loaded; pSetMsg('已取消修改'); setMode('locked'); };
      resetBtn.onclick = async () => {
        if (resetBtn.dataset.armed !== '1') {
          resetBtn.dataset.armed = '1'; resetBtn.textContent = '⚠ 再点一次确认恢复默认';
          setTimeout(() => { delete resetBtn.dataset.armed; resetBtn.textContent = '恢复默认'; }, 6000);
          return;
        }
        delete resetBtn.dataset.armed; resetBtn.textContent = '恢复默认';
        const r2 = await post('/persona/reset', { half, confirm: true });
        if (r2.ok || r2.unchanged) { await pLoad(); pSetMsg('已恢复默认（旧内容已自动留底）'); }
        else pSetMsg(`恢复默认失败：${friendlyWriteErr(r2.reason ?? r2.error ?? '')}`, 'xj-warn');
      };
      btnRow.append(editBtn, cancelBtn, resetBtn);
      pUpdateLen();
    }
  };
  // F5 家族：关闭/刷新页面前有未保存改动时提示（浏览器原生 beforeunload，宿主不吞）
  // cc-R11-5（P2）：mount 可能随 React 重挂重复注册——只挂一次 + isConnected 兜底，防旧闭包持已卸载 textarea 永远报脏
  if (!window.__xjPersonaBeforeunload) {
    window.__xjPersonaBeforeunload = (ev) => {
      if (Object.values((window.__xjPersonaPage ?? {}).halves ?? {}).some((h) => h.ta?.isConnected && h.ta.value !== h.loaded)) { ev.preventDefault(); ev.returnValue = ''; }
    };
    window.addEventListener('beforeunload', window.__xjPersonaBeforeunload);
  }
  window.__xjPersonaPage = pPage;
  pLoad();
  refresh();
    }

    const inject = ['slots'];
    // 客户端快照源（2026-12-30 对齐 dsh-xiaojing）：sessions.list.getSnapshot().byId=全量会话行表
    // （2026-12-31 定谳：行 title=durable title=宿主首句截断投影——不是侧栏名；侧栏显示名=displayTitle，
    // 宿主 displayTitleOf 链=durable title → cwd basename → id，asar service.ts:649 实证）；
    // workspaces.list.getSnapshot()= {items:[{workspaceId,path,title,sessionIds}], archivedSessionIds}。
    // C4-01/07（cc CR C4 轮必改）：apply 只存 ctx 引用，clientLive 每次懒取软取口 (name,false)——
    // 服务未就绪时一次捕获会永久卡死在 undefined（整批静默失效），懒取则服务就绪后自然可用。
    let clientCtx = null;
    function clientLive() { // 客户端快照 → live 形状（与 /session-caps 服务端 live 同构）；不可用返回 null 走兜底
      try {
        const get = (n) => { try { return clientCtx?.get?.(n, false); } catch { return undefined; } }; // 软取口（index.js optionalService 同款）
        const byId = get('sessions')?.list?.getSnapshot?.()?.byId;
        const ws = get('workspaces')?.list?.getSnapshot?.();
        if (!byId || typeof byId !== 'object' || Array.isArray(byId) || !ws || !Array.isArray(ws.items)) return null;
        const archived = new Set((Array.isArray(ws.archivedSessionIds) ? ws.archivedSessionIds : []).map((x) => String(x ?? '').replace(/^session-/u, ''))); // R11-7-D13：归档名单归一（bareSid 同口径）——交叉形态不漏滤
        const isMatrixRow = (id) => { // C4-02：四条件统一谓词——archived/子会话/subagent/blank（两处共用防漏改）
          const r = byId[id];
          return typeof id === 'string' && !archived.has(id.replace(/^session-/u, '')) && r && !(r.parentSessionId ?? r.parentSession) && r.origin !== 'subagent' && r.blank !== true; // R11-7-D13：比对前归一
        };
        const rowOf = (id) => {
          const r = byId[id] ?? {};
          // 2026-12-31 真机 bug 定谳（切页后 config title 变首句截断）：快照行 title=durable title
          // （首句截断），侧栏真名=displayTitle——取显示名，title 仅作缺席兜底；空串不写 config（旧规）
          const t = typeof r.displayTitle === 'string' && r.displayTitle.trim() !== '' ? r.displayTitle.trim()
            : typeof r.title === 'string' && r.title.trim() !== '' ? r.title.trim() : '';
          return { id, title: t };
        };
        const used = new Set();
        const workspaces = [];
        for (const one of ws.items) {
          if (!one || typeof one.workspaceId !== 'string' || !Array.isArray(one.sessionIds)) continue;
          const members = one.sessionIds.filter((id) => isMatrixRow(id) && byId[id]);
          if (members.length === 0) continue;
          const path = typeof one.path === 'string' ? one.path : '';
          workspaces.push({
            id: one.workspaceId,
            title: typeof one.title === 'string' && one.title !== '' ? one.title : path.split(/[\\/]/).filter(Boolean).pop() || one.workspaceId,
            path,
            sessions: members.map(rowOf),
          });
          for (const m of members) used.add(m);
        }
        const ungrouped = Object.keys(byId).filter((id) => !used.has(id) && isMatrixRow(id)).map(rowOf);
        // C4-06 自洽守卫：有行却分不出组=形状不对（如 byId 是 Map 的退化形态），走服务端兜底
        if (Object.keys(byId).length > 0 && workspaces.length === 0 && ungrouped.length === 0) return null;
        return { available: true, workspaces, ungrouped };
      } catch { return null; } // 快照形状不对/服务缺失 → 服务端 live 兜底
    }
    function apply(ctx) {
      const slots = ctx.get('slots');
      if (slots === undefined) return;
      clientCtx = ctx; // C4-01：只存引用，懒取在 clientLive 内做
      slots.inject('settings.section', () =>
        slots.register(
          { name: 'settings.section', id: 'xiaojing-mem', order: 52, label: () => '小鯨记忆' },
          () => {
            const el = document.createElement('div');
            return React.createElement('div', { ref: (n) => { if (n && !n.dataset.mounted) { n.dataset.mounted = '1'; mount(n); } } });
          },
        ),
      );
    }

    return { inject, apply };
  },
});
