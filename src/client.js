// src/client.js —— F12 设置页前端（G3 装机形态：window.__ModuleLoader__.load 懒注册，照 fish-memory/官方模板；分区 docs/12 §4.2）
// 死规矩：无记忆列表展示页（V1 砍掉的三条之一）；导入界面带「融合不删除」说明。
window.__ModuleLoader__.load({
  id: 'dsh-xiaojing-mem',
  factory(require) {
    const React = require('react');
    const BASE = '/xiaojing-mem';
    const get = (p) => fetch(BASE + p, { cache: 'no-store' }).then((r) => r.json());
    const post = (p, body = {}) => fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());

    function mount(el) {
  el.innerHTML = `
  <div class="xj-settings">
    <h3>小鯨记忆</h3>

    <section id="xj-overview"><h4>总览</h4><div id="xj-overview-body">加载中…</div></section>

    <section id="xj-lint"><h4>Lint 巡检</h4>
      <button id="xj-lint-run">立即巡检</button>
      <div id="xj-lint-result"></div>
      <div id="xj-lint-last">最近报告：（未加载）<button id="xj-lint-open" disabled title="V1.5 接宿主能力后上线（hostdeps 盘点定案：DSH 宿主无 shell.openPath 类 API）">打开所在目录</button></div>
    </section>

    <section id="xj-persona"><h4>人设</h4>
      <button id="xj-persona-run">生成人设</button><span id="xj-persona-msg"></span>
    </section>

    <section id="xj-backup"><h4>备份（导出 / 导入）</h4>
      <div>勾选要导出的层（不勾=导出全部；台账不进包——导入后自动重建）：<label><input type="checkbox" class="xj-export-layer" value="l0" checked />L0 人设</label><label><input type="checkbox" class="xj-export-layer" value="l1" checked />L1 记忆</label><label><input type="checkbox" class="xj-export-layer" value="l2" />L2 日记</label><label><input type="checkbox" class="xj-export-layer" value="l3" />L3 旁听</label></div>
      <button id="xj-backup-export">导出所选层</button>
      <div>导入：检测到合法备份后可按层勾选恢复。<b>融合不删除</b>——导入只增不删，历史可回滚。</div>
      <input id="xj-import-dir" placeholder="备份包所在目录" />
      <div>勾选要恢复的层：
        <label><input type="checkbox" class="xj-layer" value="l0" checked />L0 人设</label>
        <label><input type="checkbox" class="xj-layer" value="l1" checked />L1 记忆</label>
        <label><input type="checkbox" class="xj-layer" value="l2" />L2 日记</label>
        <label><input type="checkbox" class="xj-layer" value="l3" />L3 旁听</label>
        <select id="xj-import-mode"><option value="merge">融合（仅 L1，只增不删）</option><option value="replace">覆盖恢复（整层还原，旧内容留底）</option></select>
      </div>
      <button id="xj-backup-import">导入（按层勾选，融合不删除）</button>
      <button id="xj-backup-rollback" title="所选层损坏时，回滚到最近一次完好备份">回滚所选层到最近完好备份</button>
      <div id="xj-backup-msg"></div>
    </section>

    <section id="xj-mem-del"><h4>删除记忆（检索 → 展示 → 确认删除）</h4>
<div>关键词检索候选，确认后软删（status=deleted 原地保留，隔离区页签可恢复）。<input id="xj-del-q" placeholder="记忆里的关键词" style="width:40%"><button id="xj-del-search">检索候选</button></div>
<div id="xj-del-list" style="max-height:260px;overflow-y:auto;border:1px solid #d0d7de;border-radius:6px;padding:6px">（未检索）</div>
<div id="xj-del-msg"></div>
</section>
<section id="xj-archive"><h4>隔离区（已删除记忆）</h4>
      <div>已删除的记忆原地保留在主库（status='deleted'），此处只是它们的过滤视图；可恢复回主库，也可彻底清除（<b>不可逆</b>，清除前自动 snapshot 留底）。</div>
      <div id="xj-archive-list" style="max-height:260px;overflow-y:auto;border:1px solid #d0d7de;border-radius:6px;padding:6px">（未加载）</div>
      <button id="xj-archive-refresh">刷新列表</button>
      <button id="xj-archive-purge">彻底清除全部已删除记忆</button>
      <div id="xj-archive-msg"></div>
    </section>

    <section id="xj-migrate"><h4>迁移（旧库导入）</h4>
      <input id="xj-legacy-dir" placeholder="旧库 ws_*.json 所在目录" />
      <button id="xj-legacy-inspect">先预检（不写入）</button>
      <button id="xj-legacy-run">确认导入</button>
      <pre id="xj-legacy-msg" style="white-space:pre-wrap"></pre>
    </section>

    <section id="xj-manual"><h4>操作说明（需要手动执行的操作）</h4>
      <div style="line-height:1.8">
        <b>① 解冻（某层写入被拒、总览显示「已冻结」时）</b><br />
        冻结 = 插件发现该层文件内容与上次写入的指纹对不上（可能被外部程序或手工改过），为防数据意外丢失先停下问人。<br />
        1. 先打开该层主文件确认内容完好：记忆库目录下 <code>l1_memory/l1.json</code>（L0 人设 = <code>l0_persona/persona.source.md</code>、L2 日记 = <code>l2_diary/main.md</code>、L3 旁听 = <code>l3_session/l3.json</code>）；<br />
        2. 内容确认无误后，手动删除同目录下对应的指纹文件 <code>*.sig</code>（如 <code>l1_memory/l1.sig</code>）——删除指纹 = 你确认「内容没问题」；<br />
        3. 重启插件服务（重启 DSH）后写入恢复：读取面立即放行，写入面要等重启清掉内存里的冻结态，之后的下一次写入成功时指纹会自动重新生成。<br />
        <b>注意</b>：若打开发现内容确实损坏（乱码/截断/无法阅读），<b>不要</b>删指纹——改用「备份」区的「回滚所选层到最近完好备份」，或等 Lint 巡检自动恢复。
        <hr />
        <b>② 清空隔离区后的还原操作（彻底清除后想找回）</b><br />
        「彻底清除」物理删除已删除记忆且不可逆；但执行前会自动把整层留底到记忆库目录下的 <code>snapshot/</code>（子目录名 <code>时间戳-purge-l1</code>，滚动保留最近 20 份）。<br />
        1. 打开 <code>snapshot/</code>，按时间戳找到清除前最近的那份 <code>*-purge-l1/</code>；<br />
        2. 把里面的 <code>l1.json</code> 覆盖回 <code>l1_memory/</code> 目录下的 <code>l1.json</code>（覆盖前插件服务最好已退出）；<br />
        3. 覆盖回的旧文件与指纹对不上会触发冻结保护——按上面 ① 的说明确认内容后删 <code>l1.sig</code> 即可解冻。<br />
        <b>注意</b>：<code>snapshot/</code> 滚动保留 20 份，销毁类动作会挤掉最老的留底；确认数据无恙后可自行清理旧快照腾空间。
      </div>
    </section>
  </div>`;

  const $ = (id) => el.querySelector(id);
  const refresh = async () => {
    const o = await get('/overview');
    const freezeTxt = o.freeze ? `⚠ 已冻结：${o.freeze.layer}（${o.freeze.reason}）` : '各层正常';
    const lintTxt = typeof o.daysSinceLint === 'number' ? `距上次巡检 ${o.daysSinceLint} 天` : o.daysSinceLint;
    $('#xj-overview-body').innerHTML =
      `L0 人设 ${o.layers.l0} ｜ L1 记忆 ${o.layers.l1}（水位：${o.waterline.level}） ｜ L2 日记 ${o.layers.l2} ｜ L3 旁听 ${o.layers.l3}<br>${lintTxt} ｜ ${freezeTxt}`;
    $('#xj-lint-last').innerHTML = `最近报告：${o.lastReport ?? '（从未巡检）'} <button id="xj-lint-open" disabled title="V1.5 接宿主能力后上线">打开所在目录</button>`;
// xj-lint-open：V1 禁用（hostdeps 盘点定案——宿主无 openPath 能力，V1.5 再接）；不绑 onclick
  };

  $('#xj-lint-run').onclick = async () => { $('#xj-lint-result').textContent = (await post('/lint')).report ?? ''; await refresh(); };
  $('#xj-persona-run').onclick = async () => { $('#xj-persona-msg').textContent = (await post('/persona/generate')).message; };
  $('#xj-backup-export').onclick = async () => {
    const layers = [...document.querySelectorAll('.xj-export-layer:checked')].map((c) => c.value); // F15-D30（P-10）：按层导出
    const r = await post('/backup/export', { outDir: $('#xj-import-dir').value, layers });
    $('#xj-backup-msg').textContent = r.ok ? `导出完成（${layers.join('/')}）` : '导出失败'; // F15-D30（FIX-D02 复审修正）：r.layers 是 layerCounts 对象（无 .join），用本地勾选数组
  };
  const pickedLayers = () => [...el.querySelectorAll('.xj-layer:checked')].map((c) => c.value);
  $('#xj-backup-import').onclick = async () => {
    const layers = pickedLayers();
    if (layers.length === 0) { $('#xj-backup-msg').textContent = '请至少勾选一层'; return; }
    const mode = $('#xj-import-mode').value;
    if (mode === 'merge' && (layers.includes('l0') || layers.includes('l2') || layers.includes('l3'))) { $('#xj-backup-msg').textContent = '融合模式仅支持 L1（文档层请用覆盖恢复）'; return; }
    if (mode === 'replace') {
      // F15-D25：二次点击确认取代 window.confirm（D06 家族）
      const b = $('#xj-backup-import');
      if (!b.dataset.armed) {
        b.dataset.armed = '1';
        b.textContent = '⚠ 再点一次确认覆盖恢复';
        setTimeout(() => { delete b.dataset.armed; b.textContent = '导入（按层勾选，融合不删除）'; }, 6000);
        return;
      }
      delete b.dataset.armed; b.textContent = '导入（按层勾选，融合不删除）';
    }
    const r = await post('/backup/import', { dir: $('#xj-import-dir').value, layers, mode });
    $('#xj-backup-msg').textContent = r.ok ? '导入完成' : ('导入失败：' + (r.reason ?? r.error ?? ''));
    await refresh();
  };
  // F15-D25（BK-D07）：模式切换即解除覆盖确认臂——arm 状态只对 replace 有意义，残留会让文案与实际动作错位
  $('#xj-import-mode').onchange = () => {
    const b = $('#xj-backup-import');
    if (b.dataset.armed) { delete b.dataset.armed; b.textContent = '导入（按层勾选，融合不删除）'; }
  };
  // F14-R1-D14：回滚按钮（二次确认；逐层恢复到最近完好备份）
  $('#xj-backup-rollback').onclick = async () => {
    const layers = pickedLayers();
    if (layers.length === 0) { $('#xj-backup-msg').textContent = '请至少勾选一层'; return; }
    const rb = $('#xj-backup-rollback'); // F15-D25（D06 家族清零）：二次点击确认取代 window.confirm
    if (!rb.dataset.armed) { rb.dataset.armed = '1'; rb.textContent = '⚠ 再点一次确认回滚'; setTimeout(() => { delete rb.dataset.armed; rb.textContent = '回滚所选层到最近完好备份'; }, 6000); return; }
    delete rb.dataset.armed; rb.textContent = '回滚所选层到最近完好备份';
    const rs = [];
    for (const l of layers) { const r = await post('/backup/rollback', { layer: l }); rs.push(l + ':' + (r.ok ? '已回滚' : '无可用备份')); }
    $('#xj-backup-msg').textContent = '回滚结果——' + rs.join('，');
    await refresh();
  };
  $('#xj-legacy-inspect').onclick = async () => { // F14-R1-D15：先预检展示清单，再确认导入
    const r = await post('/legacy/inspect', { dir: $('#xj-legacy-dir').value });
    $('#xj-legacy-msg').textContent = (r.found ?? []).length
      ? '预检（未写入）——发现旧库文件：\n' + r.found.map((f) => `▪ ${f.文件}（${f.模式}）${f.条数} 条，${f.时间范围?.[0] ?? '?'} ~ ${f.时间范围?.[1] ?? '?'}`).join('\n') + '\n确认无误后再点「确认导入」。'
      : '未发现旧库文件（ws_*.json / session_*.json）';
  };
  $('#xj-legacy-run').onclick = async () => {
    if (!window.confirm('确认导入旧库？将按清单逐条并入现有记忆库（只增不删）。')) return;
    const r = await post('/legacy/import', { dir: $('#xj-legacy-dir').value });
    $('#xj-legacy-msg').textContent = r.ok ? ('迁移完成' + (r.count != null ? ('（并入 ' + r.count + ' 条）') : '')) : '迁移失败：未找到旧库文件';
    await refresh();
  };

  // F15-D08：删除记忆三步（检索候选 → 展示 → 逐条二次点击确认删除）
  const delList = $('#xj-del-list');
  $('#xj-del-search').onclick = async () => {
    const q = $('#xj-del-q').value.trim();
    if (!q) { delList.textContent = '（未检索）'; $('#xj-del-msg').textContent = ''; return; } // P-18：空关键词=清空候选列表
    const r = await post('/memory/search', { q });
    if (!r.ok || !(r.hits ?? []).length) { delList.textContent = r.ok ? '（没有命中）' : String(r.reason); return; }
    delList.innerHTML = '';
    for (const h of r.hits) {
      const row = document.createElement('div');
      const btn = document.createElement('button');
      btn.textContent = '删除';
      btn.onclick = async () => {
        if (btn.dataset.arm !== '1') { btn.dataset.arm = '1'; btn.textContent = '⚠ 再点一次确认删除'; return; }
        // reason='manual'：枚举见 docs/12 §5.2；人读文案由界面渲染
        const rr = await post('/memory/delete', { id: h.id, reason: 'manual' });
        $('#xj-del-msg').textContent = rr.ok ? `已删除（软删保留，隔离区视图可恢复）：${h.text}` : `删除失败：${rr.reason ?? ''}`;
        btn.textContent = '已删除';
        await refreshArchive();
      };
      row.textContent = `${h.text}${h.importance === 1 ? '（重要）' : ''}　·　${String(h.recordedAt ?? '').slice(0, 10)}`; // F15-D30（P-6）：候选带录入日期
      row.appendChild(btn);
      delList.appendChild(row);
    }
  };
  // P4/L-02：隔离区页签（浏览 / 恢复 / 彻底清除二次确认——window.confirm 是浏览器的确认弹层）
  const refreshArchive = async () => {
    const a = await get('/archive');
    const list = $('#xj-archive-list');
    list.textContent = '';
    if (!(a.items ?? []).length) { list.textContent = '（空——没有已删除待恢复的原文）'; }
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
        $('#xj-archive-msg').textContent = r.ok ? '已恢复回主库' : `恢复失败：${r.reason ?? ''}`;
        await refreshArchive();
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
    setTimeout(() => { delete b.dataset.armed; b.textContent = '彻底清除全部已删除记忆'; }, 6000);
    return false;
  };
  $('#xj-archive-purge').onclick = async () => {
    if (!armPurge()) return; // 二次点击确认（批复④：彻底清除必须显式两步）
    const b = $('#xj-archive-purge');
    delete b.dataset.armed; b.textContent = '彻底清除全部已删除记忆';
    const r = await post('/archive/purge', { confirm: true });
    $('#xj-archive-msg').textContent = r.ok
      ? `已清除 ${r.purged ?? 0} 条（物理删除）${r.snapshot ? `。底片已存 ${r.snapshot}/（恢复方式见灰度手册运维章）` : ''}`
      : `清除失败：${r.error ?? r.reason ?? ''}`;
    await refreshArchive();
    if (r.ok) { delList.textContent = '（未检索）'; $('#xj-del-msg').textContent = ''; } // F15-D30（P-8，FIX-D01/D06 复审修正）：delMsg 裸标识符会 ReferenceError（id 含连字符不进 window 命名访问）；清空仅限清除成功——失败时旧提示仍有效
  };
  refreshArchive();
  refresh();
    }

    const inject = ['slots'];
    function apply(ctx) {
      const slots = ctx.get('slots');
      if (slots === undefined) return;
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
