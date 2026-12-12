// src/client.js —— F12 设置页前端（照 fish-memory client.js 骨架；分区 docs/12 §4.2）
// 死规矩：无记忆列表展示页（V1 砍掉的三条之一）；导入界面带「融合不删除」说明。
const BASE = '/xiaojing-mem';
const get = (p) => fetch(BASE + p).then((r) => r.json());
const post = (p, body = {}) => fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());

export function mount(el) {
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
      <button id="xj-backup-export">导出全部（L0~L3 单包）</button>
      <div>导入：检测到合法备份后可按层勾选恢复。<b>融合不删除</b>——导入只增不删，历史可回滚。</div>
      <input id="xj-import-dir" placeholder="备份包所在目录" />
      <button id="xj-backup-import">导入（按层勾选，融合不删除）</button>
      <div id="xj-backup-msg"></div>
    </section>

    <section id="xj-archive"><h4>隔离区（删除记忆的冷宫）</h4>
      <div>已删除的记忆原文按月存放在隔离区；可恢复回主库，也可彻底清除（<b>不可逆</b>，需二次确认）。</div>
      <div id="xj-archive-list">（未加载）</div>
      <button id="xj-archive-refresh">刷新列表</button>
      <button id="xj-archive-purge">彻底清空隔离区</button>
      <div id="xj-archive-msg"></div>
    </section>

    <section id="xj-migrate"><h4>迁移（旧库导入）</h4>
      <input id="xj-legacy-dir" placeholder="旧库 ws_*.json 所在目录" />
      <button id="xj-legacy-run">导入旧库</button>
      <div id="xj-legacy-msg"></div>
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
  $('#xj-backup-export').onclick = async () => { $('#xj-backup-msg').textContent = (await post('/backup/export', { outDir: $('#xj-import-dir').value })).ok ? '导出完成' : '导出失败'; };
  $('#xj-backup-import').onclick = async () => { $('#xj-backup-msg').textContent = (await post('/backup/import', { dir: $('#xj-import-dir').value, layers: ['l1'], mode: 'merge' })).ok ? '导入完成（融合不删除）' : '导入失败'; await refresh(); };
  $('#xj-legacy-run').onclick = async () => { $('#xj-legacy-msg').textContent = (await post('/legacy/import', { dir: $('#xj-legacy-dir').value })).ok ? '迁移完成' : '迁移失败：未找到旧库文件'; };

  // P4/L-02：隔离区页签（浏览 / 恢复 / 彻底清除二次确认——window.confirm 是浏览器的确认弹层）
  const refreshArchive = async () => {
    const a = await get('/archive');
    $('#xj-archive-list').innerHTML = (a.items ?? []).length
      ? (a.items ?? []).map((it) => `<div>▪ ${it.deletedAt?.slice(0, 10) ?? '?'} 删除（${it.reason ?? ''}）：${it.text ?? ''} <button data-id="${it.id}" class="xj-restore">恢复</button></div>`).join('')
      : '（空——没有已删除待恢复的原文）';
    for (const b of el.querySelectorAll('.xj-restore')) {
      b.onclick = async () => {
        const r = await post('/archive/restore', { id: b.dataset.id });
        $('#xj-archive-msg').textContent = r.ok ? '已恢复回主库' : `恢复失败：${r.reason ?? ''}`;
        await refreshArchive();
      };
    }
  };
  $('#xj-archive-refresh').onclick = refreshArchive;
  $('#xj-archive-purge').onclick = async () => {
    if (!window.confirm('确定彻底清空隔离区？所有已删除记忆的原文将不可恢复。')) return; // 二次确认（批复④）
    const r = await post('/archive/purge', { confirm: true });
    $('#xj-archive-msg').textContent = r.ok ? `已清空（移除 ${r.removed ?? 0} 个月卷）` : `清除失败：${r.error ?? r.reason ?? ''}`;
    await refreshArchive();
  };
  refreshArchive();
  refresh();
}
