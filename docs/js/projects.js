import { api, fmtT, esc } from './api.js';

let TAB = 'proj';
const LP = { days: 180, owner: 'all', scope: 'all', who: null };
const PST = { draft: ['草稿', ''], active: ['進行中', 't'], at_risk: ['有風險', 'r'], done: ['已完成', 'g'], bau: ['轉常態', 'b'] };
const TST = { todo: '待辦', doing: '進行中', review: '待審核', done: '完成', overdue: '逾期' };
const COLS = ['todo', 'doing', 'review', 'done'];
const AK = { vehicle_move: '車輛調度', exception_close: '異常結案', task_review: '任務審核', agent_action: 'AI 助理動作' };
const today = () => new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10);  // 台灣日期
const isOver = t => t.status !== 'done' && t.due_date && t.due_date < today();
const badge = ([t, c]) => `<span class="badge ${c}">${t}</span>`;

export async function render(ui) {
  ui.head('專案管理平台', '會議行動項目 → 任務 → 審核，主管不用再追進度');
  const a = ui.actions('<button class="btn" id="mt">📝 從會議紀錄產生任務</button><button class="btn pri" id="np">＋ 新專案</button>');
  const v = ui.view(`<div class="kpis" id="kp"></div>
    <div class="tabs"><button data-t="proj">專案</button><button data-t="board">任務看板</button><button data-t="load">同仁負荷與 KPI</button><button data-t="appr">等你核准 <span id="apn" class="badge r" style="margin-left:4px"></span></button></div><div id="pane"></div>`);
  v.querySelector('.tabs').onclick = e => { const t = e.target.closest('button')?.dataset.t; if (t) { TAB = t; load(); } };
  { const qt = new URLSearchParams(location.hash.split('?')[1] || '').get('tab'); if (['appr', 'load', 'board', 'proj'].includes(qt)) TAB = qt; }
  let D = {};
  a.querySelector('#np').onclick = () => newProject();
  a.querySelector('#mt').onclick = () => meetingNotes();

  async function load() {
    v.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === TAB));
    const [projects, tasks, approvals] = await Promise.all([
      api.get('projects', 'select=*&order=due_date'),
      api.get('tasks', 'select=*&order=due_date'),
      api.get('approvals', 'select=*&order=created_at.desc&limit=100'),
    ]);
    const pmset = await api.get('pm_settings', 'select=*&order=sort').catch(() => null);
    D = { projects, tasks, approvals, pmset, pending: approvals.filter(x => x.status === 'pending') };
    const open = tasks.filter(t => t.status !== 'done');
    v.querySelector('#apn').textContent = D.pending.length || '';
    v.querySelector('#kp').innerHTML = `
      <div class="kpi"><span>進行中專案</span><b>${projects.filter(p => ['active', 'at_risk'].includes(p.status)).length}</b></div>
      <div class="kpi"><span>未完成任務</span><b>${open.length}</b></div>
      <div class="kpi"><span>🔴 逾期任務</span><b style="color:var(--r)">${tasks.filter(isOver).length}</b></div>
      <div class="kpi"><span>本週到期</span><b style="color:var(--y)">${open.filter(t => t.due_date && t.due_date >= today() && (new Date(t.due_date) - new Date(today())) / 864e5 <= 7).length}</b></div>
      <div class="kpi"><span>⏳ 等你核准</span><b style="color:var(--y)">${D.pending.length}</b></div>`;
    const pane = v.querySelector('#pane');
    ({ proj: projPane, board: boardPane, appr: apprPane, load: loadPane })[TAB](pane);
  }

  function projPane(pane) {
    pane.innerHTML = `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr))">${D.projects.map(p => {
      const ts = D.tasks.filter(t => t.project_id === p.id), done = ts.filter(t => t.status === 'done').length, over = ts.filter(isOver).length;
      const pct = ts.length ? Math.round(done / ts.length * 100) : 0, days = p.due_date ? Math.round((new Date(p.due_date) - new Date(today())) / 864e5) : null;
      return `<div class="card pickcard" data-p="${p.id}" style="cursor:pointer">
        <div class="row"><b style="font-size:15px">${esc(p.name)}</b><span style="margin-left:auto">${badge(over && p.status === 'active' ? PST.at_risk : PST[p.status] || [p.status, ''])}</span></div>
        <div class="mut" style="font-size:12px">${esc(p.owner || '')}・目標：${esc(p.goal || '')}</div>
        <div style="height:8px;background:#eef0f4;border-radius:6px;margin-top:6px"><div style="height:100%;width:${pct}%;background:var(--teal);border-radius:6px"></div></div>
        <div class="row" style="font-size:12px"><span>${done}/${ts.length} 任務・${pct}%</span>${over ? `<span class="badge r">逾期 ${over}</span>` : ''}<span class="mut" style="margin-left:auto">${days === null ? '' : days < 0 ? `已過期 ${-days} 天` : `剩 ${days} 天`}</span></div>
        <div class="mut" style="font-size:12px">交付物：${esc(p.expected_deliverable || '—')}</div></div>`; }).join('')}</div>`;
    pane.onclick = e => { const c = e.target.closest('[data-p]'); if (c) projDetail(D.projects.find(p => p.id === c.dataset.p)); };
  }

  function projDetail(p) {
    const ts = D.tasks.filter(t => t.project_id === p.id);
    const d = ui.drawer(p.name, badge(PST[p.status] || [p.status, '']), `
      <div class="grid" style="grid-template-columns:1fr 1fr;font-size:13px"><div><span class="mut">負責</span><br>${esc(p.owner || '')}</div><div><span class="mut">期限</span><br>${p.start_date || ''} ～ ${p.due_date || ''}</div>
      <div style="grid-column:1/-1"><span class="mut">目標</span><br>${esc(p.goal || '')}</div><div style="grid-column:1/-1"><span class="mut">預期交付物（結案依據）</span><br>${esc(p.expected_deliverable || '')}</div></div>
      <div class="sec">任務</div>
      <table class="t">${ts.map(t => `<tr><td>${esc(t.title)}<br><span class="mut" style="font-size:12px">${esc(t.assignee || '')}・交付：${esc(t.deliverable || '—')}</span></td><td class="mono">${t.due_date || ''}</td><td>${badge(isOver(t) ? ['逾期', 'r'] : [TST[t.status], t.status === 'done' ? 'g' : t.status === 'review' ? 'y' : ''])}</td></tr>`).join('') || '<tr><td class="mut">尚無任務</td></tr>'}</table>
      <div class="sec">新增任務</div>
      <div class="grid" style="grid-template-columns:2fr 1fr 1fr"><input id="tt" placeholder="任務名稱"><input id="ta" placeholder="負責人"><input id="td" type="date"></div>
      <input id="tdl" placeholder="交付物（完成時要交出什麼）" style="width:100%;margin-top:8px">`,
      `<select id="ps">${Object.entries(PST).map(([k, [t]]) => `<option value="${k}" ${k === p.status ? 'selected' : ''}>${t}</option>`).join('')}</select><button class="btn" id="sv">更新狀態</button><button class="btn pri" id="add">新增任務</button>`);
    d.querySelector('#add').onclick = async () => { const title = d.querySelector('#tt').value.trim(); if (!title) return ui.toast('請輸入任務名稱', true);
      await ui.guard(() => api.insert('tasks', [{ project_id: p.id, title, assignee: d.querySelector('#ta').value || null, reviewer: '組長', due_date: d.querySelector('#td').value || null, deliverable: d.querySelector('#tdl').value || null, status: 'todo', source: '手動新增' }]), '已新增任務'); await load(); projDetail(D.projects.find(x => x.id === p.id)); };
    d.querySelector('#sv').onclick = async () => { const ns = d.querySelector('#ps').value; await ui.guard(() => api.update('projects', `id=eq.${p.id}`, { status: ns, completed_at: ns === 'done' ? (p.completed_at || today()) : null }), '專案狀態已更新'); ui.closeDrawer(); load(); };
  }

  function boardPane(pane) {
    const col = s => D.tasks.filter(t => (s === 'todo' ? ['todo', 'overdue'].includes(t.status) : t.status === s));
    const pn = Object.fromEntries(D.projects.map(p => [p.id, p.name]));
    pane.innerHTML = `<p class="mut" style="margin-bottom:10px;font-size:12px">點任務往下一步推進；送審的任務會進「等你核准」，由上一層主管核准後才算完成（組員→組長→部門主管→GM）。</p>
      <div class="grid" style="grid-template-columns:repeat(4,minmax(200px,1fr));overflow:auto">${COLS.map(s => `<div style="background:#eceef2;border-radius:12px;padding:10px;min-height:300px">
      <b style="font-size:13px">${TST[s]} <span class="mut">${col(s).length}</span></b>
      ${col(s).map(t => `<div class="pickcard" data-t="${t.id}" style="margin-top:8px;${isOver(t) ? 'border-color:var(--r)' : ''}"><div style="font-size:13px">${esc(t.title)}</div>
        <div class="mut" style="font-size:11px">${esc(pn[t.project_id] || '')}</div>
        <div class="row" style="font-size:11px"><span>${esc(t.assignee || '')}</span><span class="mono ${isOver(t) ? '' : 'mut'}" style="margin-left:auto;${isOver(t) ? 'color:var(--r)' : ''}">${t.due_date ? t.due_date.slice(5) : ''}${isOver(t) ? ' 逾期' : ''}</span></div></div>`).join('')}</div>`).join('')}</div>`;
    pane.onclick = e => { const c = e.target.closest('[data-t]'); if (c) taskMove(D.tasks.find(t => t.id === c.dataset.t)); };
  }

  function taskMove(t) {
    const next = { todo: 'doing', overdue: 'doing', doing: 'review' }[t.status];
    const d = ui.drawer(t.title, badge(isOver(t) ? ['逾期', 'r'] : [TST[t.status], '']), `
      <div style="font-size:13px;line-height:1.8"><span class="mut">負責人</span> ${esc(t.assignee || '—')}<br><span class="mut">審核人</span> ${esc(t.reviewer || '—')}<br><span class="mut">期限</span> ${t.due_date || '—'}<br><span class="mut">交付物</span> ${esc(t.deliverable || '—')}<br><span class="mut">來源</span> ${esc(t.source || '—')}</div>`,
      next ? `<button class="btn pri" id="mv">${next === 'doing' ? '開始進行' : '完成，送審'}</button>` : t.status === 'review' ? '<span class="mut">等待審核中</span>' : '');
    d.querySelector('#mv')?.addEventListener('click', async () => {
      await ui.guard(async () => {
        await api.update('tasks', `id=eq.${t.id}`, { status: next });
        if (next === 'review') await api.insert('approvals', [{ kind: 'task_review', ref_id: t.id, title: `${t.title} → 送審`, requested_by: t.assignee || '組員' }]);
      }, next === 'review' ? `已送 ${t.reviewer || '主管'} 審核` : '已開始'); ui.closeDrawer(); load();
    });
  }

  function apprPane(pane) {
    const done = D.approvals.filter(x => x.status !== 'pending').slice(0, 10);
    pane.innerHTML = (D.pending.length ? D.pending.map(x => `<div class="card row" style="margin-bottom:8px"><span class="badge t">${AK[x.kind] || x.kind}</span><div style="flex:1"><b>${esc(x.title)}</b><div class="mut" style="font-size:12px">${esc(x.requested_by || '')}・${fmtT(x.created_at)}</div></div>
      <button class="btn" data-r="${x.id}">退回</button><button class="btn pri" data-a="${x.id}">核准</button></div>`).join('') : '<div class="card empty">都處理完了 ✓</div>') +
      (done.length ? `<div class="sec">最近處理</div><table class="t">${done.map(x => `<tr><td>${AK[x.kind] || x.kind}</td><td>${esc(x.title)}</td><td>${badge(x.status === 'approved' ? ['已核准', 'g'] : ['已退回', 'r'])}</td><td class="mono mut">${fmtT(x.decided_at)}</td></tr>`).join('')}</table>` : '');
    pane.onclick = async e => {
      const id = e.target.dataset?.a || e.target.dataset?.r; if (!id) return; const ok = !!e.target.dataset.a, x = D.pending.find(y => y.id === id);
      await ui.guard(async () => {
        await api.update('approvals', `id=eq.${id}`, { status: ok ? 'approved' : 'rejected', decided_by: '主管', decided_at: new Date().toISOString() });
        if (x.kind === 'task_review' && x.ref_id) await api.update('tasks', `id=eq.${x.ref_id}`, ok ? { status: 'done', done_at: new Date().toISOString() } : { status: 'doing' });
        if (x.kind === 'exception_close' && x.ref_id) await api.update('exceptions', `id=eq.${x.ref_id}`, ok ? { status: 'closed', closed_at: new Date().toISOString() } : { status: 'handling' });
      }, ok ? '已核准' : '已退回'); load();
    };
  }

  function newProject() {
    const d = ui.drawer('新專案', '', `<div class="grid">
      <label class="f">專案名稱<input id="n"></label><label class="f">專案負責人<input id="o" placeholder="例：林雅婷"></label>
      <label class="f">目標（可衡量）<input id="g" placeholder="例：缺車通報下降 30%"></label>
      <label class="f">預期交付物（結案時對照）<input id="dl" placeholder="例：看板＋SOP"></label>
      <div class="row"><label class="f" style="flex:1">開始<input type="date" id="s" value="${today()}"></label><label class="f" style="flex:1">期限<input type="date" id="e"></label></div></div>`,
      '<button class="btn pri" id="ok">建立</button>');
    d.querySelector('#ok').onclick = async () => { const name = d.querySelector('#n').value.trim(); if (!name) return ui.toast('請輸入專案名稱', true);
      await ui.guard(() => api.insert('projects', [{ name, owner: d.querySelector('#o').value, dept: '運輸部', goal: d.querySelector('#g').value, expected_deliverable: d.querySelector('#dl').value, start_date: d.querySelector('#s').value || null, due_date: d.querySelector('#e').value || null, status: 'active' }]), '專案已建立'); ui.closeDrawer(); load(); };
  }

  function meetingNotes() {
    const d = ui.drawer('從會議紀錄產生任務', '', `
      <p class="mut" style="font-size:12px;margin-bottom:8px">一行一個行動項目，格式：<b>任務／負責人／期限(MM/DD)</b>（用全形「／」或「|」分隔）。正式版可接 AI 直接讀整份會議紀錄。</p>
      <label class="f">放進哪個專案<select id="p">${D.projects.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
      <textarea id="tx" rows="8" style="width:100%;margin-top:10px">整理 H1 倉 10 月缺車明細／組員A／11/12
與供應商確認晶圓廠排隊時間／組員B／11/15
試行同廠併單規則一週／組員C／11/20</textarea><div id="pv" style="margin-top:10px"></div>`, '<button class="btn pri" id="ok">建立任務</button>');
    const parse = () => d.querySelector('#tx').value.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const [title, who, due] = (/[／|｜]/.test(l) ? l.split(/[／|｜]/) : l.split(/\s+\/\s+/)).map(s => s?.trim());
      let date = null; if (due) { const m = due.match(/(\d{1,2})[\/\-.](\d{1,2})/); if (m) { const y = new Date().getFullYear(); date = `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; } }
      return { title, assignee: who || null, due_date: date }; }).filter(x => x.title);
    const pv = () => { d.querySelector('#pv').innerHTML = `<table class="t">${parse().map(x => `<tr><td>${esc(x.title)}</td><td>${esc(x.assignee || '—')}</td><td class="mono">${x.due_date || '—'}</td></tr>`).join('')}</table>`; };
    d.querySelector('#tx').oninput = pv; pv();
    d.querySelector('#ok').onclick = async () => { const items = parse(); if (!items.length) return;
      await ui.guard(() => api.insert('tasks', items.map(x => ({ ...x, project_id: d.querySelector('#p').value, reviewer: '組長', status: 'todo', source: '會議 ' + today() }))), `已建立 ${items.length} 個任務`); ui.closeDrawer(); TAB = 'board'; load(); };
  }

  // ---------- 同仁負荷與 KPI（考核用：延遲完成列入考核） ----------
  function pmCfg() {
    const def = { max_projects: 3, max_tasks: 12, max_share: 20, grace_days: 0 };
    (D.pmset || []).forEach(r => { def[r.key] = +r.value; });
    return def;
  }
  const dd = (a, b) => Math.round((new Date(String(a).slice(0, 10)) - new Date(String(b).slice(0, 10))) / 864e5);
  const pct = (a, b) => (b ? Math.round(a / b * 1000) / 10 : null);
  const pctTxt = v => (v === null ? '<span class="mut">—</span>' : `${v}%`);
  const rateColor = v => (v === null ? '' : v >= 90 ? 'color:var(--g)' : v >= 75 ? 'color:var(--y)' : 'color:var(--r)');

  function scoped() {
    const P = LP.scope === 'open' ? D.projects.filter(p => p.status !== 'done') : D.projects;
    const ids = new Set(P.map(p => p.id));
    return { P, T: D.tasks.filter(t => ids.has(t.project_id)) };
  }

  function people() {
    const { P, T: TK } = scoped();
    const C = pmCfg(), T = today(), from = LP.days ? new Date(Date.now() - LP.days * 864e5).toISOString().slice(0, 10) : '0000';
    const names = [...new Set([...P.map(p => p.owner), ...TK.map(t => t.assignee)].filter(Boolean))];
    const openAll = TK.filter(t => t.status !== 'done').length || 1;
    const lateOf = (done, due) => done && due && dd(done, due) > C.grace_days;
    const rows = names.map(n => {
      const myP = P.filter(p => p.owner === n), myT = TK.filter(t => t.assignee === n);
      const pOpen = myP.filter(p => ['active', 'at_risk', 'draft'].includes(p.status));
      const pOver = pOpen.filter(p => p.due_date && p.due_date < T);
      const tOpen = myT.filter(t => t.status !== 'done'), tOver = tOpen.filter(isOver);
      const pDone = myP.filter(p => p.status === 'done' && p.completed_at && p.completed_at >= from);
      const tDone = myT.filter(t => t.status === 'done' && t.done_at && t.done_at.slice(0, 10) >= from);
      const pLate = pDone.filter(p => lateOf(p.completed_at, p.due_date)), tLate = tDone.filter(t => lateOf(t.done_at, t.due_date));
      const lateDays = [...pLate.map(p => dd(p.completed_at, p.due_date)), ...tLate.map(t => dd(t.done_at, t.due_date))];
      const share = Math.round(tOpen.length / openAll * 1000) / 10;
      const why = [pOpen.length > C.max_projects && `專案 ${pOpen.length} 個`, tOpen.length > C.max_tasks && `任務 ${tOpen.length} 個`, share > C.max_share && `佔 ${share}%`].filter(Boolean);
      return { n, myP, myT, pOpen, pOver, tOpen, tOver, pDone, tDone, pLate, tLate, share, why,
        pRate: pct(pDone.length - pLate.length, pDone.length), tRate: pct(tDone.length - tLate.length, tDone.length),
        avgLate: lateDays.length ? Math.round(lateDays.reduce((a, b) => a + b, 0) / lateDays.length * 10) / 10 : null,
        penalty: pLate.length + tLate.length + pOver.length + tOver.length };
    });
    const avgOpen = rows.reduce((a, r) => a + r.tOpen.length, 0) / (rows.length || 1);
    rows.forEach(r => { r.low = !r.why.length && !r.pOver.length && !r.tOver.length && r.tOpen.length < avgOpen * 0.5; });
    return { rows: rows.sort((a, b) => b.tOpen.length - a.tOpen.length || b.pOpen.length - a.pOpen.length), C, avgOpen, from };
  }

  function chips(ts) {
    const m = {}; ts.forEach(t => { const k = t.assignee || '未指派'; m[k] = (m[k] || 0) + 1; });
    return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<span class="badge" style="margin:1px">${esc(k)} ×${v}</span>`).join('');
  }

  // ---------- 一覽卡片＋到期分布 ----------
  const BK = [['over', '已逾期', 'var(--r)'], ['w1', '7 天內', 'var(--y)'], ['w2', '8–14 天', '#f3c969'], ['m1', '15–30 天', 'var(--teal)'], ['later', '30 天後', '#b8c4cc']];
  function bucket(t) { const d = dd(t.due_date || '9999-12-31', today()); return d < 0 ? 'over' : d <= 7 ? 'w1' : d <= 14 ? 'w2' : d <= 30 ? 'm1' : 'later'; }
  function personCard(r, C) {
    const pDoneAll = r.myP.filter(p => p.status === 'done').length, tDoneAll = r.myT.filter(t => t.status === 'done').length;
    const b = Object.fromEntries(BK.map(([k]) => [k, 0])); r.tOpen.forEach(t => { b[bucket(t)]++; });
    const nxt = r.tOpen.filter(t => t.due_date && t.due_date >= today()).sort((a, c) => a.due_date.localeCompare(c.due_date))[0];
    const nxtP = r.pOpen.filter(p => p.due_date).sort((a, c) => a.due_date.localeCompare(c.due_date))[0];
    const pn = Object.fromEntries(D.projects.map(p => [p.id, p.name]));
    const st = r.why.length ? ['過度集中', 'r'] : r.low ? ['可分擔', 'b'] : ['正常', 'g'];
    const tot = r.tOpen.length || 1;
    return `<div class="card" style="${r.why.length ? 'border-color:var(--r)' : ''}">
      <div class="row"><b style="font-size:16px">${esc(r.n)}</b><span style="margin-left:auto">${badge(st)}</span></div>
      ${r.why.length ? `<div style="font-size:11px;color:var(--r)">超過門檻：${esc(r.why.join('、'))}</div>` : ''}
      <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px;margin:8px 0">
        <div style="background:#f6f7f9;border-radius:8px;padding:8px 10px"><div class="mut" style="font-size:11px">專案（負責）</div>
          <div><b style="font-size:22px;${r.pOpen.length > C.max_projects ? 'color:var(--r)' : ''}">${r.pOpen.length}</b><span class="mut" style="font-size:12px"> 進行中 ／ 共 ${r.myP.length}</span></div>
          <div class="mut" style="font-size:11px">已結案 ${pDoneAll}${r.pOver.length ? `・<span style="color:var(--r)">逾期 ${r.pOver.length}</span>` : ''}</div></div>
        <div style="background:#f6f7f9;border-radius:8px;padding:8px 10px"><div class="mut" style="font-size:11px">任務（被指派）</div>
          <div><b style="font-size:22px;${r.tOpen.length > C.max_tasks ? 'color:var(--r)' : ''}">${r.tOpen.length}</b><span class="mut" style="font-size:12px"> 未完成 ／ 共 ${r.myT.length}</span></div>
          <div class="mut" style="font-size:11px">已完成 ${tDoneAll}・佔全組 ${r.share}%</div></div>
      </div>
      <div class="mut" style="font-size:11px;margin-bottom:3px">未完成任務什麼時候到期</div>
      <div style="display:flex;height:16px;border-radius:5px;overflow:hidden;background:#eef0f4">${BK.map(([k, t, c]) => b[k] ? `<div title="${t} ${b[k]} 個" style="width:${b[k] / tot * 100}%;background:${c};color:#fff;font-size:10px;text-align:center;line-height:16px;font-weight:700">${b[k]}</div>` : '').join('')}</div>
      <div class="row" style="flex-wrap:wrap;gap:4px 10px;font-size:11px;margin-top:4px">${BK.map(([k, t, c]) => `<span class="${b[k] ? '' : 'mut'}"><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${c}"></span> ${t} <b>${b[k]}</b></span>`).join('')}</div>
      <div style="font-size:12px;margin-top:8px;line-height:1.6">
        <div><span class="mut">下一個任務到期</span> ${nxt ? `<b class="mono">${nxt.due_date.slice(5)}</b> ${esc(nxt.title)}<span class="mut">（${esc(pn[nxt.project_id] || '')}）</span>` : '<span class="mut">—</span>'}</div>
        <div><span class="mut">最近到期專案</span> ${nxtP ? `<b class="mono" style="${nxtP.due_date < today() ? 'color:var(--r)' : ''}">${nxtP.due_date.slice(5)}</b> ${esc(nxtP.name)}` : '<span class="mut">—</span>'}</div></div>
      <div style="border-top:1px solid var(--line);margin-top:8px;padding-top:8px;display:grid;grid-template-columns:repeat(3,1fr);gap:4px;font-size:11px;text-align:center">
        <div><div class="mut">任務準時率</div><b class="mono" style="font-size:16px;${rateColor(r.tRate)}">${r.tRate === null ? '—' : r.tRate + '%'}</b><div class="mut">${r.tDone.length} 件完成</div></div>
        <div><div class="mut">專案準時率</div><b class="mono" style="font-size:16px;${rateColor(r.pRate)}">${r.pRate === null ? '—' : r.pRate + '%'}</b><div class="mut">${r.pDone.length} 個結案</div></div>
        <div><div class="mut">考核扣分</div><b class="mono" style="font-size:16px;color:${r.penalty ? 'var(--r)' : 'var(--g)'}">${r.penalty}</b><div class="mut">${r.avgLate === null ? '無延遲' : '平均晚 ' + r.avgLate + ' 天'}</div></div>
      </div></div>`;
  }
  function weekGrid(rows) {
    const mon = d => { const x = new Date(d.slice(0, 10) + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - (x.getUTCDay() + 6) % 7); return x.toISOString().slice(0, 10); };
    const w0 = mon(today()), weeks = [...Array(8)].map((_, i) => { const x = new Date(w0 + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + i * 7); return x.toISOString().slice(0, 10); });
    const cell = (r) => { const c = { over: 0, later: 0 }; weeks.forEach(w => { c[w] = 0; });
      r.tOpen.forEach(t => { if (!t.due_date) return; if (t.due_date < today()) c.over++; else { const w = mon(t.due_date); if (w in c) c[w]++; else c.later++; } }); return c; };
    const data = rows.map(r => ({ r, c: cell(r) }));
    const mx = Math.max(1, ...data.flatMap(x => weeks.map(w => x.c[w])));
    const td = (n, red) => `<td class="mono" style="text-align:center;${n ? (red ? 'background:#fde4e4;color:#b42328;font-weight:700' : `background:rgba(22,163,148,${0.12 + 0.75 * n / mx});${n / mx > 0.55 ? 'color:#fff;' : ''}font-weight:700`) : 'color:#c4c9d2'}">${n || '·'}</td>`;
    return `<div class="card" style="padding:0;overflow:auto"><table class="t"><tr><th>同仁</th><th style="text-align:center;color:var(--r)">已逾期</th>${weeks.map((w, i) => `<th style="text-align:center">${i === 0 ? '本週' : w.slice(5).replace('-', '/') + ' 週'}</th>`).join('')}<th style="text-align:center">8 週後</th><th style="text-align:center">合計</th></tr>
      ${data.map(({ r, c }) => `<tr class="click" data-pick="${esc(r.n)}"><td><b>${esc(r.n)}</b>${r.why.length ? ' <span class="badge r">集中</span>' : ''}</td>${td(c.over, true)}${weeks.map(w => td(c[w])).join('')}${td(c.later)}<td class="mono" style="text-align:center"><b>${r.tOpen.length}</b></td></tr>`).join('')}
      <tr><td class="mut">全組</td>${td(data.reduce((a, x) => a + x.c.over, 0), true)}${weeks.map(w => `<td class="mono mut" style="text-align:center">${data.reduce((a, x) => a + x.c[w], 0)}</td>`).join('')}<td class="mono mut" style="text-align:center">${data.reduce((a, x) => a + x.c.later, 0)}</td><td></td></tr></table></div>`;
  }


  function miniBar(r) {
    const b = Object.fromEntries(BK.map(([k]) => [k, 0])); r.tOpen.forEach(t => { b[bucket(t)]++; });
    return BK.map(([k, t, c]) => b[k] ? `<div title="${t} ${b[k]} 個" style="flex:${b[k]};background:${c}"></div>` : '').join('');
  }
  function peopleList(rows, C) {
    const mx = Math.max(C.max_tasks, ...rows.map(r => r.tOpen.length));
    return rows.map(r => `<button class="plist${LP.who === r.n ? ' on' : ''}" data-pick="${esc(r.n)}">
      <div class="row" style="gap:6px"><b>${esc(r.n)}</b><span style="margin-left:auto">${badge(r.why.length ? ['集中', 'r'] : r.low ? ['可分擔', 'b'] : ['正常', 'g'])}</span></div>
      <div class="row" style="gap:8px;margin-top:4px"><div style="flex:1;position:relative;height:8px;background:#eef0f4;border-radius:4px;overflow:hidden"><div style="display:flex;height:100%;width:${r.tOpen.length / mx * 100}%">${miniBar(r)}</div></div>
        <span class="mono" style="font-size:12px;min-width:74px;text-align:right">${r.pOpen.length} 案・${r.tOpen.length} 項</span></div></button>`).join('');
  }
  function focusPanel(r, C) {
    const ts = p => D.tasks.filter(t => t.project_id === p.id);
    const projs = [...r.pOpen].sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
    const others = [...new Set(r.tOpen.map(t => t.project_id))].filter(id => !r.pOpen.some(p => p.id === id)).length;
    return `${personCard(r, C)}
      <div class="sec" style="margin-top:14px">${esc(r.n)} 負責的進行中專案（${projs.length}）${others ? `<span class="mut">・另參與 ${others} 個別人的專案</span>` : ''}</div>
      <table class="t">${projs.map(p => { const x = ts(p), dn = x.filter(t => t.status === 'done').length, ov = x.filter(isOver).length, late = p.due_date && p.due_date < today();
        return `<tr class="click" data-p="${p.id}"><td style="white-space:normal"><b>${esc(p.name)}</b></td><td class="mono" style="${late ? 'color:var(--r)' : ''}">${p.due_date ? p.due_date.slice(5) : '—'}</td>
          <td style="width:120px"><div style="height:6px;background:#eef0f4;border-radius:3px"><div style="height:100%;width:${x.length ? dn / x.length * 100 : 0}%;background:var(--teal);border-radius:3px"></div></div><span class="mut" style="font-size:11px">${dn}/${x.length} 任務</span></td>
          <td>${ov ? `<span class="badge r">逾期 ${ov}</span>` : late ? '<span class="badge r">已過期限</span>' : ''}</td></tr>`; }).join('') || '<tr><td class="mut">目前沒有負責進行中的專案</td></tr>'}</table>
      <div style="text-align:right;margin-top:8px"><button class="btn" data-who="${esc(r.n)}">看完整明細與考核紀錄 →</button></div>`;
  }
  function loadPane(pane) {
    const { rows, C, avgOpen, from } = people();
    const { P: SP, T: ST } = scoped();
    if (!rows.some(r => r.n === LP.who)) LP.who = rows[0]?.n || null;
    const maxOpen = Math.max(C.max_tasks + 2, ...rows.map(r => r.tOpen.length));
    const over = rows.filter(r => r.why.length);
    const allPD = rows.flatMap(r => r.pDone), allPL = rows.flatMap(r => r.pLate), allTD = rows.flatMap(r => r.tDone), allTL = rows.flatMap(r => r.tLate);
    const owners = [...new Set(SP.map(p => p.owner).filter(Boolean))];
    const projList = SP.filter(p => LP.owner === 'all' || p.owner === LP.owner)
      .sort((a, b) => (a.status === 'done') - (b.status === 'done') || String(a.due_date).localeCompare(String(b.due_date)));
    // 近 6 個月趨勢（任務完成：準時 vs 延遲）
    const months = [...Array(6)].map((_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 5 + i); return d.toISOString().slice(0, 7); });
    const trend = months.map(m => { const ds = ST.filter(t => t.status === 'done' && t.done_at && t.done_at.slice(0, 7) === m);
      const l = ds.filter(t => dd(t.done_at, t.due_date) > C.grace_days).length; return { m, n: ds.length, l }; });
    const tmax = Math.max(1, ...trend.map(x => x.n));

    pane.innerHTML = `
      ${LP.scope === 'open' ? '<div class="mut" style="font-size:12px;margin:-4px 0 10px">只看未完成專案：準時率與延遲只計入這些專案裡已完成的任務；已結案專案不列入。</div>' : ''}
      ${D.pmset ? '' : '<div class="card" style="border-color:var(--y);margin-bottom:12px">門檻維護表還沒建立，先用預設值。到 Supabase 執行 <b>supabase/projects_v2.sql</b> 就會啟用（也會建立 Demo 專案）。</div>'}
      <div class="row" style="flex-wrap:wrap;gap:8px;margin-bottom:12px">
        <span class="mut" style="font-size:12px">專案範圍</span>
        <div class="seg" id="lpsc">${[['all', '全部專案'], ['open', '未完成專案']].map(([k, t]) => `<button data-k="${k}" class="${LP.scope === k ? 'on' : ''}">${t}</button>`).join('')}</div>
        <span class="mut" style="font-size:12px;margin-left:8px">KPI 期間（看完成日）</span>
        <div class="seg" id="lpd">${[[90, '近 90 天'], [180, '近 180 天'], [0, '全部']].map(([d, t]) => `<button data-d="${d}" class="${LP.days === d ? 'on' : ''}">${t}</button>`).join('')}</div>
        <button class="btn" id="lps" style="margin-left:auto">⚙ 門檻</button>
      </div>
      <div class="kpis">
        <div class="kpi"><span>⚠ 負荷過度集中</span><b style="color:${over.length ? 'var(--r)' : 'var(--g)'}">${over.length} 人</b><span>${esc(over.map(r => r.n).join('、')) || '無'}</span></div>
        <div class="kpi"><span>專案準時完成率</span><b style="${rateColor(pct(allPD.length - allPL.length, allPD.length))}">${pctTxt(pct(allPD.length - allPL.length, allPD.length))}</b><span>${allPD.length} 個結案・延遲 ${allPL.length}</span></div>
        <div class="kpi"><span>任務準時完成率</span><b style="${rateColor(pct(allTD.length - allTL.length, allTD.length))}">${pctTxt(pct(allTD.length - allTL.length, allTD.length))}</b><span>${allTD.length} 個完成・延遲 ${allTL.length}</span></div>
        <div class="kpi"><span>🔴 目前逾期未完成</span><b style="color:var(--r)">${rows.reduce((a, r) => a + r.pOver.length, 0)} 專案・${rows.reduce((a, r) => a + r.tOver.length, 0)} 任務</b><span>列入考核</span></div>
        <div class="kpi"><span>人均未完成任務</span><b>${Math.round(avgOpen * 10) / 10}</b><span>上限 ${C.max_tasks}</span></div>
      </div>

      <details class="card" style="font-size:12px;background:#f6f7f9;margin-bottom:4px"><summary style="cursor:pointer"><b>判斷標準</b>：過度集中＝專案 &gt; ${C.max_projects}、任務 &gt; ${C.max_tasks} 或佔全組 &gt; ${C.max_share}%（任一）｜點開看完整說明</summary><div style="margin-top:6px"><b>過度集中怎麼判斷</b>：以下任一成立就標紅 —
        ① 同時負責進行中專案 &gt; ${C.max_projects} 個　② 未完成任務 &gt; ${C.max_tasks} 個　③ 未完成任務佔全組 &gt; ${C.max_share}%。<b>可分擔</b>：沒有逾期、且未完成任務不到人均（${Math.round(avgOpen * 10) / 10}）一半。<b>延遲</b>：完成日晚於到期日${C.grace_days ? ' ' + C.grace_days + ' 天以上' : ''}。<b>考核扣分</b>：期間內延遲完成的專案＋任務，加上目前逾期未完成的專案＋任務。</div></details>
      <div class="sec">同仁一覽（左邊選人，右邊看他的負荷、到期與表現）</div>
      <div class="pmsplit"><div class="card" style="padding:6px">${peopleList(rows, C)}
        <div class="row" style="flex-wrap:wrap;gap:4px 8px;font-size:10px;padding:6px 8px 2px" >${BK.map(([k, t, c]) => `<span class="mut"><span style="display:inline-block;width:7px;height:7px;border-radius:2px;background:${c}"></span> ${t}</span>`).join('')}</div></div>
        <div id="pmfocus">${focusPanel(rows.find(r => r.n === LP.who), C)}</div></div>
      <div class="sec">未來 8 週任務到期分布（每格 = 當週到期的未完成任務數，顏色越深越多）</div>
      ${weekGrid(rows)}
      <details style="margin-top:16px"><summary class="sec" style="cursor:pointer;margin:0">詳細數據表（全部欄位）</summary>
      <div class="card" style="padding:0;overflow:auto"><table class="t">
        <tr><th>同仁</th><th>負荷判斷</th><th>負責進行中專案</th><th style="min-width:220px">未完成任務（紅＝逾期）</th><th>佔全組</th><th>專案準時率</th><th>任務準時率</th><th>平均延遲天數</th><th>考核扣分項</th></tr>
        ${rows.map(r => `<tr class="click" data-who="${esc(r.n)}">
          <td><b>${esc(r.n)}</b></td>
          <td>${r.why.length ? `<span class="badge r" title="${esc(r.why.join('、'))}">過度集中</span><div class="mut" style="font-size:11px">${esc(r.why.join('、'))}</div>` : r.low ? '<span class="badge b">可分擔</span>' : '<span class="badge g">正常</span>'}</td>
          <td>${r.pOpen.length}${r.pOver.length ? ` <span class="badge r">逾期 ${r.pOver.length}</span>` : ''}</td>
          <td><div style="display:flex;align-items:center;gap:8px"><div style="position:relative;flex:1;height:12px;background:#eef0f4;border-radius:6px;overflow:hidden;min-width:120px">
            <div style="position:absolute;left:0;top:0;bottom:0;width:${(r.tOpen.length - r.tOver.length) / maxOpen * 100}%;background:var(--teal)"></div>
            <div style="position:absolute;top:0;bottom:0;left:${(r.tOpen.length - r.tOver.length) / maxOpen * 100}%;width:${r.tOver.length / maxOpen * 100}%;background:var(--r)"></div>
            <div style="position:absolute;top:-2px;bottom:-2px;left:${C.max_tasks / maxOpen * 100}%;width:2px;background:var(--ink)" title="上限 ${C.max_tasks}"></div></div>
            <span class="mono" style="min-width:42px;text-align:right">${r.tOpen.length}${r.tOver.length ? `<span style="color:var(--r)">/${r.tOver.length}</span>` : ''}</span></div></td>
          <td class="mono" style="${r.share > C.max_share ? 'color:var(--r);font-weight:700' : ''}">${r.share}%</td>
          <td class="mono" style="${rateColor(r.pRate)}">${pctTxt(r.pRate)} <span class="mut" style="font-size:11px">${r.pDone.length ? `(${r.pDone.length})` : ''}</span></td>
          <td class="mono" style="${rateColor(r.tRate)}">${pctTxt(r.tRate)} <span class="mut" style="font-size:11px">(${r.tDone.length})</span></td>
          <td class="mono">${r.avgLate === null ? '<span class="mut">—</span>' : r.avgLate + ' 天'}</td>
          <td style="white-space:normal;min-width:150px">${r.penalty ? `<span class="badge r">${r.penalty}</span><div class="mut" style="font-size:11px">延遲完成 ${r.pLate.length + r.tLate.length}・逾期中 ${r.pOver.length + r.tOver.length}</div>` : '<span class="badge g">0</span>'}</td></tr>`).join('')}
      </table></div>
      <p class="mut" style="font-size:12px;margin-top:6px">準時率只算期間內「已完成」的專案（專案負責人）與任務（任務負責人）；括號為完成數。考核扣分項 = 期間內延遲完成的專案＋任務，加上目前已逾期還沒完成的專案＋任務。</p></details>

      <div class="sec">專案追蹤（依專案與專案負責人）</div>
      <div class="row" style="flex-wrap:wrap;gap:8px;margin-bottom:8px">
        <select id="lpo"><option value="all">全部負責人</option>${owners.map(o => `<option ${LP.owner === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>
        <span class="mut" style="font-size:12px">${projList.length} 個專案</span>
      </div>
      <div class="card" style="padding:0;overflow:auto"><table class="t">
        <tr><th>專案</th><th>專案負責人</th><th>期限</th><th>狀態</th><th>任務數</th><th>完成</th><th>逾期</th><th style="min-width:260px">任務負責人（人 × 任務數）</th></tr>
        ${projList.map(p => { const ts = D.tasks.filter(t => t.project_id === p.id), dn = ts.filter(t => t.status === 'done').length, ov = ts.filter(isOver).length;
          const late = p.status === 'done' && p.completed_at && p.due_date ? dd(p.completed_at, p.due_date) : null, lateNow = p.status !== 'done' && p.due_date && p.due_date < today() ? dd(today(), p.due_date) : null;
          const stb = p.status === 'done' ? (late > C.grace_days ? ['延遲 ' + late + ' 天完成', 'r'] : ['準時完成', 'g']) : lateNow ? ['已逾期 ' + lateNow + ' 天', 'r'] : (ov || p.status === 'at_risk') ? PST.at_risk : PST[p.status] || [p.status, ''];
          return `<tr class="click" data-p="${p.id}"><td><b>${esc(p.name)}</b></td><td>${esc(p.owner || '—')}</td><td class="mono">${p.due_date || '—'}</td><td>${badge(stb)}</td>
            <td class="mono">${ts.length}</td><td class="mono">${dn}</td><td class="mono" style="${ov ? 'color:var(--r);font-weight:700' : ''}">${ov}</td><td style="white-space:normal">${chips(ts)}</td></tr>`; }).join('') || '<tr><td class="mut">沒有符合的專案</td></tr>'}
      </table></div>

      <div class="sec">近 6 個月任務完成：準時 vs 延遲</div>
      <div class="card">${trend.map(x => `<div class="row" style="gap:10px;margin:4px 0"><span class="mono" style="width:64px">${x.m}</span>
        <div style="flex:1;display:flex;height:14px;border-radius:4px;overflow:hidden;background:#eef0f4"><div style="width:${(x.n - x.l) / tmax * 100}%;background:var(--teal)"></div><div style="width:${x.l / tmax * 100}%;background:var(--r)"></div></div>
        <span class="mono" style="width:150px;font-size:12px">${x.n} 完成・延遲 ${x.l}${x.n ? `（${pct(x.n - x.l, x.n)}% 準時）` : ''}</span></div>`).join('')}
        <div class="mut" style="font-size:12px;margin-top:6px"><span style="display:inline-block;width:10px;height:10px;background:var(--teal);border-radius:2px"></span> 準時　<span style="display:inline-block;width:10px;height:10px;background:var(--r);border-radius:2px"></span> 延遲</div></div>`;

    pane.querySelector('#lpd').onclick = e => { const b = e.target.closest('[data-d]'); if (b) { LP.days = +b.dataset.d; loadPane(pane); } };
    pane.querySelector('#lpsc').onclick = e => { const b = e.target.closest('[data-k]'); if (b) { LP.scope = b.dataset.k; LP.owner = 'all'; loadPane(pane); } };
    pane.querySelector('#lpo').onchange = e => { LP.owner = e.target.value; loadPane(pane); };
    pane.querySelector('#lps').onclick = () => pmSettings();
    pane.onclick = e => {
      const k = e.target.closest('[data-pick]'); if (k) { LP.who = k.dataset.pick; pane.querySelectorAll('.plist').forEach(b => b.classList.toggle('on', b.dataset.pick === LP.who)); pane.querySelector('#pmfocus').innerHTML = focusPanel(rows.find(r => r.n === LP.who), C); if (k.tagName === 'TR') pane.querySelector('.pmsplit').scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
      const w = e.target.closest('[data-who]'); if (w) return personDetail(rows.find(r => r.n === w.dataset.who), C, from);
      const p = e.target.closest('tr[data-p]'); if (p) projDetail(D.projects.find(x => x.id === p.dataset.p));
    };
  }

  function personDetail(r, C, from) {
    const pn = Object.fromEntries(D.projects.map(p => [p.id, p.name]));
    const lateList = [...r.pLate.map(p => ({ k: '專案', t: p.name, due: p.due_date, done: p.completed_at, d: dd(p.completed_at, p.due_date) })),
      ...r.tLate.map(t => ({ k: '任務', t: `${pn[t.project_id] || ''}｜${t.title}`, due: t.due_date, done: t.done_at.slice(0, 10), d: dd(t.done_at, t.due_date) }))].sort((a, b) => b.d - a.d);
    const overList = [...r.pOver.map(p => ({ k: '專案', t: p.name, due: p.due_date, d: dd(today(), p.due_date) })),
      ...r.tOver.map(t => ({ k: '任務', t: `${pn[t.project_id] || ''}｜${t.title}`, due: t.due_date, d: dd(today(), t.due_date) }))].sort((a, b) => b.d - a.d);
    ui.drawer(r.n, r.why.length ? badge(['過度集中', 'r']) : r.low ? badge(['可分擔', 'b']) : badge(['正常', 'g']), `
      <div class="kpis" style="grid-template-columns:repeat(3,1fr)">
        <div class="kpi"><span>進行中專案</span><b>${r.pOpen.length}</b></div><div class="kpi"><span>未完成任務</span><b>${r.tOpen.length}</b></div><div class="kpi"><span>考核扣分項</span><b style="color:${r.penalty ? 'var(--r)' : 'var(--g)'}">${r.penalty}</b></div>
        <div class="kpi"><span>專案準時率</span><b style="${rateColor(r.pRate)}">${pctTxt(r.pRate)}</b></div><div class="kpi"><span>任務準時率</span><b style="${rateColor(r.tRate)}">${pctTxt(r.tRate)}</b></div><div class="kpi"><span>平均延遲</span><b>${r.avgLate === null ? '—' : r.avgLate + ' 天'}</b></div></div>
      ${r.why.length ? `<div class="card" style="border-color:var(--r);font-size:13px">⚠ 負荷過度集中：${esc(r.why.join('、'))}。${(() => { const c = people().rows.filter(x => x.n !== r.n && !x.why.length && !x.tOver.length && !x.pOver.length).sort((a, b) => a.tOpen.length - b.tOpen.length).slice(0, 2); return c.length ? `建議把部分任務改派給負荷較低的 ${c.map(x => `${esc(x.n)}（${x.tOpen.length} 個）`).join('、')}。` : ''; })()}</div>` : ''}
      <div class="sec">負責的專案（${r.myP.length}）</div>
      <table class="t">${r.myP.map(p => { const ts = D.tasks.filter(t => t.project_id === p.id); return `<tr><td style="white-space:normal"><b>${esc(p.name)}</b><div>${chips(ts)}</div></td><td class="mono">${p.due_date || ''}</td><td>${badge(p.status === 'done' ? (dd(p.completed_at, p.due_date) > C.grace_days ? ['延遲完成', 'r'] : ['準時完成', 'g']) : PST[p.status] || [p.status, ''])}</td><td class="mono">${ts.filter(t => t.status === 'done').length}/${ts.length}</td></tr>`; }).join('') || '<tr><td class="mut">無</td></tr>'}</table>
      <div class="sec">手上未完成的任務（${r.tOpen.length}）</div>
      <table class="t">${r.tOpen.sort((a, b) => String(a.due_date).localeCompare(String(b.due_date))).map(t => `<tr><td style="white-space:normal">${esc(t.title)}<div class="mut" style="font-size:12px">${esc(pn[t.project_id] || '')}</div></td><td class="mono" style="${isOver(t) ? 'color:var(--r)' : ''}">${t.due_date || ''}</td><td>${badge(isOver(t) ? ['逾期', 'r'] : [TST[t.status], t.status === 'review' ? 'y' : ''])}</td></tr>`).join('') || '<tr><td class="mut">無</td></tr>'}</table>
      <div class="sec">考核紀錄：期間內延遲完成（${lateList.length}）</div>
      <table class="t">${lateList.map(x => `<tr><td>${x.k}</td><td style="white-space:normal">${esc(x.t)}</td><td class="mono">到期 ${x.due}<br>完成 ${x.done}</td><td><span class="badge r">晚 ${x.d} 天</span></td></tr>`).join('') || '<tr><td class="mut">無延遲 ✓</td></tr>'}</table>
      <div class="sec">考核紀錄：目前逾期未完成（${overList.length}）</div>
      <table class="t">${overList.map(x => `<tr><td>${x.k}</td><td style="white-space:normal">${esc(x.t)}</td><td class="mono">到期 ${x.due}</td><td><span class="badge r">已逾 ${x.d} 天</span></td></tr>`).join('') || '<tr><td class="mut">無 ✓</td></tr>'}</table>
      <p class="mut" style="font-size:12px">期間：${from === '0000' ? '全部' : from + ' 起'}（依完成日）</p>`);
  }

  function pmSettings() {
    if (!D.pmset) return ui.toast('請先在 Supabase 執行 projects_v2.sql', true);
    const d = ui.drawer('負荷與延遲門檻', '', `<table class="t">${D.pmset.map(r => `<tr><td style="white-space:normal">${esc(r.label)}<div class="mut" style="font-size:12px">${esc(r.note || '')}</div></td><td><input class="num" type="number" min="0" data-k="${esc(r.key)}" value="${r.value}" style="width:80px"> ${esc(r.unit || '')}</td></tr>`).join('')}</table>`,
      '<button class="btn pri" id="ok">儲存</button>');
    d.querySelector('#ok').onclick = async () => {
      const ins = [...d.querySelectorAll('input[data-k]')];
      if (ins.some(i => i.value === '' || +i.value < 0)) return ui.toast('請填 0 以上的數字', true);
      await ui.guard(async () => { for (const i of ins) await api.update('pm_settings', `key=eq.${encodeURIComponent(i.dataset.k)}`, { value: +i.value, updated_by: localStorage.getItem('ft_handler') || '網站' }); }, '門檻已更新');
      ui.closeDrawer(); load();
    };
  }
  await load();
  return load;
}
