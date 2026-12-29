/* app.js — screens of BTW Target. All numbers come from engine.js; this file only draws them,
   collects inputs and keeps the trial copy's data in this browser (the live site saves on the server). */
(function () {
  'use strict';
  const E = window.BtwTarget, I = window.BtwI18n, ST = window.BtwState, CFG = window.BTW_CONFIG || {};
  const LIVE = CFG.mode === 'live' && CFG.supabaseUrl && CFG.publishableKey;
  let D = LIVE ? { trial: false, branches: [], data: {}, monthsList: [], defaultMonth: '', calendar: {} } : window.BTW_DATA;
  const KEY = LIVE ? 'btw-target-live-v1' : 'btw-target-trial-v1';
  const clone = o => JSON.parse(JSON.stringify(o));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => new Date().toISOString().slice(0, 16).replace('T', ' ');

  function fresh() {
    return { lang: 'ar', theme: 'light', user: null, view: 'overview', month: D.defaultMonth, branch: D.branches[0] ? D.branches[0].code : '',
      settings: {}, settingsLog: [], inputs: {}, calendar: clone(D.calendar || {}), locks: {}, audit: [], roles: {}, products: clone(D.products || {}), people: [], sync: null };
  }
  // The live site keeps only screen preferences in this browser; its data lives on the server.
  const PREFS = ['lang', 'theme', 'view', 'month', 'branch'];
  function load() { try { const v = localStorage.getItem(KEY); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(LIVE ? Object.fromEntries(PREFS.map(k => [k, S[k]])) : S)); } catch (e) { /* storage blocked */ } }
  let S = Object.assign(fresh(), load() || {});
  if (LIVE) S.user = null;
  if (!LIVE && !D.monthsList.includes(S.month)) S.month = D.defaultMonth;
  let busy = false, flash = '';

  const t = k => (I[S.lang][k] !== undefined ? I[S.lang][k] : k);
  const eff = () => E.settingsWith(S.settings);
  const isAdmin = () => S.user && S.user.role === 'admin';
  const canSee = code => S.user && (S.user.role !== 'manager' || (S.user.branches || [S.user.branch]).includes(code));
  const bname = code => { const b = D.branches.find(x => x.code === code); return b ? (S.lang === 'ar' ? b.ar : b.en) : code; };
  const mlabel = k => { const [y, m] = k.split('-').map(Number); return I.months[S.lang][m - 1] + ' ' + y; };
  const fmt = n => (n == null || !isFinite(n) ? '—' : Math.round(n).toLocaleString('en-US'));
  const fmt2 = n => (n == null || !isFinite(n) ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const pct = (x, d = 1) => (x == null || !isFinite(x) ? '—' : (x * 100).toFixed(d) + '%');
  // exact percentage without rounding a 89.6% up to "90%" (a visit score must show what was counted)
  const pctX = x => (x == null || !isFinite(x) ? '—' : String(Math.round(x * 1000) / 10) + '%');
  const tf = (k, o) => t(k).replace(/\{(\w+)\}/g, (_, x) => (o[x] == null ? '' : o[x]));
  const SECTIONS = ['Coffee', 'Dessert', 'Bakery', 'Sandwich', 'Other'];
  const roleName = r => t(r === 'admin' ? 'roleAdmin' : r === 'manager' ? 'roleManager' : 'roleViewer');
  const userLabel = () => (S.user ? (S.user.name ? S.user.name + ' · ' : '') + roleName(S.user.role) + (S.user.role === 'manager' ? ' · ' + bname(S.user.branch) : '') : '');
  const byName = b => (b && typeof b === 'object' ? b.name || b.id : b || '');
  const detailText = d => (d == null ? '' : typeof d === 'string' ? d : JSON.stringify(d).replace(/[{}"]/g, ' ').replace(/\s+/g, ' ').slice(0, 300));

  /* ---------------- data for one branch-month ---------------- */
  function inputsOf(code, month) { return (S.inputs[code] && S.inputs[code][month]) || {}; }
  function evalOne(code, month) {
    const lock = S.locks[month];
    if (lock && lock.snapshot && lock.snapshot[code]) return Object.assign({ locked: true }, lock.snapshot[code]);
    return E.evaluateStored({ months: D.data[code] || {}, month, calendar: S.calendar[code] || [], inputs: inputsOf(code, month), settings: eff() });
  }
  const activeCal = code => (S.calendar[code] || []).filter(c => c.status !== 'voided');
  function statusOf(r) {
    if (r.closed) return ['neutral', t('closed')];
    if (r.upcoming) return ['neutral', t('notStarted')];
    if (!r.target.target) return ['neutral', t('noTarget')];
    if (!r.final) return ['warn', t('inProgress')];
    if (r.payout && r.payout.reason === 'cancelled_major_violation') return ['bad', t('cancelled')];
    return r.payout && r.payout.eligible ? ['good', t('eligible')] : ['bad', t('below')];
  }
  function achBar(a) {
    if (a == null) return '<span class="muted">—</span>';
    const gate = eff().payout.gate, w = Math.min(a, 1.2) / 1.2 * 100, cls = a >= 1 ? 'good' : a >= gate ? 'warn' : 'bad';
    return `<div class="ach"><div class="bar"><i class="${cls}" style="width:${w}%"></i><b style="inset-inline-start:${gate / 1.2 * 100}%"></b></div><span class="num">${pct(a)}</span></div>`;
  }

  /* ---------------- alerts ---------------- */
  function alertsFor(month) {
    const out = [];
    const list = D.monthsList.filter(k => k <= month).slice(-13);
    for (const b of D.branches) {
      if (!canSee(b.code)) continue;
      const m = D.data[b.code] || {};
      const cal = S.calendar[b.code] || [];
      for (const k of list) {
        const cur = m[k]; if (!cur || cal.some(c => c.month === k && c.status !== 'voided')) continue;
        const prev = [1, 2, 3].map(n => m[E.addMonths(k, -n)]).filter(x => x && x.sales.all > 0).map(x => x.sales.all).sort((a, b) => a - b);
        if (!prev.length) continue;
        const med = prev[Math.floor(prev.length / 2)];
        const full = cur.through && cur.through < E.daysIn(k) ? cur.sales.all / cur.through * E.daysIn(k) : cur.sales.all;
        if (full < med * 0.5) out.push({ kind: 'low', code: b.code, month: k, text: `${bname(b.code)} · ${mlabel(k)}: ${t('suggestLow')} (${fmt(cur.sales.all)} / ${fmt(med)})` });
      }
      const r = evalOne(b.code, month);
      if (r.missing && r.missing.length) out.push({ kind: 'missing', code: b.code, month, text: `${bname(b.code)} · ${mlabel(month)}: ${t('notEntered')}: ${r.missing.map(t).join('، ')}` });
      const sec = m[month] && m[month].sections && m[month].sections.all;
      if (sec && sec.Unclassified > 0) out.push({ kind: 'uncl', code: b.code, month, text: `${bname(b.code)}: unclassified ${fmt(sec.Unclassified)}` });
    }
    return out;
  }

  /* ---------------- shell ---------------- */
  const app = document.getElementById('app');
  function render() {
    document.documentElement.lang = S.lang; document.documentElement.dir = S.lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.dataset.theme = S.theme;
    document.title = 'BTW · ' + t('app');
    if (!S.user) { app.innerHTML = signin(); return; }
    const views = isAdmin() ? ['overview', 'board', 'branch', 'statement', 'inputs', 'products', 'calendar', 'settings', 'access', 'audit']
      : S.user.role === 'manager' ? ['branch', 'statement'] : ['overview', 'board', 'branch', 'statement', 'audit'];
    if (!LIVE) views.splice(views.indexOf('access'), views.includes('access') ? 1 : 0);
    if (!views.includes(S.view)) S.view = views[0];
    if (S.user.role === 'manager' && !canSee(S.branch)) S.branch = S.user.branch;
    if (!D.monthsList.includes(S.month)) S.month = D.defaultMonth;
    const body = { overview, board, branch: branchView, statement, inputs, products: productsView, calendar, settings, access, audit: auditView }[S.view]();
    app.innerHTML = `
      <header class="top"><div class="top-in">
        <a class="wordmark" href="#" data-act="home"><b>BTW</b><i>/BY, THE, WAY/</i></a>
        <span class="app-name">${t('app')}</span>
        <nav class="nav">${views.map(v => `<button data-act="view" data-v="${v}" ${S.view === v ? 'aria-current="page"' : ''}>${t(v)}</button>`).join('')}</nav>
        <span class="grow"></span>
        <div class="tools">
          <button class="btn ghost small" data-act="lang">${t('lang')}</button>
          <button class="btn ghost small" data-act="theme" aria-pressed="${S.theme === 'dark'}">${S.theme === 'dark' ? '☀' : '☾'}</button>
          <button class="btn ghost small" data-act="signout" title="${esc(userLabel())}">${t('signout')}</button>
        </div></div></header>
      <main class="main">${D.trial ? `<div class="banner noprint">${t('trial')}</div>` : ''}${flash ? `<div class="flag" role="status">${esc(flash)}</div>` : ''}${body}</main>`;
    flash = '';
  }
  function signin() {
    return `<div class="signin"><div class="card">
      <span class="big-word"><b>BTW</b><i>/BY, THE, WAY/</i></span>
      <h1>${t('app')}</h1>
      <p class="muted small">${t('signinHint')}</p>
      ${LIVE ? `<form id="loginForm" class="grid">
        <label class="field"><span>${t('code')}</span><input type="text" name="identifier" autocomplete="username" required></label>
        <label class="field"><span>${t('password')}</span><input type="password" name="password" autocomplete="current-password" required></label>
        <button class="btn" type="submit" ${busy ? 'disabled' : ''}>${t('enter')}</button></form>
        ${flash ? `<div class="flag" role="alert">${esc(flash)}</div>` : ''}` : `<label class="field"><span>${t('code')}</span><input type="text" disabled></label>
      <label class="field"><span>${t('password')}</span><input type="password" disabled></label>`}
      ${D.trial ? `<div class="flag">${t('trialAs')}</div>
        <div class="row"><button class="btn" data-act="as" data-role="admin">${t('roleAdmin')}</button>
        <button class="btn ghost" data-act="as" data-role="viewer">${t('roleViewer')}</button></div>
        <div class="row"><select id="asBranch">${D.branches.map(b => `<option value="${b.code}">${esc(bname(b.code))}</option>`).join('')}</select>
        <button class="btn ghost" data-act="as" data-role="manager">${t('roleManager')}</button></div>` : ''}
      <div class="row between"><button class="btn ghost small" data-act="lang">${t('lang')}</button><span class="serif muted">good times.</span></div>
    </div></div>`;
  }
  function monthPicker(id = 'month') {
    return `<label class="field"><span>${t('month')}</span><select data-ch="${id}">${D.monthsList.slice().reverse().map(k => `<option value="${k}" ${k === S.month ? 'selected' : ''}>${mlabel(k)}${S.locks[k] ? ' 🔒' : ''}</option>`).join('')}</select></label>`;
  }
  function branchPicker() {
    if (S.user.role === 'manager') return '';
    return `<label class="field"><span>${t('branch')}</span><select data-ch="branch">${D.branches.map(b => `<option value="${b.code}" ${b.code === S.branch ? 'selected' : ''}>${esc(bname(b.code))}</option>`).join('')}</select></label>`;
  }

  /* ---------------- overview ---------------- */
  function overview() {
    const rows = D.branches.map(b => ({ b, r: evalOne(b.code, S.month) }));
    const live = rows.filter(x => !x.r.closed && x.r.target.target);
    const sum = f => live.reduce((a, x) => a + (f(x.r) || 0), 0);
    const sales = sum(r => r.sales), tgt = sum(r => r.target.target);
    const pool = sum(r => r.payout && r.payout.gross), paid = sum(r => r.payout && r.payout.paid);
    const elig = live.filter(x => x.r.payout && x.r.payout.eligible).length;
    const ranked = live.slice().sort((a, b) => (b.r.achievement || 0) - (a.r.achievement || 0)).map(x => x.b.code);
    const anyThrough = rows.map(x => (D.data[x.b.code][S.month] || {}).through).find(Boolean);
    const inProg = anyThrough && anyThrough < E.daysIn(S.month);
    const prevK = E.addMonths(S.month, -1), lyK = E.addMonths(S.month, -12);
    const cmp = (code, k) => { const m = D.data[code][k]; if (!m || !anyThrough) return null; const days = Math.min(anyThrough, E.daysIn(k)); return m.sales[eff().salesBasis] * days / E.daysIn(k); };
    const al = alertsFor(S.month);
    return `
      <div class="row between"><div><p class="eyebrow">${t('overview')}</p><h1>${mlabel(S.month)}</h1>
        <p class="muted small">${anyThrough ? t('through') + ' ' + anyThrough + ' ' + mlabel(S.month) + ' · ' : ''}${t('dataNote')}</p>
        ${S.sync && S.sync[0] ? `<p class="small"><span class="pill ${S.sync[0].status === 'ok' ? 'good' : 'bad'}">${t('lastUpdate')}</span> ${esc(String(S.sync[0].finished_at || '').replace('T', ' ').slice(0, 16))} UTC${S.sync[0].status !== 'ok' ? ' · ' + esc(S.sync[0].note) : ''}</p>` : ''}</div>
        <div class="row">${monthPicker()}</div></div>
      <div class="grid kpis">
        ${kpi(t('sales'), fmt(sales), t('allBranches'))}${kpi(t('target'), fmt(tgt))}${kpi(t('achievement'), pct(tgt ? sales / tgt : null))}
        ${kpi(t('eligibleCount'), elig + ' / ' + live.length)}${kpi(t('pool'), fmt(pool), 'SAR')}${kpi(t('payable'), fmt(paid), 'SAR')}
      </div>
      <div class="tbl-wrap"><table>
        <thead><tr><th>${t('rank')}</th><th>${t('branch')}</th><th class="n">${t('sales')}</th><th class="n">${t('target')}</th><th>${t('achievement')}</th>
          ${inProg ? `<th class="n">${t('pace')}</th><th class="n">${t('forecast')}</th>` : ''}
          <th class="n">${t('vsPrev')}</th><th class="n">${t('vsLy')}</th><th class="n">${t('score')}</th><th>${t('status')}</th><th class="n">${t('payout')}</th></tr></thead>
        <tbody>${rows.map(({ b, r }) => {
          const [cls, st] = statusOf(r); const pr = cmp(b.code, prevK), ly = cmp(b.code, lyK);
          const ch = (a, c) => (c ? `<span class="${a >= c ? '' : 'muted'}">${(a >= c ? '+' : '') + pct(a / c - 1)}</span>` : '—');
          return `<tr class="click" data-act="open" data-code="${b.code}">
            <td class="num">${ranked.indexOf(b.code) >= 0 ? ranked.indexOf(b.code) + 1 : '—'}</td><td><b>${esc(bname(b.code))}</b></td>
            <td class="n">${r.closed ? '—' : fmt(r.sales)}</td><td class="n">${fmt(r.target.target)}</td><td>${r.closed ? '' : achBar(r.achievement)}</td>
            ${inProg ? `<td class="n">${r.forecast ? pct(r.forecast.pace) : '—'}</td><td class="n">${r.forecast ? fmt(r.forecast.expected) + ' <span class="muted">(' + pct(r.forecast.expectedAchievement, 0) + ')</span>' : '—'}</td>` : ''}
            <td class="n">${r.closed ? '—' : ch(r.sales, pr)}</td><td class="n">${r.closed ? '—' : ch(r.sales, ly)}</td>
            <td class="n">${r.closed || r.upcoming || !r.final ? '—' : fmt2(r.score.total)}</td><td><span class="pill ${cls}">${st}</span></td>
            <td class="n">${r.final && r.payout && r.payout.eligible ? fmt(r.payout.paid) : '—'}</td></tr>`;
        }).join('')}</tbody></table></div>
      <p class="note">${t('vsPrev')} / ${t('vsLy')}: ${t('approx')}.</p>
      <div class="card"><h2>${t('alerts')}</h2>${al.length ? al.map(a => `<div class="flag">${esc(a.text)}${a.kind === 'low' && isAdmin() ? ` <button class="btn ghost small" data-act="suggest" data-code="${a.code}" data-m="${a.month}">${t('apply')}: ${t('tAbnormal')}</button>` : ''}</div>`).join('') : `<p class="muted">${t('noAlerts')}</p>`}</div>`;
  }
  const kpi = (label, v, s = '') => `<div class="kpi"><span class="eyebrow">${label}</span><span class="v">${v}</span><span class="s">${s}</span></div>`;

  /* ---------------- branch ---------------- */
  function branchView() {
    const code = S.branch, r = evalOne(code, S.month), s = eff();
    const [cls, st] = statusOf(r);
    const p = r.target.parts;
    const lines = r.score.lines, f = r.score.facts, i = r.inputs || {};
    const scoreRow = (k, key, max, detail, entered = true) => `<tr><td>${t(k)}</td><td class="muted small">${entered ? detail : t('notEntered')}</td><td class="n"><b>${fmt2(lines[key])}</b> <span class="muted">${t('of')} ${max}</span></td></tr>`;
    return `
      <div class="row between"><div><p class="eyebrow">${t('branch')}</p><h1>${esc(bname(code))} <span class="pill ${cls}">${st}</span>${r.locked ? ` <span class="pill neutral">${t('locked')}</span>` : ''}</h1></div>
        <div class="row">${branchPicker()}${monthPicker()}</div></div>
      ${r.closed ? `<div class="card"><p>${t('closed')}</p></div>` : `
      <div class="grid kpis">${kpi(t('sales'), fmt(r.sales), r.upcoming ? '' : (D.data[code][S.month] || {}).through + ' / ' + E.daysIn(S.month))}${kpi(t('target'), fmt(r.target.target))}
        ${kpi(t('achievement'), pct(r.achievement))}${kpi(t('score'), r.upcoming ? '—' : fmt2(r.score.total) + ' / ' + r.score.max, r.final ? '' : t('provisional'))}
        ${kpi(t('payout'), r.payout && r.payout.eligible ? fmt(r.payout.paid) : '—', 'SAR')}</div>
      ${r.forecast ? `<div class="card"><h2>${t('fcTitle')}</h2><div class="grid kpis">
        ${r.forecast.low !== r.forecast.high ? kpi(t('fcLow'), fmt(r.forecast.low), pct(r.forecast.low / r.target.target, 0)) : ''}
        ${kpi(t('fcExp'), fmt(r.forecast.expected), pct(r.forecast.expectedAchievement, 0))}
        ${r.forecast.low !== r.forecast.high ? kpi(t('fcHigh'), fmt(r.forecast.high), pct(r.forecast.high / r.target.target, 0)) : ''}
        ${kpi(t('need95'), fmt(r.forecast.needDaily95), t('daysLeft') + ': ' + r.forecast.daysLeft)}${kpi(t('need100'), fmt(r.forecast.needDaily100))}</div>${r.forecast.low === r.forecast.high ? `<p class="note">${t('fcNote')}</p>` : ''}</div>` : ''}
      <div class="grid two">
        <div class="card"><h2>${t('targetHow')}</h2>${p ? `<div class="formula">
          <div class="ln"><span>${t('lyMonth')} (${mlabel(p.lyMonth)}) × ${pct(p.wLy, 0)}</span><span>${fmt(p.ly)} × ${p.wLy} = ${fmt(p.ly * p.wLy)}</span></div>
          <div class="ln"><span>${t('prevMonth')} (${mlabel(p.prevMonth)}) × ${pct(p.wPrev, 0)}</span><span>${fmt(p.prev)} × ${p.wPrev} = ${fmt(p.prev * p.wPrev)}</span></div>
          <div class="ln"><span>${t('blend')}</span><span>${fmt(p.base)}</span></div>
          <div class="ln"><span>${t('uplift')} ${pct(p.uplift, 1)}</span><span>${fmt(p.base)} × ${1 + p.uplift}</span></div>
          <div class="ln total"><span>${t('target')}</span><span>${fmt(r.target.target)}</span></div></div>
          ${r.target.notes.length ? `<p class="note">${r.target.notes.map(esc).join(' · ')}</p>` : ''}` : `<p>${r.target.status === 'manual' ? t('manualTarget') + ': ' + fmt(r.target.target) : t('noTarget')}</p>`}</div>
        <div class="card"><h2>${t('scoreHow')}</h2><div class="tbl-wrap"><table><tbody>
          ${scoreRow('kSales', 'sales', s.weights.sales, pct(r.achievement))}
          ${scoreRow('kMix', 'mix', s.weights.mix, `${t('share')} ${pct(r.mix.share)} · ${t('shareTarget')} ${pct(r.mix.target)}`)}
          ${scoreRow('kComplaints', 'complaints', s.weights.complaints, `${i.complaints} · ${t('complaintRate')} ${pct(f.complaintRate, 2)}`, i.complaints != null && i.complaints !== '')}
          ${scoreRow('kInspection', 'inspection', s.weights.inspection, `${t('lowest')} ${pctX(f.lowestInspection)}`, f.lowestInspection != null)}
          ${scoreRow('kMystery', 'mystery', s.weights.mystery, `${t('lowest')} ${pctX(f.lowestMystery)}`, f.lowestMystery != null)}
          ${scoreRow('kTraining', 'training', s.weights.training, pct(i.training / 100, 0), i.training != null && i.training !== '')}
          ${scoreRow('kViolations', 'violations', s.weights.violations, `${f.counted}${r.score.cancelled ? ' · ' + t('cancelled') : ''}`)}
          </tbody><tfoot><tr><td>${t('total')}</td><td></td><td class="n">${fmt2(r.score.total)} / ${r.score.max}</td></tr></tfoot></table></div></div>
      </div>
      ${sectionsCard(code, r)}
      ${pointsCard(r)}
      <div class="card chart"><h2>${t('history')}</h2>${chart(code)}</div>`}`;
  }
  // sales of one branch-month by section, on the sales basis of the settings
  function sectionsOf(code, month) {
    const m = (D.data[code] || {})[month], b = eff().salesBasis;
    const sec = m && m.sections && m.sections[b];
    if (!sec) return null;
    const keys = sec.Unclassified > 0 ? [...SECTIONS, 'Unclassified'] : SECTIONS;
    const total = keys.reduce((a, k) => a + (sec[k] || 0), 0);
    return { keys, sec, total };
  }
  function sectionsCard(code, r) {
    const x = sectionsOf(code, S.month); if (!x) return '';
    return `<div class="card"><h2>${t('boardSections')} <span class="tiny muted">${t('basisNow')}: ${t(eff().salesBasis === 'all' ? 'basisAll' : 'basisCashier')}</span></h2>
      <div class="tbl-wrap"><table><thead><tr><th>${t('section')}</th><th class="n">${t('sales')}</th><th class="n">${t('share')}</th></tr></thead><tbody>
      ${x.keys.map(k => `<tr${k === 'Unclassified' ? ' class="warnrow"' : ''}><td>${t(k)}</td><td class="n">${fmt(x.sec[k])}</td><td class="n">${pct(x.total ? x.sec[k] / x.total : null)}</td></tr>`).join('')}
      </tbody><tfoot><tr><td>${t('mixShare')}</td><td class="n">${t('shareTarget')} ${pct(r.mix.target)}</td><td class="n">${pct(r.mix.share)}</td></tr></tfoot></table></div></div>`;
  }

  /* ---------------- all branches in one table (like the monthly sheet) ---------------- */
  const SCORE_KEYS = [['sales', 'kSales'], ['mix', 'kMix'], ['complaints', 'kComplaints'], ['inspection', 'kInspection'], ['mystery', 'kMystery'], ['training', 'kTraining'], ['violations', 'kViolations']];
  // an item the branch has no input for yet shows "—", not a zero that looks like a result
  function entered(r, k) {
    const i = r.inputs || {}, f = r.score.facts || {}, has = v => v != null && v !== '';
    if (k === 'complaints') return has(i.complaints);
    if (k === 'training') return has(i.training);
    if (k === 'inspection') return f.lowestInspection != null;
    if (k === 'mystery') return f.lowestMystery != null;
    return true;
  }
  function boardRows() { return D.branches.filter(b => canSee(b.code)).map(b => ({ b, r: evalOne(b.code, S.month), x: sectionsOf(b.code, S.month) })); }
  function board() {
    const rows = boardRows(), w = eff().weights;
    const anyUncl = rows.some(({ x }) => x && x.sec.Unclassified > 0);
    const secKeys = anyUncl ? [...SECTIONS, 'Unclassified'] : SECTIONS;
    const tot = { sales: 0, target: 0, sec: Object.fromEntries(secKeys.map(k => [k, 0])) };
    const scoreBody = rows.map(({ b, r }) => {
      const [cls, st] = statusOf(r), show = !(r.closed || r.upcoming);
      if (!r.closed) { tot.sales += r.sales || 0; tot.target += r.target.target || 0; }
      return `<tr class="click" data-act="open" data-code="${b.code}"><td><b>${esc(bname(b.code))}</b></td>
        <td class="n">${r.closed ? '—' : fmt(r.sales)}</td><td class="n">${fmt(r.target.target)}</td><td class="n">${r.closed ? '—' : pct(r.achievement)}</td>
        ${SCORE_KEYS.map(([k]) => `<td class="n">${show && entered(r, k) ? fmt2(r.score.lines[k]) : `<span class="muted" title="${t('notEntered')}">—</span>`}</td>`).join('')}
        <td class="n"><b>${show ? fmt2(r.score.total) : '—'}</b>${show && !r.final ? ' <span class="tiny muted">*</span>' : ''}</td><td><span class="pill ${cls}">${st}</span></td>
        <td class="n">${r.final && r.payout && r.payout.eligible ? fmt(r.payout.paid) : '—'}</td></tr>`;
    }).join('');
    const secBody = rows.map(({ b, r, x }) => {
      if (x) secKeys.forEach(k => { tot.sec[k] += x.sec[k] || 0; });
      return `<tr><td><b>${esc(bname(b.code))}</b></td>${secKeys.map(k => `<td class="n${k === 'Unclassified' && x && x.sec[k] > 0 ? ' warn' : ''}">${x ? fmt(x.sec[k]) : '—'}</td>`).join('')}
        <td class="n">${x ? fmt(x.total) : '—'}</td><td class="n">${pct(r.mix.share)}</td><td class="n">${pct(r.mix.target)}</td><td class="n">${fmt2(r.score.lines.mix)}</td></tr>`;
    }).join('');
    const secAll = secKeys.reduce((a, k) => a + tot.sec[k], 0);
    return `
      <div class="row between"><div><p class="eyebrow">${t('board')}</p><h1>${mlabel(S.month)}</h1>
        <p class="muted small">${t('basisNow')}: ${t(eff().salesBasis === 'all' ? 'basisAll' : 'basisCashier')} · * ${t('provisional')}</p></div>
        <div class="row noprint">${monthPicker()}<button class="btn ghost" data-act="boardcsv">${t('exportCsv')}</button></div></div>
      <div class="card"><h2>${t('boardScore')}</h2><div class="tbl-wrap"><table class="sheet"><thead><tr><th>${t('branch')}</th><th class="n">${t('sales')}</th><th class="n">${t('target')}</th><th class="n">${t('achievement')}</th>
        ${SCORE_KEYS.map(([k, label]) => `<th class="n">${t(label)}<br><span class="tiny">${t('of')} ${w[k]}</span></th>`).join('')}
        <th class="n">${t('total')}<br><span class="tiny">${t('of')} ${Object.values(w).reduce((a, v) => a + v, 0)}</span></th><th>${t('status')}</th><th class="n">${t('payable')}</th></tr></thead>
        <tbody>${scoreBody}</tbody><tfoot><tr><td>${t('total')}</td><td class="n">${fmt(tot.sales)}</td><td class="n">${fmt(tot.target)}</td><td class="n">${pct(tot.target ? tot.sales / tot.target : null)}</td><td colspan="${SCORE_KEYS.length + 3}"></td></tr></tfoot></table></div></div>
      <div class="card"><h2>${t('boardSections')}</h2><div class="tbl-wrap"><table class="sheet"><thead><tr><th>${t('branch')}</th>${secKeys.map(k => `<th class="n">${t(k)}</th>`).join('')}
        <th class="n">${t('total')}</th><th class="n">${t('mixShare')}</th><th class="n">${t('shareTarget')}</th><th class="n">${t('kMix')}<br><span class="tiny">${t('of')} ${w.mix}</span></th></tr></thead>
        <tbody>${secBody}</tbody><tfoot><tr><td>${t('total')}</td>${secKeys.map(k => `<td class="n">${fmt(tot.sec[k])}</td>`).join('')}<td class="n">${fmt(secAll)}</td>
        <td class="n">${pct(secAll ? (tot.sec.Dessert + tot.sec.Bakery + tot.sec.Sandwich) / secAll : null)}</td><td colspan="2"></td></tr></tfoot></table></div></div>`;
  }
  function boardCsv() {
    const head = ['month', 'branch_code', 'branch', 'sales', 'target', 'achievement', ...SCORE_KEYS.map(([k]) => 'score_' + k), 'score_total', 'paid', ...SECTIONS.map(k => 'sales_' + k.toLowerCase()), 'sales_unclassified', 'mix_share', 'mix_target'];
    const lines = boardRows().map(({ b, r, x }) => [S.month, b.code, bname(b.code), Math.round(r.sales || 0), Math.round(r.target.target || 0), r.achievement == null ? '' : r.achievement.toFixed(4),
      ...SCORE_KEYS.map(([k]) => r.score.lines[k]), r.score.total, r.payout && r.final ? r.payout.paid : '', ...SECTIONS.map(k => (x ? Math.round(x.sec[k] || 0) : '')), x ? Math.round(x.sec.Unclassified || 0) : '',
      r.mix.share == null ? '' : r.mix.share.toFixed(4), r.mix.target == null ? '' : r.mix.target.toFixed(4)]);
    return [head, ...lines].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  }

  /* ---------------- products and their sections ---------------- */
  let prodFilter = '';
  const prodDraft = {};
  function productsView() {
    const codes = D.branches.filter(b => canSee(b.code)).map(b => b.code);
    const list = {};
    let anyItems = false;
    for (const code of codes) {
      const m = (D.data[code] || {})[S.month] || {};
      if (Array.isArray(m.items)) anyItems = true;
      for (const [sku, name, all, cashier] of m.items || []) {
        const p = list[sku] = list[sku] || { sku, name: '', all: 0, cashier: 0, by: {} };
        if (name) p.name = name;
        p.all += all || 0; p.cashier += cashier || 0; p.by[code] = (p.by[code] || 0) + (all || 0);
      }
      for (const u of m.unknown || []) { const p = list[u.sku] = list[u.sku] || { sku: u.sku, name: u.name || '', all: 0, cashier: 0, by: {}, fromUnknown: true }; if (!p.name) p.name = u.name || ''; if (p.fromUnknown) { p.all += u.sales || 0; p.by[code] = (p.by[code] || 0) + (u.sales || 0); } }
    }
    const secOf = sku => prodDraft[sku] || S.products[sku] || '';
    const sold = Object.values(list);
    const unsold = Object.keys(S.products).filter(k => !list[k]).sort();
    const pass = sku => !prodFilter || (prodFilter === 'Unclassified' ? !secOf(sku) : secOf(sku) === prodFilter);
    const rows = sold.filter(p => pass(p.sku)).sort((a, b) => (!secOf(a.sku) === !secOf(b.sku) ? b.all - a.all : !secOf(a.sku) ? -1 : 1));
    const uncl = sold.filter(p => !secOf(p.sku)).length;
    const dirty = Object.keys(prodDraft).length;
    const pick = sku => `<select data-sku="${esc(sku)}" class="${secOf(sku) ? '' : 'bad'}">${secOf(sku) ? '' : `<option value="">${t('Unclassified')}</option>`}${SECTIONS.map(k => `<option value="${k}" ${secOf(sku) === k ? 'selected' : ''}>${t(k)}</option>`).join('')}</select>`;
    const totAll = rows.reduce((a, p) => a + p.all, 0);
    return `
      <div class="row between"><div><p class="eyebrow">${t('products')}</p><h1>${t('products')} · ${mlabel(S.month)}</h1><p class="muted small">${t('prodHint')}</p></div>
        <div class="row">${monthPicker()}<label class="field"><span>${t('section')}</span><select data-ch="prodFilter"><option value="">${t('allSections')}</option>
          ${[...SECTIONS, 'Unclassified'].map(k => `<option value="${k}" ${prodFilter === k ? 'selected' : ''}>${t(k)}</option>`).join('')}</select></label>
          <button class="btn" data-act="prodsave" ${dirty ? '' : 'disabled'}>${t('save')}${dirty ? ' (' + dirty + ')' : ''}</button></div></div>
      ${!anyItems ? `<p class="flag">${t('prodNoItems')}</p>` : ''}
      ${uncl ? `<p class="flag">${t('prodUncl')} (${uncl})</p>` : ''}
      ${dirty ? `<p class="flag">${t('unsaved')}: ${dirty}</p>` : ''}
      <div class="tbl-wrap"><table class="sheet"><thead><tr><th>${t('sku')}</th><th>${t('product')}</th><th>${t('section')}</th><th class="n">${t('sales')}</th>
        ${codes.map(c => `<th class="n">${esc(bname(c))}</th>`).join('')}</tr></thead><tbody>
        ${rows.length ? rows.map(p => `<tr><td class="num tiny">${esc(p.sku)}</td><td>${esc(p.name) || '<span class="muted">—</span>'}</td><td>${pick(p.sku)}</td><td class="n"><b>${fmt(p.all)}</b></td>
          ${codes.map(c => `<td class="n">${p.by[c] ? fmt(p.by[c]) : '<span class="muted">—</span>'}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${4 + codes.length}" class="muted">—</td></tr>`}
        </tbody>${rows.length ? `<tfoot><tr><td colspan="3">${t('total')}</td><td class="n">${fmt(totAll)}</td>${codes.map(c => `<td class="n">${fmt(rows.reduce((a, p) => a + (p.by[c] || 0), 0))}</td>`).join('')}</tr></tfoot>` : ''}</table></div>
      ${unsold.filter(pass).length ? `<div class="card"><h2>${t('noSalesMonth')}</h2><div class="tbl-wrap"><table><thead><tr><th>${t('sku')}</th><th>${t('section')}</th></tr></thead><tbody>
        ${unsold.filter(pass).map(k => `<tr><td class="num tiny">${esc(k)}</td><td>${pick(k)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
  }

  function pointsCard(r) {
    const p = r.payout; if (!p || r.upcoming) return '';
    if (!p.eligible) return `<div class="card"><h2>${t('pointsSplit')}</h2><p>${p.reason === 'cancelled_major_violation' ? t('cancelled') : t('gateMiss')}</p></div>`;
    return `<div class="card"><h2>${t('pointsSplit')}</h2>
      <div class="formula"><div class="ln"><span>${t('poolCalc')}</span><span>${fmt(r.sales)} × ${pct(p.poolRate, 0)} × ${pct(p.scorePct)} = ${fmt2(p.gross)}</span></div>
      <div class="ln"><span>${t('pointValue')}</span><span>${fmt2(p.gross)} ÷ ${p.totalPoints} = ${fmt2(p.pointValue)}</span></div>
      <div class="ln"><span>${t('payoutPct')}</span><span>${pct(p.payoutPct, 0)}</span></div></div>
      <div class="tbl-wrap"><table><thead><tr><th>${t('role')}</th><th class="n">${t('points')}</th><th class="n">${t('count')}</th><th class="n">${t('each')}</th><th class="n">${t('sum')}</th></tr></thead>
      <tbody>${p.lines.map(l => `<tr><td>${t(l.role)}</td><td class="n">${l.points}</td><td class="n">${l.count}</td><td class="n">${fmt(l.each)}</td><td class="n">${fmt(l.total)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>${t('payable')}</td><td></td><td></td><td></td><td class="n">${fmt(p.paid)}</td></tr><tr><td>${t('retained')}</td><td></td><td></td><td></td><td class="n">${fmt(p.retained)}</td></tr></tfoot></table></div></div>`;
  }
  function chart(code) {
    const ks = Array.from({ length: 13 }, (_, n) => E.addMonths(S.month, n - 12)).filter(k => (D.data[code] || {})[k] || D.monthsList.includes(k));
    const pts = ks.map(k => { const r = evalOne(code, k); return { k, a: r.closed ? 0 : r.sales, tg: r.target.target || 0, ok: r.achievement >= eff().payout.gate }; });
    const max = Math.max(1, ...pts.map(x => Math.max(x.a, x.tg))) * 1.08;
    const W = 720, H = 240, pl = 8, pb = 26, bw = (W - pl * 2) / ks.length;
    const y = v => H - pb - v / max * (H - pb - 10);
    const ink = getComputedStyle(document.documentElement).getPropertyValue('--ink') || '#121314';
    const bars = pts.map((x, n) => {
      const cx = pl + n * bw;
      return `<rect x="${cx + bw * .18}" y="${y(x.a)}" width="${bw * .64}" height="${H - pb - y(x.a)}" fill="${x.ok ? 'var(--good)' : 'var(--ink)'}" opacity="${x.ok ? 1 : .8}"><title>${mlabel(x.k)}: ${fmt(x.a)} / ${fmt(x.tg)}</title></rect>
        ${x.tg ? `<line x1="${cx + bw * .08}" x2="${cx + bw * .92}" y1="${y(x.tg)}" y2="${y(x.tg)}" stroke="var(--ochre)" stroke-width="3"/>` : ''}
        <text x="${cx + bw / 2}" y="${H - 8}" font-size="11" text-anchor="middle" fill="var(--muted)">${I.months[S.lang][Number(x.k.slice(5)) - 1].slice(0, S.lang === 'ar' ? 6 : 3)}</text>`;
    }).join('');
    void ink;
    return `<div dir="ltr"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t('history')}"><line x1="0" x2="${W}" y1="${H - pb}" y2="${H - pb}" stroke="var(--line)"/>${bars}</svg></div>
      <div class="legend"><span><i style="background:var(--ink)"></i>${t('actual')}</span><span><i style="background:var(--good)"></i>${t('eligible')}</span><span><i style="background:var(--ochre)"></i>${t('target')}</span></div>`;
  }

  /* ---------------- statement ---------------- */
  function statementRows() {
    return D.branches.filter(b => canSee(b.code)).map(b => ({ b, r: evalOne(b.code, S.month) }));
  }
  function statement() {
    const rows = statementRows(), lock = S.locks[S.month];
    const tot = { paid: 0, retained: 0, ck: 0, ro: 0 };
    const body = rows.map(({ b, r }) => {
      const p = r.payout, L = role => (p && p.lines.find(l => l.role === role)) || { each: 0, count: 0, total: 0 };
      if (p && r.final) { tot.paid += p.paid; tot.retained += p.retained; tot.ck += L('centralKitchen').total; tot.ro += L('roastery').total; }
      const [cls, st] = statusOf(r);
      return `<tr><td><b>${esc(bname(b.code))}</b></td><td class="n">${r.closed ? '—' : fmt(r.sales)}</td><td class="n">${fmt(r.target.target)}</td><td class="n">${pct(r.achievement)}</td>
        <td class="n">${r.upcoming || r.closed || !r.final ? '—' : fmt2(r.score.total)}</td><td><span class="pill ${cls}">${st}</span></td><td class="n">${p && r.final ? fmt2(p.gross) : '—'}</td><td class="n">${p ? pct(p.payoutPct, 0) : '—'}</td>
        <td class="n">${p && p.eligible ? fmt2(p.pointValue) : '—'}</td><td class="n">${p && p.eligible ? fmt(L('manager').each) : '—'}</td>
        <td class="n">${p && p.eligible ? fmt(L('staff').each) + ' × ' + L('staff').count : '—'}</td><td class="n">${p && p.eligible ? fmt(L('centralKitchen').each) : '—'}</td>
        <td class="n">${p && p.eligible ? fmt(L('roastery').each) : '—'}</td><td class="n"><b>${p ? fmt(p.paid) : '—'}</b></td></tr>`;
    }).join('');
    return `
      <div class="row between"><div><p class="eyebrow">${t('statement')}</p><h1>${mlabel(S.month)}</h1>${lock ? `<p class="flag">${t('lockedNote')} ${esc(String(lock.at).replace('T', ' ').slice(0, 16))} · ${esc(byName(lock.by))}</p>` : ''}</div>
        <div class="row noprint">${monthPicker()}<button class="btn ghost" data-act="csv">${t('exportCsv')}</button>${embedded ? '' : `<button class="btn ghost" data-act="print">${t('print')}</button>`}
        ${isAdmin() ? (lock ? `<button class="btn ghost" data-act="unlock">${t('unlock')}</button>` : `<button class="btn" data-act="lock">${t('lock')}</button>`) : ''}</div></div>
      <div class="tbl-wrap"><table><thead><tr><th>${t('branch')}</th><th class="n">${t('sales')}</th><th class="n">${t('target')}</th><th class="n">${t('achievement')}</th><th class="n">${t('score')}</th><th>${t('status')}</th>
        <th class="n">${t('pool')}</th><th class="n">${t('payoutPct')}</th><th class="n">${t('pointValue')}</th><th class="n">${t('manager')}</th><th class="n">${t('staff')}</th><th class="n">${t('centralKitchen')}</th><th class="n">${t('roastery')}</th><th class="n">${t('payable')}</th></tr></thead>
        <tbody>${body}</tbody><tfoot><tr><td>${t('total')}</td><td colspan="12"></td><td class="n">${fmt(tot.paid)}</td></tr></tfoot></table></div>
      <div class="grid kpis">${kpi(t('payable'), fmt(tot.paid), 'SAR')}${kpi(t('centralKitchen'), fmt(tot.ck), t('centralTotals'))}${kpi(t('roastery'), fmt(tot.ro), t('centralTotals'))}${kpi(t('retained'), fmt(tot.retained), 'SAR')}</div>`;
  }
  function csvText() {
    const rows = statementRows();
    const head = ['month', 'branch_code', 'branch', 'sales', 'target', 'achievement', 'score', 'eligible', 'pool', 'payout_pct', 'point_value', 'manager_each', 'staff_each', 'staff_count', 'kitchen', 'roastery', 'paid', 'retained'];
    const lines = rows.map(({ b, r }) => {
      const p = r.payout || { lines: [] }, L = role => p.lines.find(l => l.role === role) || {};
      return [S.month, b.code, bname(b.code), Math.round(r.sales), Math.round(r.target.target || 0), r.achievement == null ? '' : r.achievement.toFixed(4), r.score.total, p.eligible ? 1 : 0, p.gross || 0, p.payoutPct == null ? '' : p.payoutPct,
        p.pointValue || 0, L('manager').each || 0, L('staff').each || 0, L('staff').count || 0, L('centralKitchen').each || 0, L('roastery').each || 0, p.paid || 0, p.retained || 0];
    });
    return [head, ...lines].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  }
  function download(body, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + body], { type: 'text/csv;charset=utf-8' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }
  function csv() { download(csvText(), `btw-points-${S.month}.csv`); }

  /* ---------------- monthly input ---------------- */
  function inputs() {
    const code = S.branch, i = inputsOf(code, S.month), lock = S.locks[S.month];
    const dis = lock ? 'disabled' : '';
    const s = eff(), w = s.weights, th = s.thresholds, pts = s.payout.points;
    const p0 = x => String(Math.round(x * 10000) / 100) + '%';
    // one dropdown per visit, 1 to 100; an older value with decimals stays selectable as it was saved
    const visitSel = (name, n, v) => {
      const has = v != null && v !== '';
      const opts = Array.from({ length: 100 }, (_, k) => 100 - k);
      if (has && !opts.includes(Number(v))) opts.push(Number(v)), opts.sort((a, b) => b - a);
      return `<label class="field visit"><span>${t('visitN')} ${n + 1}</span><select name="${name}${n}" ${dis}><option value="">—</option>
        ${opts.map(o => `<option value="${o}" ${has && Number(v) === o ? 'selected' : ''}>${o}%</option>`).join('')}</select></label>`;
    };
    const visits = (name, arr, weight, label) => {
      const vals = (arr || []).filter(x => x != null && x !== '').map(Number);
      const low = vals.length ? Math.min(...vals) / 100 : null;
      const got = low == null ? 0 : low >= th.visitFull ? weight : low >= th.visitHalf ? weight / 2 : 0;
      return `<fieldset class="field box"><legend>${t(label)}</legend>
        <p class="hint">${tf('hVisits', { f: p0(th.visitFull), h: p0(th.visitHalf), w: weight })}</p>
        <div class="row">${[0, 1, 2, 3].map(n => visitSel(name, n, arr && arr[n])).join('')}</div>
        ${low != null ? `<p class="hint"><b>${tf('hVisitsNow', { v: pctX(low), p: fmt2(got), w: weight })}</b></p>` : ''}</fieldset>`;
    };
    const box = (label, hint, input) => `<label class="field box"><span>${t(label)}</span><span class="hint">${hint}</span>${input}</label>`;
    const vio = i.violations || [];
    return `
      <div class="row between"><div><p class="eyebrow">${t('inputs')}</p><h1>${esc(bname(code))} · ${mlabel(S.month)}</h1></div><div class="row">${branchPicker()}${monthPicker()}</div></div>
      ${lock ? `<p class="flag">${t('lockedNote')}</p>` : ''}
      <form class="card" id="inForm">
        <div class="boxes">
          ${box('managers', tf('hManagers', { p: pts.manager }), `<input type="number" min="0" step="1" name="managers" value="${i.managers == null ? 1 : i.managers}" ${dis}>`)}
          ${box('staffCount', tf('hStaff', { p: pts.staff }), `<input type="number" min="0" step="1" name="staff" value="${i.staff == null ? '' : i.staff}" ${dis}>`)}
          ${box('payoutPct', t('hPayout'), `<input type="number" min="0" max="100" step="1" name="payoutPct" value="${i.payoutPct == null ? 100 : i.payoutPct}" ${dis}>`)}
          ${box('complaints', tf('hComplaints', { f: p0(th.complaintsFull), h: p0(th.complaintsHalf), w: w.complaints }), `<input type="number" min="0" step="1" name="complaints" value="${i.complaints == null ? '' : i.complaints}" ${dis}>`)}
          ${box('training', tf('hTraining', { m: p0(th.trainingMin), w: w.training }) + ' ' + t('trainingAuto'), `<input type="number" min="0" max="100" step="0.1" name="training" value="${i.training == null ? '' : i.training}" ${dis}>`)}
        </div>
        ${visits('insp', i.inspections, w.inspection, 'inspections')}
        ${visits('mys', i.mysteries, w.mystery, 'mysteries')}
        ${lock ? '' : `<div class="row"><button class="btn" type="submit">${t('save')}</button></div>`}
      </form>
      <div class="card"><h2>${t('violations')}</h2>
        <div class="tbl-wrap"><table><thead><tr><th>${t('vDate')}</th><th>${t('vDesc')}</th><th>${t('vSev')}</th><th>${t('vStaff')}</th><th>${t('status')}</th><th></th></tr></thead><tbody>
        ${vio.length ? vio.map((v, n) => `<tr><td>${esc(v.date)}</td><td>${esc(v.desc)}</td><td>${t(v.severity)}</td><td>${t(v.staff ? 'yes' : 'no')}</td>
          <td>${v.status === 'voided' ? `<span class="pill neutral">${t('voided')}</span> <span class="tiny muted">${esc(v.voidReason)}</span>` : `<span class="pill warn">${t('active')}</span>`}</td>
          <td>${v.status !== 'voided' && !lock ? `<button class="btn ghost small" data-act="void" data-n="${n}">${t('remove')}</button>` : ''}</td></tr>`).join('') : `<tr><td colspan="6" class="muted">—</td></tr>`}
        </tbody></table></div>
        ${lock ? '' : `<form class="row" id="vForm"><input type="date" name="date" required><input type="text" name="desc" placeholder="${t('vDesc')}" required>
          <select name="severity"><option value="minor">${t('minor')}</option><option value="major">${t('major')}</option></select>
          <select name="staff"><option value="1">${t('vStaff')} ${t('yes')}</option><option value="0">${t('vStaff')} ${t('no')}</option></select>
          <button class="btn" type="submit">${t('add')}</button></form>`}
      </div>`;
  }

  /* ---------------- calendar ---------------- */
  function calendar() {
    const code = S.branch, list = S.calendar[code] || [];
    const typeName = ty => t({ closure: 'tClosure', abnormal: 'tAbnormal', factor: 'tFactor', manual_target: 'tManual' }[ty]);
    return `
      <div class="row between"><div><p class="eyebrow">${t('calendar')}</p><h1>${esc(bname(code))}</h1></div><div class="row">${branchPicker()}</div></div>
      <div class="tbl-wrap"><table><thead><tr><th>${t('month')}</th><th>${t('calType')}</th><th>${t('fromDay')}</th><th>${t('toDay')}</th><th>${t('value')}</th><th>${t('reason')}</th><th>${t('status')}</th><th></th></tr></thead><tbody>
        ${list.length ? list.map((c, n) => `<tr><td>${mlabel(c.month)}</td><td>${typeName(c.type)}${c.suggested ? ` <span class="pill warn">${t('suggested')}</span>` : ''}</td><td>${c.fromDay || ''}</td><td>${c.toDay || ''}</td>
          <td class="num">${c.value == null ? '' : c.type === 'manual_target' ? fmt(c.value) : c.value}</td><td>${esc(c.reason)}</td>
          <td>${c.status === 'voided' ? `<span class="pill neutral">${t('voided')}</span>` : `<span class="pill good">${t('active')}</span>`}</td>
          <td>${c.status !== 'voided' ? `<button class="btn ghost small" data-act="calvoid" data-n="${n}">${t('remove')}</button>` : ''}</td></tr>`).join('') : `<tr><td colspan="8" class="muted">—</td></tr>`}
      </tbody></table></div>
      <form class="card" id="calForm"><h2>${t('add')}</h2><div class="row">
        <label class="field"><span>${t('month')}</span><select name="month">${D.monthsList.slice().reverse().map(k => `<option value="${k}">${mlabel(k)}</option>`).join('')}</select></label>
        <label class="field"><span>${t('calType')}</span><select name="type"><option value="closure">${t('tClosure')}</option><option value="abnormal">${t('tAbnormal')}</option><option value="factor">${t('tFactor')}</option><option value="manual_target">${t('tManual')}</option></select></label>
        <label class="field"><span>${t('fromDay')}</span><input type="number" name="fromDay" min="1" max="31"></label>
        <label class="field"><span>${t('toDay')}</span><input type="number" name="toDay" min="1" max="31"></label>
        <label class="field"><span>${t('value')}</span><input type="number" name="value" step="any"></label>
        <label class="field"><span>${t('reason')}</span><input type="text" name="reason" required></label>
      </div><div class="row"><button class="btn" type="submit">${t('add')}</button></div></form>`;
  }

  /* ---------------- settings ---------------- */
  const FIELDS = [
    ['sTarget', [['target.weightLastYear', 'sWeightsLy', 0.01], ['target.weightPrevMonth', 'sWeightsPrev', 0.01], ['target.uplift', 'sUplift', 0.005], ['mix.uplift', 'sMixUplift', 0.005]]],
    ['sWeights', [['weights.sales', 'kSales', 1], ['weights.mix', 'kMix', 1], ['weights.complaints', 'kComplaints', 1], ['weights.inspection', 'kInspection', 1], ['weights.mystery', 'kMystery', 1], ['weights.training', 'kTraining', 1], ['weights.violations', 'kViolations', 1]]],
    ['sThresholds', [['thresholds.salesFull', 'thSalesFull', 0.01], ['thresholds.salesHalf', 'thSalesHalf', 0.01], ['thresholds.complaintsFull', 'thCompFull', 0.0005], ['thresholds.complaintsHalf', 'thCompHalf', 0.0005], ['thresholds.visitFull', 'thVisitFull', 0.01], ['thresholds.visitHalf', 'thVisitHalf', 0.01], ['thresholds.trainingMin', 'thTrainMin', 0.01]]],
    ['sPayout', [['payout.gate', 'sGate', 0.01], ['payout.poolRate', 'sPool', 0.001], ['payout.points.manager', 'manager', 0.5], ['payout.points.staff', 'staff', 0.5], ['payout.points.centralKitchen', 'centralKitchen', 0.5], ['payout.points.roastery', 'roastery', 0.5], ['payout.round', 'sRound', 1]]]
  ];
  const getP = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  function settings() {
    const s = eff();
    const wsum = Object.values(s.weights).reduce((a, b) => a + b, 0);
    return `
      <div><p class="eyebrow">${t('settings')}</p><h1>${t('settings')}</h1></div>
      <form class="grid two" id="setForm">
        <div class="card"><h2>${t('sBasis')}</h2><select name="salesBasis"><option value="all" ${s.salesBasis === 'all' ? 'selected' : ''}>${t('basisAll')}</option><option value="cashier" ${s.salesBasis === 'cashier' ? 'selected' : ''}>${t('basisCashier')}</option></select></div>
        ${FIELDS.map(([title, fs]) => `<div class="card"><h2>${t(title)}${title === 'sWeights' ? ` <span class="pill ${wsum === 100 ? 'good' : 'bad'}">${wsum}</span>` : ''}</h2><div class="row">
          ${fs.map(([path, label, step]) => `<label class="field"><span>${t(label)} <span class="tiny">${path.split('.').pop()}</span></span><input type="number" step="${step}" name="${path}" value="${getP(s, path)}"></label>`).join('')}</div></div>`).join('')}
        <div class="card"><div class="row"><button class="btn" type="submit">${t('save')}</button></div></div>
      </form>
      <div class="card"><h2>${t('settingsLog')}</h2><ul class="log">${S.settingsLog.length ? S.settingsLog.map(l => `<li><b>${esc(l.key)}</b>: ${esc(l.old)} → ${esc(l.new)} · <span class="muted">${esc(byName(l.by))} · ${esc(String(l.at).replace('T', ' ').slice(0, 16))}</span></li>`).join('') : '<li class="muted">—</li>'}</ul></div>`;
  }

  function access() {
    const people = (S.people || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const rows = people.map(p => {
      const r = p.trainingRole === 'admin' ? { role: 'admin', branches: [], auto: true } : S.roles[p.id];
      return `<tr><td>${esc(p.name)}</td><td class="num">${esc(p.code)}</td><td>${r ? `<span class="pill ${r.role === 'admin' ? 'good' : 'neutral'}">${roleName(r.role)}</span>${r.auto ? ` <span class="tiny muted">${t('autoAdmin')}</span>` : ''}` : '<span class="muted">—</span>'}</td>
        <td>${r && r.branches && r.branches.length ? r.branches.map(c => `<span class="chip">${esc(bname(c))}</span>`).join(' ') : ''}</td></tr>`;
    }).join('');
    return `<div><p class="eyebrow">${t('access')}</p><h1>${t('access')}</h1><p class="muted small">${t('accessHint')}</p></div>
      <form class="card" id="roleForm"><div class="row">
        <label class="field"><span>${t('person')}</span><select name="userId" required>${people.filter(p => p.trainingRole !== 'admin').map(p => `<option value="${esc(p.id)}">${esc(p.name)} · ${esc(p.code)}</option>`).join('')}</select></label>
        <label class="field"><span>${t('role')}</span><select name="role"><option value="manager">${t('roleManager')}</option><option value="admin">${t('roleAdmin')}</option><option value="viewer">${t('roleViewer')}</option><option value="none">${t('noRole')}</option></select></label>
      </div><div class="chips">${D.branches.map(b => `<label class="chip"><input type="checkbox" name="branches" value="${esc(b.code)}"> ${esc(bname(b.code))}</label>`).join('')}</div>
      <div class="row"><button class="btn" type="submit">${t('save')}</button></div></form>
      <div class="tbl-wrap"><table><thead><tr><th>${t('person')}</th><th>${t('code')}</th><th>${t('role')}</th><th>${t('branch')}</th></tr></thead><tbody>${rows || '<tr><td colspan="4" class="muted">—</td></tr>'}</tbody></table></div>`;
  }
  function auditView() {
    return `<div><p class="eyebrow">${t('audit')}</p><h1>${t('audit')}</h1></div>
      <div class="tbl-wrap"><table><thead><tr><th>${t('when')}</th><th>${t('who')}</th><th>${t('what')}</th><th></th></tr></thead><tbody>
      ${S.audit.length ? S.audit.map(a => `<tr><td class="num">${esc(String(a.at).replace('T', ' ').slice(0, 16))}</td><td>${esc(byName(a.by))}</td><td>${esc(a.action)}</td><td class="small muted">${esc(detailText(a.detail))}</td></tr>`).join('') : '<tr><td colspan="4" class="muted">—</td></tr>'}
      </tbody></table></div>`;
  }

  /* ---------------- events ---------------- */
  // In-page dialog: works where window.prompt is blocked (embedded previews).
  function ask(msg, text) {
    return new Promise(done => {
      const box = document.createElement('div');
      box.className = 'dlg';
      box.innerHTML = `<div class="card" role="dialog" aria-modal="true"><h2>${esc(msg)}</h2>
        ${text != null ? `<textarea rows="8" readonly>${esc(text)}</textarea>` : '<input type="text" id="dlgIn">'}
        <div class="row"><button class="btn" data-ok>${text != null ? t('copy') : t('save')}</button><button class="btn ghost" data-no>${t('cancel')}</button></div></div>`;
      document.body.appendChild(box);
      const inp = box.querySelector('input,textarea'); inp.focus();
      const close = v => { box.remove(); done(v); };
      box.addEventListener('click', ev => {
        if (ev.target.closest('[data-no]') || ev.target === box) close(null);
        else if (ev.target.closest('[data-ok]')) {
          if (text != null) { try { navigator.clipboard.writeText(text).catch(() => {}); } catch (e) { /* copy by hand */ } inp.select(); close('ok'); }
          else { const v = inp.value.trim(); if (v) close(v); else inp.focus(); }
        }
      });
      box.addEventListener('keydown', ev => { if (ev.key === 'Escape') close(null); if (ev.key === 'Enter' && text == null) box.querySelector('[data-ok]').click(); });
    });
  }
  const embedded = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();

  /* ---------------- talking to the server (live) ---------------- */
  const SESSION = 'btw-session';          // shared with BTW Training on the same site
  const tok = { get() { try { return localStorage.getItem(SESSION); } catch (e) { return null; } },
    set(v) { try { v ? localStorage.setItem(SESSION, v) : localStorage.removeItem(SESSION); } catch (e) { /* ignore */ } } };
  async function call(fn, body) {
    const headers = { 'Content-Type': 'application/json', apikey: CFG.publishableKey };
    if (/^eyJ/.test(CFG.publishableKey)) headers.Authorization = 'Bearer ' + CFG.publishableKey;
    const tk = tok.get(); if (tk) headers['x-btw-session'] = tk;
    let res, j;
    try { res = await fetch(String(CFG.supabaseUrl).replace(/\/+$/, '') + '/functions/v1/' + fn, { method: 'POST', headers, body: JSON.stringify(body) }); }
    catch (e) { throw Object.assign(new Error(t('errNetwork')), { code: 'network' }); }
    try { j = await res.json(); } catch (e) { j = null; }
    if (!j || !res.ok || j.error) {
      const er = (j && j.error) || { code: 'server_config', message: 'HTTP ' + res.status };
      throw Object.assign(new Error(er.message), { code: er.code });
    }
    return j;
  }
  function months(view) {
    // from Jan 2026 (first scheme month) to next month, Riyadh time
    const nowR = new Date(Date.now() + 3 * 3600000), cur = E.monthKey(nowR.getUTCFullYear(), nowR.getUTCMonth() + 1);
    const out = []; for (let k = '2026-01'; k <= E.addMonths(cur, 1); k = E.addMonths(k, 1)) out.push(k);
    return { list: out, cur };
  }
  function applyView(v) {
    const m = months(v);
    D = { trial: false, branches: v.branches, data: v.data || {}, monthsList: m.list, defaultMonth: m.cur, calendar: v.calendar };
    Object.assign(S, { settings: v.settings || {}, settingsLog: v.settingsLog || [], inputs: v.inputs || {}, calendar: v.calendar || {},
      locks: v.locks || {}, audit: v.audit || [], roles: v.roles || {}, products: v.products || {}, people: v.people || [], sync: v.sync || null });
    S.user = Object.assign({}, v.user, { branch: (v.user.branches || [])[0] || null });
    if (!D.branches.some(b => b.code === S.branch) && D.branches[0]) S.branch = D.branches[0].code;
  }
  async function boot() {
    if (!LIVE) { render(); return; }
    if (!tok.get()) { render(); return; }
    busy = true; render();
    try { applyView(await call('btw-target', { op: 'me' })); }
    catch (e) { if (e.code === 'unauthenticated') tok.set(null); flash = e.code === 'no_access' ? t('noAccess') : e.code === 'unauthenticated' ? '' : e.message; }
    busy = false; save(); render();
  }

  /* ---------------- one way to change data ----------------
   * The trial copy runs the shared rules (state.js) here; the live site sends the change and the
   * server runs the same rules with the signed-in person's identity, then returns the fresh view. */
  async function change(action) {
    if (LIVE) {
      busy = true;
      try { applyView(await call('btw-target', { op: 'act', action })); flash = t('saved'); }
      catch (e) { flash = e.message; if (e.code === 'unauthenticated') { tok.set(null); S.user = null; } }
      busy = false; save(); render(); return;
    }
    const doc = { branches: D.branches, settings: S.settings, settingsLog: S.settingsLog, inputs: S.inputs, calendar: S.calendar,
      locks: S.locks, roles: {}, products: S.products || {}, audit: S.audit, unlocked: S.unlocked || [] };
    const ctx = { actor: { id: 'trial-' + S.user.role, name: userLabel(), role: S.user.role, branches: S.user.branches || [S.user.branch] },
      now: new Date().toISOString(), settingsNow: eff() };
    if (action.type === 'month.lock') { ctx.snapshot = {}; D.branches.forEach(b => { ctx.snapshot[b.code] = evalOne(b.code, action.month); }); }
    try {
      const r = ST.apply(doc, action, ctx);
      Object.assign(S, { settings: r.state.settings, settingsLog: r.state.settingsLog, inputs: r.state.inputs, calendar: r.state.calendar, locks: r.state.locks, audit: r.state.audit, unlocked: r.state.unlocked, products: r.state.products });
      flash = t('saved');
    } catch (e) { flash = e.message; }
    save(); render();
  }

  app.addEventListener('click', async e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const a = el.dataset.act;
    if (a === 'home') { e.preventDefault(); S.view = S.user && S.user.role === 'manager' ? 'branch' : 'overview'; }
    else if (a === 'view') S.view = el.dataset.v;
    else if (a === 'lang') S.lang = S.lang === 'ar' ? 'en' : 'ar';
    else if (a === 'theme') S.theme = S.theme === 'dark' ? 'light' : 'dark';
    else if (a === 'signout') { if (LIVE) tok.set(null); S.user = null; }
    else if (a === 'as') { const role = el.dataset.role, br = role === 'manager' ? document.getElementById('asBranch').value : null; S.user = { role, branch: br, branches: br ? [br] : [] }; S.view = role === 'manager' ? 'branch' : 'overview'; }
    else if (a === 'open') { S.branch = el.dataset.code; S.view = 'branch'; }
    else if (a === 'print') { window.print(); return; }
    else if (a === 'csv') { if (embedded) { await ask(t('exportCsv'), csvText()); } else csv(); return; }
    else if (a === 'boardcsv') { if (embedded) { await ask(t('exportCsv'), boardCsv()); } else download(boardCsv(), `btw-branches-${S.month}.csv`); return; }
    else if (a === 'prodsave') {
      const products = Object.assign({}, prodDraft);
      if (!Object.keys(products).length) return;
      await change({ type: 'products.save', products });
      Object.keys(prodDraft).forEach(k => { if (S.products[k] === prodDraft[k]) delete prodDraft[k]; });
      render(); return;
    }
    else if (a === 'lock') return change({ type: 'month.lock', month: S.month });
    else if (a === 'unlock') { const r = await ask(t('reasonNeeded')); if (r) change({ type: 'month.unlock', month: S.month, reason: r }); return; }
    else if (a === 'void') { const r = await ask(t('reasonNeeded')); if (r) change({ type: 'violation.void', code: S.branch, month: S.month, index: Number(el.dataset.n), reason: r }); return; }
    else if (a === 'calvoid') { const r = await ask(t('reasonNeeded')); if (r) change({ type: 'calendar.void', code: S.branch, index: Number(el.dataset.n), reason: r }); return; }
    else if (a === 'suggest') return change({ type: 'calendar.add', code: el.dataset.code, entry: { month: el.dataset.m, type: 'abnormal', reason: t('suggestLow') } });
    else return;
    save(); render();
  });
  app.addEventListener('change', e => {
    const sk = e.target.closest('select[data-sku]');
    if (sk) {
      const sku = sk.dataset.sku;
      if (!sk.value || sk.value === S.products[sku]) delete prodDraft[sku]; else prodDraft[sku] = sk.value;
      render(); return;
    }
    const el = e.target.closest('[data-ch]'); if (!el) return;
    if (el.dataset.ch === 'month') S.month = el.value;
    if (el.dataset.ch === 'branch') S.branch = el.value;
    if (el.dataset.ch === 'prodFilter') prodFilter = el.value;
    save(); render();
  });
  app.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, v = n => (f.elements[n] ? f.elements[n].value : '');
    if (f.id === 'loginForm') {
      busy = true; render();
      try {
        const r = await call('btw-api', { op: 'login', identifier: v('identifier'), password: v('password') });
        tok.set(r.token);
        if (r.mustChange) { flash = t('mustChange'); tok.set(r.token); }
        applyView(await call('btw-target', { op: 'me' }));
        S.view = S.user.role === 'manager' ? 'branch' : 'overview';
      } catch (er) { flash = er.code === 'no_access' ? t('noAccess') : er.message; }
      busy = false; save(); render(); return;
    }
    if (f.id === 'inForm') return change({ type: 'inputs.save', code: S.branch, month: S.month, values: {
      managers: v('managers'), staff: v('staff'), payoutPct: v('payoutPct'), complaints: v('complaints'), training: v('training'),
      inspections: [0, 1, 2, 3].map(n => v('insp' + n)), mysteries: [0, 1, 2, 3].map(n => v('mys' + n)) } });
    if (f.id === 'vForm') return change({ type: 'violation.add', code: S.branch, month: S.month, violation: { date: v('date'), desc: v('desc'), severity: v('severity'), staff: v('staff') === '1' } });
    if (f.id === 'calForm') return change({ type: 'calendar.add', code: S.branch, entry: { month: v('month'), type: v('type'), fromDay: v('fromDay'), toDay: v('toDay'), value: v('value'), reason: v('reason') } });
    if (f.id === 'setForm') {
      const changes = [{ path: 'salesBasis', value: v('salesBasis') }];
      FIELDS.forEach(([, fs]) => fs.forEach(([path]) => changes.push({ path, value: v(path) })));
      return change({ type: 'settings.save', changes });
    }
    if (f.id === 'roleForm') {
      const branches = [...f.querySelectorAll('input[name=branches]:checked')].map(x => x.value);
      const p = S.people.find(x => x.id === v('userId'));
      return change({ type: 'role.set', userId: v('userId'), name: p ? p.name : '', role: v('role'), branches });
    }
  });
  boot();
})();
