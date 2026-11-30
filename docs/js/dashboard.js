// 主管 Dashboard：一頁看今天好不好、哪裡要處理、近 30 天表現
// 資料全部沿用既有來源：trips／tracking_events（今日即時）、control_alerts（燈號）、rpt_overview／rpt_kpi（管理報表，統計到昨天）、
// vehicles／orders（車輛資源同一套產能算法）、projects／tasks／pm_settings（同仁負荷）
import { api, master, esc, fmtHM } from './api.js';

const ROUND_MIN = 120, HOURS = 4;   // 與「車輛資源」頁一致
const twDay = (d = new Date()) => new Date(d.getTime() + 8 * 36e5).toISOString().slice(0, 10);
const dayStart = d => new Date(d + 'T00:00:00+08:00');
const pctOf = (a, b) => (b ? Math.round(a / b * 1000) / 10 : null);
const nf = v => (v === null || v === undefined ? '—' : Number(v).toLocaleString('zh-TW', { maximumFractionDigits: 1 }));
const money = v => (v === null || v === undefined ? '—' : 'NT$ ' + (Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(2) + ' 百萬' : Math.round(v).toLocaleString('zh-TW')));
const good = (v, t, better = 'hi') => (v === null || t === null || t === undefined ? '' : (better === 'hi' ? v >= t : v <= t) ? 'g' : (better === 'hi' ? v >= t - 5 : v <= t * 1.5) ? 'y' : 'r');
const COL = { g: 'var(--g)', y: 'var(--y)', r: 'var(--r)', '': 'var(--ink)' };
const safe = p => p.catch(e => { console.warn(e); return null; });

function spark(series, target, better) {
  const pts = (series || []).filter(s => s.value !== null && (s.days === undefined || s.days >= 7)).map(s => +s.value);
  if (pts.length < 2) return '';
  const all = target !== null && target !== undefined ? [...pts, +target] : pts;
  const lo = Math.min(...all), hi = Math.max(...all), rg = hi - lo || 1;
  const y = v => 26 - (v - lo) / rg * 22;
  const xs = i => i / (pts.length - 1) * 100;
  const last = pts[pts.length - 1];
  return `<svg viewBox="0 0 100 30" preserveAspectRatio="none" style="width:100%;height:30px;display:block;margin-top:4px" aria-hidden="true">
    ${target !== null && target !== undefined ? `<line x1="0" x2="100" y1="${y(+target)}" y2="${y(+target)}" stroke="#c4c9d2" stroke-dasharray="3 3" stroke-width="1" vector-effect="non-scaling-stroke"/>` : ''}
    <polyline fill="none" stroke="${COL[good(last, target, better)] || 'var(--teal)'}" stroke-width="2" vector-effect="non-scaling-stroke" points="${pts.map((v, i) => `${xs(i)},${y(v)}`).join(' ')}"/></svg>`;
}

export async function render(ui) {
  ui.head('主管 Dashboard', '今天好不好、哪裡要處理、近 30 天表現｜每 15 秒更新・KPI 統計到昨天');
  const v = ui.view('<div id="db"><div class="loading">整理中…</div></div>');
  let slow = null, slowAt = 0;

  async function loadSlow() {          // 報表類（到昨天）：每 10 分鐘重抓一次就好
    const [ov30, ov90, cDisp, cDep, cArr, cExc, alloc, month] = await Promise.all([
      safe(api.rpc('rpt_overview', { p_days: 30, p_grain: 'week' })),
      safe(api.rpc('rpt_overview', { p_days: 90, p_grain: 'week' })),
      ...['dispatch', 'depart', 'arrive', 'exception'].map(k => safe(api.rpc('rpt_kpi', { p_kpi: k, p_dim: 'carrier', p_days: 30, p_grain: 'week' }))),
      safe(api.get('carrier_allocation', 'select=carrier_name,target_share')),
      safe(api.rpc('carrier_month_trips', {})),
    ]);
    slow = { ov30, ov90, car: { dispatch: cDisp, depart: cDep, arrive: cArr, exception: cExc }, alloc: alloc || [], month: month || {} };
    slowAt = Date.now();
  }

  async function load() {
    if (!slow || Date.now() - slowAt > 10 * 60e3) await loadSlow();
    const today = twDay(), t0 = dayStart(today).toISOString(), now = Date.now();
    const until = new Date(now + HOURS * 3600e3).toISOString();
    const [M, trips, evs, ords, alerts, appr, exc, vehicles, pend, shorts, projects, tasks, pmset, cset] = await Promise.all([
      master(),
      safe(api.get('trips', `select=id,site_id,planned_depart_at,dispatched_at,status&planned_depart_at=gte.${t0}&order=planned_depart_at`)),
      safe(api.get('tracking_events', `select=trip_id,order_id,event,event_at&event_at=gte.${t0}&event=in.(depart,delivered)`)),
      safe(api.get('orders', `select=id,req_arrive_at,status&req_depart_at=gte.${new Date(dayStart(today) - 864e5).toISOString()}`)),
      safe(api.get('control_alerts', 'select=kind,level,status,escalated_at,site_id&status=in.(open,ack)')),
      safe(api.get('approvals', 'select=id&status=eq.pending')),
      safe(api.get('exceptions', 'select=id,severity,status&status=in.(open,handling)')),
      safe(api.get('vehicles', 'select=id,home_site,status')),
      safe(api.get('orders', `select=id,site_id,location_id,req_depart_at,trip_orders(trip_id)&status=in.(created,released,picking,picked)&req_depart_at=lte.${until}`)),
      safe(api.get('vehicle_shortage_reports', 'select=site_id&status=eq.open')),
      safe(api.get('projects', 'select=id,name,owner,status,due_date')),
      safe(api.get('tasks', 'select=id,project_id,assignee,status,due_date')),
      safe(api.get('pm_settings', 'select=key,value')),
      safe(api.get('control_settings', 'select=key,value')),
    ]);
    const S = Object.fromEntries((cset || []).map(x => [x.key, +x.value]));
    const red = S.dispatch_red ?? 5, depRed = S.depart_red ?? 15;

    // ---- ② 今日即時 KPI（定義與管理報表相同）----
    const tt = (trips || []).filter(t => twDay(new Date(t.planned_depart_at)) === today && t.status !== 'cancelled');
    const dep = {}; const del = {};
    (evs || []).forEach(e => { if (e.event === 'depart') dep[e.trip_id] = Math.min(dep[e.trip_id] || Infinity, +new Date(e.event_at)); else if (e.order_id) del[e.order_id] = +new Date(e.event_at); });
    const dEl = tt.filter(t => +new Date(t.planned_depart_at) - red * 60e3 <= now);
    const dOk = dEl.filter(t => t.dispatched_at && +new Date(t.dispatched_at) <= +new Date(t.planned_depart_at) - red * 60e3);
    const pEl = tt.filter(t => dep[t.id] || +new Date(t.planned_depart_at) + depRed * 60e3 <= now);
    const pOk = pEl.filter(t => dep[t.id] && dep[t.id] <= +new Date(t.planned_depart_at) + depRed * 60e3);
    const om = Object.fromEntries((ords || []).map(o => [o.id, o]));
    const delIds = Object.keys(del).filter(id => om[id]);
    const aOk = delIds.filter(id => del[id] <= +new Date(om[id].req_arrive_at));
    const K30 = Object.fromEntries((slow.ov30?.kpis || []).map(k => [k.kpi, k]));
    const K90 = Object.fromEntries((slow.ov90?.kpis || []).map(k => [k.kpi, k]));
    const live = [
      ['dispatch', '準時派車', dOk.length, dEl.length, `出車前 ${red} 分鐘前派好`],
      ['depart', '準時出車', pOk.length, pEl.length, `預計出車後 ${depRed} 分鐘內出發`],
      ['arrive', '準時配達', aOk.length, delIds.length, '指定送達時間前送達'],
    ].map(([k, t, ok, n, def]) => ({ k, t, ok, n, def, v: pctOf(ok, n), tgt: K30[k]?.target ?? 95, avg: K30[k]?.value == null ? null : Math.round(+K30[k].value * 10) / 10 }));

    // ---- ③ 現在要處理的事 ----
    const al = alerts || [];
    const T = twDay(), isOver = x => x.status !== 'done' && x.due_date && x.due_date < T;
    const pOver = (projects || []).filter(p => p.status !== 'done' && p.due_date && p.due_date < T);
    const tOver = (tasks || []).filter(isOver);
    const in7 = d => d && d >= T && d <= twDay(new Date(now + 7 * 864e5));
    const pWeek = (projects || []).filter(p => p.status !== 'done' && in7(p.due_date));

    // ---- ⑤ 運力（與車輛資源頁同一套）----
    const need = {}, groups = {};
    (pend || []).filter(o => !(o.trip_orders || []).length).sort((x, y) => new Date(x.req_depart_at) - new Date(y.req_depart_at)).forEach(o => {
      const k = o.site_id + '|' + o.location_id, g = groups[k] ||= [], last = g[g.length - 1];
      if (last && new Date(o.req_depart_at) - new Date(last[0].req_depart_at) <= 45 * 60e3) last.push(o); else g.push([o]); });
    Object.entries(groups).forEach(([k, gs]) => { const s = k.split('|')[0]; need[s] = (need[s] || 0) + gs.length; });
    const per = Math.max(1, Math.floor(HOURS * 60 / ROUND_MIN)), perBusy = Math.max(0, Math.floor((HOURS * 60 - 60) / ROUND_MIN));
    const shortBy = (shorts || []).reduce((m, x) => (m[x.site_id] = (m[x.site_id] || 0) + 1, m), {});
    const cap = M.sites.map(s => { const vs = (vehicles || []).filter(x => x.home_site === s.id);
      const c = vs.filter(x => x.status === 'idle').length * per + vs.filter(x => ['assigned', 'on_trip', 'returning'].includes(x.status)).length * perBusy;
      return { s, cap: c, need: need[s.id] || 0, gap: c - (need[s.id] || 0), short: shortBy[s.id] || 0 }; });
    const lack = cap.filter(c => c.gap < 0);

    // ---- ⑦ 團隊負荷（與同仁負荷頁同一套門檻）----
    const PM = { max_projects: 3, max_tasks: 12, max_share: 20 }; (pmset || []).forEach(r => { PM[r.key] = +r.value; });
    const openT = (tasks || []).filter(t => t.status !== 'done');
    const ppl = [...new Set([...(projects || []).map(p => p.owner), ...openT.map(t => t.assignee)].filter(Boolean))].map(n => {
      const pa = (projects || []).filter(p => p.owner === n && p.status !== 'done').length, ta = openT.filter(t => t.assignee === n).length, sh = pctOf(ta, openT.length || 1);
      return { n, pa, ta, sh, over: pa > PM.max_projects || ta > PM.max_tasks || sh > PM.max_share };
    });
    const crowd = ppl.filter(p => p.over);

    // ---- ⑥ 運輸商排行 ----
    const rowsOf = k => Object.fromEntries((slow.car[k]?.rows || []).map(r => [r.key, r]));
    const C = { dispatch: rowsOf('dispatch'), depart: rowsOf('depart'), arrive: rowsOf('arrive'), exception: rowsOf('exception') };
    const allocBy = Object.fromEntries(slow.alloc.map(a => [a.carrier_name, +a.target_share]));
    const mTot = Object.values(slow.month).reduce((a, b) => a + +b, 0) || 1;
    const carriers = Object.keys(C.depart).map(id => { const g = k => (C[k][id] ? +C[k][id].value : null);
      const rates = ['dispatch', 'depart', 'arrive'].map(g).filter(x => x !== null);
      const name = C.depart[id].label;
      return { id, name, dispatch: g('dispatch'), depart: g('depart'), arrive: g('arrive'), exc: g('exception'), n: C.depart[id].n,
        score: rates.length ? Math.round(rates.reduce((a, b) => a + b, 0) / rates.length * 10) / 10 : null,
        share: pctOf(+(slow.month[id] || 0), mTot), target: allocBy[name] ?? null };
    }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));

    // ---- ① 一句話 ----
    const redOpen = al.filter(a => a.level === 'r').length, esc_ = al.filter(a => a.escalated_at).length;
    const weakLive = live.filter(x => x.v !== null && x.v < x.tgt);
    const parts = [`今天 ${tt.length} 趟`];
    live.forEach(x => { if (x.v !== null) parts.push(`${x.t} ${x.v}%`); });
    const issues = [redOpen && `${redOpen} 個紅燈${esc_ ? `（${esc_} 個已升級）` : ''}`, lack.length && `${lack.map(c => c.s.id).join('、')} 未來 ${HOURS} 小時缺車`,
      pOver.length && `${pOver.length} 個專案逾期`, crowd.length && `${crowd.map(p => p.n).join('、')} 負荷過重`].filter(Boolean);
    const mood = !issues.length && !weakLive.length ? 'g' : redOpen || lack.length || weakLive.some(x => x.v < x.tgt - 5) ? 'r' : 'y';

    const todo = [
      ['🔴 紅燈待處理', redOpen, '#control', '派車／出車／配達超時'],
      ['⬆ 已升級主管', esc_, '#control', `紅燈超過 ${S.escalate_min ?? 15} 分鐘沒人處理`],
      ['⏳ 等你核准', (appr || []).length, '#projects?tab=appr', '任務送審、調車、異常結案'],
      ['⚠ 處理中的異常', (exc || []).length, '#exceptions', `高嚴重度 ${(exc || []).filter(e => e.severity === 'high').length} 件`],
      ['🚚 缺車庫房', lack.length, '#fleet', lack.length ? lack.map(c => `${c.s.id} 差 ${-c.gap} 趟`).join('、') : `未來 ${HOURS} 小時運力足夠`],
      ['📁 逾期專案／任務', pOver.length + tOver.length, '#projects?tab=load', `專案 ${pOver.length}・任務 ${tOver.length}`],
    ];

    const kpiCards = ['dispatch', 'depart', 'arrive', 'milestone', 'exception', 'complaint', 'paper_rate', 'paper_days', 'training', 'audit'].map(k => K30[k]).filter(Boolean);
    const fin = ['revenue', 'cost', 'gp', 'margin'].map(k => K30[k]);
    const mg = K30.margin;

    v.querySelector('#db').innerHTML = `
      <div class="card dbhead dbh-${mood}">
        <div style="font-size:12px;opacity:.8">${today}・${fmtHM(new Date())} 更新</div>
        <div class="dbline">${esc(parts.join('，'))}${issues.length ? '；' + esc(issues.join('、')) : '；目前沒有需要你處理的紅燈'}。</div>
      </div>

      <div class="dbgrid3">${live.map(x => { const c = good(x.v, x.tgt); return `<a class="card dblive" href="#control">
        <div class="row"><b>今日${x.t}率</b><span class="mut" style="margin-left:auto;font-size:12px">目標 ${x.tgt}%</span></div>
        <div class="dbbig" style="color:${COL[c]}">${x.v === null ? '—' : x.v + '%'}</div>
        <div class="mut" style="font-size:12px">${x.n ? `${x.ok}/${x.n} 達標` : '今天還沒有可計算的車趟'}・近 30 天 ${x.avg === null ? '—' : x.avg + '%'}${x.v !== null && x.avg !== null ? `（${x.v >= x.avg ? '▲' : '▼'} ${Math.abs(Math.round((x.v - x.avg) * 10) / 10)}）` : ''}</div>
        <div class="mut" style="font-size:11px">${x.def}</div></a>`; }).join('')}</div>

      <div class="dbgrid2">
        <div class="card"><div class="dbt">現在要處理的事</div>
          ${todo.map(([t, n, href, sub]) => `<a class="dbtodo" href="${href}"><span>${t}</span><span class="mut" style="font-size:12px;flex:1;margin-left:8px">${esc(sub)}</span><b style="color:${n ? 'var(--r)' : 'var(--g)'}">${n}</b><span class="mut">›</span></a>`).join('')}
        </div>
        <div class="card"><div class="dbt">運力：未來 ${HOURS} 小時（需求趟數 vs 可跑趟數）<a href="#fleet" class="mut" style="margin-left:auto;font-size:12px">車輛資源 ›</a></div>
          ${cap.map(c => { const mx = Math.max(1, ...cap.map(x => Math.max(x.cap, x.need)));
            return `<div class="dbcap"><span class="mono" style="width:30px">${esc(c.s.id)}</span>
              <div style="flex:1;position:relative;height:14px;background:#eef0f4;border-radius:4px">
                <div style="position:absolute;left:0;top:0;bottom:0;width:${c.cap / mx * 100}%;background:var(--teal2);border-radius:4px"></div>
                <div style="position:absolute;left:0;top:3px;bottom:3px;width:${c.need / mx * 100}%;background:${c.gap < 0 ? 'var(--r)' : 'var(--teal)'};border-radius:3px"></div></div>
              <span class="mono" style="width:96px;text-align:right;font-size:12px;${c.gap < 0 ? 'color:var(--r);font-weight:700' : ''}">${c.need}/${c.cap}${c.gap < 0 ? ` 缺 ${-c.gap}` : ''}</span>${c.short ? `<span class="badge r" title="未結缺車通報">報 ${c.short}</span>` : ''}</div>`; }).join('')}
          <div class="mut" style="font-size:11px;margin-top:6px">深色＝未派車需求趟數（已扣同點 45 分鐘內併單），淺色＝可跑趟數；紅色代表缺車</div>
        </div>
      </div>

      <div class="dbt" style="margin:18px 0 8px">近 30 天管理指標（到昨天）<span class="mut" style="font-size:12px;margin-left:8px">線＝近 90 天每週走勢，虛線＝目標</span><a href="#reports" class="mut" style="margin-left:auto;font-size:12px">管理報表 ›</a></div>
      <div class="dbkpis">${kpiCards.map(k => { const c = good(k.value === null ? null : +k.value, k.target, k.better);
        const d = k.value !== null && k.prev !== null ? Math.round((+k.value - +k.prev) * 10) / 10 : null;
        return `<a class="card dbk" href="#reports"><div class="mut" style="font-size:12px">${esc(k.label)}</div>
          <div class="row" style="align-items:baseline;gap:6px"><b style="font-size:22px;color:${COL[c]}">${nf(k.value)}</b><span class="mut" style="font-size:11px">${esc(k.unit)}</span>
          ${d !== null && d !== 0 ? `<span style="margin-left:auto;font-size:11px;color:${(d > 0) === (k.better === 'hi') ? 'var(--g)' : 'var(--r)'}">${d > 0 ? '▲' : '▼'}${Math.abs(d)}</span>` : ''}</div>
          <div class="mut" style="font-size:11px">目標 ${k.target ?? '—'}${k.unit === '%' ? '%' : ''}</div>${spark(K90[k.kpi]?.series, k.target, k.better)}</a>`; }).join('')}</div>

      <div class="dbgrid2" style="margin-top:14px">
        <div class="card"><div class="dbt">運輸商排行（近 30 天）<a href="#rules" class="mut" style="margin-left:auto;font-size:12px">分配比例 ›</a></div>
          <table class="t"><tr><th>#</th><th>運輸商</th><th>綜合</th><th>派車</th><th>出車</th><th>配達</th><th>異常/百趟</th><th>本月佔比／目標</th></tr>
          ${carriers.map((c, i) => `<tr><td>${i + 1}</td><td><b>${esc(c.name)}</b><div class="mut" style="font-size:11px">${c.n} 趟</div></td>
            <td class="mono" style="color:${COL[good(c.score, 95)]};font-weight:700">${nf(c.score)}</td>
            ${['dispatch', 'depart', 'arrive'].map(k => `<td class="mono" style="color:${COL[good(c[k], 95)]}">${nf(c[k])}</td>`).join('')}
            <td class="mono" style="color:${COL[good(c.exc, 3, 'lo')]}">${nf(c.exc)}</td>
            <td class="mono">${nf(c.share)}%${c.target !== null ? ` <span class="mut">／${c.target}%</span>` : ''}${c.target !== null && c.share !== null && Math.abs(c.share - c.target) >= 3 ? ` <span class="badge ${c.share > c.target ? 'y' : 'b'}">${c.share > c.target ? '超' : '低'} ${Math.round(Math.abs(c.share - c.target) * 10) / 10}</span>` : ''}</td></tr>`).join('') || '<tr><td class="mut">管理報表資料尚未產生</td></tr>'}</table>
          <div class="mut" style="font-size:11px;margin-top:6px">綜合＝準時派車、出車、配達三項平均</div></div>
        <div class="card"><div class="dbt">營收與成本（近 30 天）<a href="#reports" class="mut" style="margin-left:auto;font-size:12px">明細 ›</a></div>
          <div class="dbfin">${fin.filter(Boolean).map(k => { const d = k.value !== null && k.prev ? Math.round((+k.value - +k.prev) / Math.abs(+k.prev) * 1000) / 10 : null;
            const isPct = k.unit === '%';
            return `<div><div class="mut" style="font-size:12px">${esc(k.label)}</div><b style="font-size:20px;${k.kpi === 'margin' ? `color:${COL[good(+k.value, k.target)]}` : ''}">${isPct ? nf(k.value) + '%' : money(+k.value)}</b>
              <div style="font-size:11px" class="mut">${isPct ? `目標 ${k.target}%・前期 ${nf(k.prev)}%` : d === null ? '' : `比前 30 天 <span style="color:${(d > 0) === (k.better === 'hi') ? 'var(--g)' : 'var(--r)'}">${d > 0 ? '▲' : '▼'}${Math.abs(d)}%</span>`}</div></div>`; }).join('')}</div>
          ${mg ? `<div style="margin-top:12px"><div class="row" style="font-size:12px"><span class="mut">毛利率 vs 目標</span><span style="margin-left:auto" class="mono">${nf(mg.value)}% ／ ${mg.target}%</span></div>
            <div style="position:relative;height:10px;background:#eef0f4;border-radius:5px;margin-top:4px"><div style="height:100%;width:${Math.min(100, +mg.value / Math.max(30, mg.target * 1.5) * 100)}%;background:${COL[good(+mg.value, mg.target)]};border-radius:5px"></div>
            <div style="position:absolute;top:-3px;bottom:-3px;left:${mg.target / Math.max(30, mg.target * 1.5) * 100}%;width:2px;background:var(--ink)"></div></div></div>` : ''}
        </div>
      </div>

      <div class="card" style="margin-top:14px"><div class="dbt">團隊與專案<a href="#projects?tab=load" class="mut" style="margin-left:auto;font-size:12px">同仁負荷與 KPI ›</a></div>
        <div class="dbteam">
          <div><div class="mut" style="font-size:12px">進行中專案</div><b style="font-size:22px">${(projects || []).filter(p => p.status !== 'done').length}</b><div class="mut" style="font-size:11px">逾期 <span style="color:${pOver.length ? 'var(--r)' : 'inherit'}">${pOver.length}</span>・本週到期 ${pWeek.length}</div></div>
          <div><div class="mut" style="font-size:12px">未完成任務</div><b style="font-size:22px">${openT.length}</b><div class="mut" style="font-size:11px">逾期 <span style="color:${tOver.length ? 'var(--r)' : 'inherit'}">${tOver.length}</span></div></div>
          <div style="grid-column:span 2"><div class="mut" style="font-size:12px">負荷過度集中</div>
            ${crowd.length ? crowd.map(p => `<span class="badge r" style="margin:2px 4px 2px 0">${esc(p.n)}：${p.pa} 案・${p.ta} 項</span>`).join('') : '<b style="color:var(--g)">無</b>'}
            <div class="mut" style="font-size:11px;margin-top:4px">${pWeek.length ? '本週到期：' + esc(pWeek.map(p => `${p.name}（${p.owner || '—'}・${p.due_date.slice(5)}）`).join('、')) : '本週沒有到期的專案'}</div></div>
        </div></div>`;
  }
  await load();
  return load;
}
