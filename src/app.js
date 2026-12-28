/* app.js — screens of BTW Target. All numbers come from engine.js; this file only draws them,
   collects inputs and keeps the trial copy's data in this browser (the live site saves on the server). */
(function () {
  'use strict';
  const E = window.BtwTarget, I = window.BtwI18n, D = window.BTW_DATA;
  const KEY = 'btw-target-trial-v1';
  const clone = o => JSON.parse(JSON.stringify(o));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => new Date().toISOString().slice(0, 16).replace('T', ' ');

  function fresh() {
    return { lang: 'ar', theme: 'light', user: null, view: 'overview', month: D.defaultMonth, branch: D.branches[0].code,
      settings: {}, settingsLog: [], inputs: {}, calendar: clone(D.calendar || {}), locks: {}, audit: [], seq: 1 };
  }
  function load() { try { const v = localStorage.getItem(KEY); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* trial only */ } }
  let S = Object.assign(fresh(), load() || {});
  if (!D.monthsList.includes(S.month)) S.month = D.defaultMonth;

  const t = k => (I[S.lang][k] !== undefined ? I[S.lang][k] : k);
  const eff = () => E.settingsWith(S.settings);
  const isAdmin = () => S.user && S.user.role === 'admin';
  const canSee = code => S.user && (S.user.role !== 'manager' || S.user.branch === code);
  const bname = code => { const b = D.branches.find(x => x.code === code); return b ? (S.lang === 'ar' ? b.ar : b.en) : code; };
  const mlabel = k => { const [y, m] = k.split('-').map(Number); return I.months[S.lang][m - 1] + ' ' + y; };
  const fmt = n => (n == null || !isFinite(n) ? '—' : Math.round(n).toLocaleString('en-US'));
  const fmt2 = n => (n == null || !isFinite(n) ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const pct = (x, d = 1) => (x == null || !isFinite(x) ? '—' : (x * 100).toFixed(d) + '%');
  function audit(action, detail) { S.audit.unshift({ at: now(), by: userLabel(), action, detail }); S.audit = S.audit.slice(0, 1000); }
  const userLabel = () => (S.user ? (S.user.role === 'manager' ? t('roleManager') + ' · ' + bname(S.user.branch) : t(S.user.role === 'admin' ? 'roleAdmin' : 'roleViewer')) : '');

  /* ---------------- data for one branch-month ---------------- */
  function inputsOf(code, month) { return (S.inputs[code] && S.inputs[code][month]) || {}; }
  function evalOne(code, month) {
    const lock = S.locks[month];
    if (lock && lock.snapshot && lock.snapshot[code]) return Object.assign({ locked: true }, lock.snapshot[code]);
    const i = inputsOf(code, month);
    const kpi = {
      complaints: i.complaints === undefined || i.complaints === '' ? null : Number(i.complaints),
      inspections: (i.inspections || []).filter(v => v !== '' && v != null).map(v => v / 100),
      mysteries: (i.mysteries || []).filter(v => v !== '' && v != null).map(v => v / 100),
      training: i.training === undefined || i.training === '' ? null : i.training / 100,
      violations: (i.violations || []).map(v => ({ severity: v.severity, staff: v.staff, voided: v.status === 'voided' }))
    };
    const team = { managers: i.managers == null ? 1 : Number(i.managers), staff: i.staff == null ? 0 : Number(i.staff), payoutPct: i.payoutPct == null ? 1 : i.payoutPct / 100 };
    const months = D.data[code] || {};
    const r = E.evaluate({ months, month, calendar: activeCal(code), kpi, team, settings: eff() });
    r.upcoming = !months[month];
    r.missing = [];
    if (r.final && !r.closed) {
      if (i.staff == null) r.missing.push('staffCount');
      if (kpi.complaints === null) r.missing.push('complaints');
      if (!kpi.inspections.length) r.missing.push('inspections');
      if (!kpi.mysteries.length) r.missing.push('mysteries');
      if (kpi.training === null) r.missing.push('training');
    }
    r.inputs = i;
    return r;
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
    const views = isAdmin() ? ['overview', 'branch', 'statement', 'inputs', 'calendar', 'settings', 'audit']
      : S.user.role === 'manager' ? ['branch', 'statement'] : ['overview', 'branch', 'statement', 'audit'];
    if (!views.includes(S.view)) S.view = views[0];
    if (S.user.role === 'manager') S.branch = S.user.branch;
    const body = { overview, branch: branchView, statement, inputs, calendar, settings, audit: auditView }[S.view]();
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
      <main class="main">${D.trial ? `<div class="banner noprint">${t('trial')}</div>` : ''}${body}</main>`;
  }
  function signin() {
    return `<div class="signin"><div class="card">
      <span class="big-word"><b>BTW</b><i>/BY, THE, WAY/</i></span>
      <h1>${t('app')}</h1>
      <p class="muted small">${t('signinHint')}</p>
      <label class="field"><span>${t('code')}</span><input type="text" disabled></label>
      <label class="field"><span>${t('password')}</span><input type="password" disabled></label>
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
        <p class="muted small">${anyThrough ? t('through') + ' ' + anyThrough + ' ' + mlabel(S.month) + ' · ' : ''}${t('dataNote')}</p></div>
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
          ${scoreRow('kInspection', 'inspection', s.weights.inspection, `${t('lowest')} ${pct(f.lowestInspection, 0)}`, f.lowestInspection != null)}
          ${scoreRow('kMystery', 'mystery', s.weights.mystery, `${t('lowest')} ${pct(f.lowestMystery, 0)}`, f.lowestMystery != null)}
          ${scoreRow('kTraining', 'training', s.weights.training, pct(i.training / 100, 0), i.training != null && i.training !== '')}
          ${scoreRow('kViolations', 'violations', s.weights.violations, `${f.counted}${r.score.cancelled ? ' · ' + t('cancelled') : ''}`)}
          </tbody><tfoot><tr><td>${t('total')}</td><td></td><td class="n">${fmt2(r.score.total)} / ${r.score.max}</td></tr></tfoot></table></div></div>
      </div>
      ${pointsCard(r)}
      <div class="card chart"><h2>${t('history')}</h2>${chart(code)}</div>`}`;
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
      <div class="row between"><div><p class="eyebrow">${t('statement')}</p><h1>${mlabel(S.month)}</h1>${lock ? `<p class="flag">${t('lockedNote')} ${esc(lock.at)} · ${esc(lock.by)}</p>` : ''}</div>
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
  function csv() {
    const text = '\ufeff' + csvText();
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = `btw-points-${S.month}.csv`; document.body.appendChild(a); a.click(); a.remove();
  }

  /* ---------------- monthly input ---------------- */
  function inputs() {
    const code = S.branch, i = inputsOf(code, S.month), lock = S.locks[S.month];
    const dis = lock ? 'disabled' : '';
    const four = (name, arr) => [0, 1, 2, 3].map(n => `<input type="number" min="0" max="100" step="0.1" name="${name}${n}" value="${arr && arr[n] != null ? arr[n] : ''}" ${dis}>`).join('');
    const vio = i.violations || [];
    return `
      <div class="row between"><div><p class="eyebrow">${t('inputs')}</p><h1>${esc(bname(code))} · ${mlabel(S.month)}</h1></div><div class="row">${branchPicker()}${monthPicker()}</div></div>
      ${lock ? `<p class="flag">${t('lockedNote')}</p>` : ''}
      <form class="card" id="inForm">
        <div class="row">
          <label class="field"><span>${t('managers')}</span><input type="number" min="0" step="1" name="managers" value="${i.managers == null ? 1 : i.managers}" ${dis}></label>
          <label class="field"><span>${t('staffCount')}</span><input type="number" min="0" step="1" name="staff" value="${i.staff == null ? '' : i.staff}" ${dis}></label>
          <label class="field"><span>${t('payoutPct')}</span><input type="number" min="0" max="100" step="1" name="payoutPct" value="${i.payoutPct == null ? 100 : i.payoutPct}" ${dis}></label>
          <label class="field"><span>${t('complaints')}</span><input type="number" min="0" step="1" name="complaints" value="${i.complaints == null ? '' : i.complaints}" ${dis}></label>
          <label class="field"><span>${t('training')}</span><input type="number" min="0" max="100" step="0.1" name="training" value="${i.training == null ? '' : i.training}" ${dis}><span class="tiny">${t('trainingAuto')}</span></label>
        </div>
        <label class="field"><span>${t('inspections')}</span><div class="row">${four('insp', i.inspections)}</div></label>
        <label class="field"><span>${t('mysteries')}</span><div class="row">${four('mys', i.mysteries)}</div></label>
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
  function setP(o, p, v) { const ks = p.split('.'); let c = o; ks.slice(0, -1).forEach(k => { c[k] = c[k] || {}; c = c[k]; }); c[ks[ks.length - 1]] = v; }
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
      <div class="card"><h2>${t('settingsLog')}</h2><ul class="log">${S.settingsLog.length ? S.settingsLog.map(l => `<li><b>${esc(l.key)}</b>: ${esc(l.old)} → ${esc(l.new)} · <span class="muted">${esc(l.by)} · ${esc(l.at)}</span></li>`).join('') : '<li class="muted">—</li>'}</ul></div>`;
  }

  function auditView() {
    return `<div><p class="eyebrow">${t('audit')}</p><h1>${t('audit')}</h1></div>
      <div class="tbl-wrap"><table><thead><tr><th>${t('when')}</th><th>${t('who')}</th><th>${t('what')}</th><th></th></tr></thead><tbody>
      ${S.audit.length ? S.audit.map(a => `<tr><td class="num">${esc(a.at)}</td><td>${esc(a.by)}</td><td>${esc(a.action)}</td><td class="small muted">${esc(a.detail)}</td></tr>`).join('') : '<tr><td colspan="4" class="muted">—</td></tr>'}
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
  app.addEventListener('click', async e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const a = el.dataset.act;
    if (a === 'home') { e.preventDefault(); S.view = S.user && S.user.role === 'manager' ? 'branch' : 'overview'; }
    else if (a === 'view') S.view = el.dataset.v;
    else if (a === 'lang') S.lang = S.lang === 'ar' ? 'en' : 'ar';
    else if (a === 'theme') S.theme = S.theme === 'dark' ? 'light' : 'dark';
    else if (a === 'signout') { audit('signout', ''); S.user = null; }
    else if (a === 'as') { const role = el.dataset.role; S.user = { role, branch: role === 'manager' ? document.getElementById('asBranch').value : null }; S.view = role === 'manager' ? 'branch' : 'overview'; audit('signin', userLabel()); }
    else if (a === 'open') { S.branch = el.dataset.code; S.view = 'branch'; }
    else if (a === 'print') { window.print(); return; }
    else if (a === 'csv') { if (embedded) { await ask(t('exportCsv'), csvText()); } else csv(); return; }
    else if (a === 'lock') {
      const snap = {}; D.branches.forEach(b => { snap[b.code] = evalOne(b.code, S.month); });
      S.locks[S.month] = { at: now(), by: userLabel(), snapshot: JSON.parse(JSON.stringify(snap)) }; audit('lock month', S.month);
    } else if (a === 'unlock') { const r = await ask(t('reasonNeeded')); if (!r) return; delete S.locks[S.month]; audit('unlock month', S.month + ' · ' + r); }
    else if (a === 'void') {
      const r = await ask(t('reasonNeeded')); if (!r) return;
      const v = S.inputs[S.branch][S.month].violations[Number(el.dataset.n)]; v.status = 'voided'; v.voidReason = r; audit('void violation', `${bname(S.branch)} ${S.month} ${v.desc} · ${r}`);
    } else if (a === 'calvoid') {
      const r = await ask(t('reasonNeeded')); if (!r) return;
      const c = S.calendar[S.branch][Number(el.dataset.n)]; c.status = 'voided'; c.voidReason = r; audit('void calendar', `${bname(S.branch)} ${c.month} ${c.type} · ${r}`);
    } else if (a === 'suggest') {
      const code = el.dataset.code, m = el.dataset.m;
      (S.calendar[code] = S.calendar[code] || []).push({ month: m, type: 'abnormal', reason: t('suggestLow'), status: 'active' }); audit('calendar add', `${bname(code)} ${m} abnormal`);
    } else return;
    save(); render();
  });
  app.addEventListener('change', e => {
    const el = e.target.closest('[data-ch]'); if (!el) return;
    if (el.dataset.ch === 'month') S.month = el.value;
    if (el.dataset.ch === 'branch') S.branch = el.value;
    save(); render();
  });
  app.addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target, v = n => (f.elements[n] ? f.elements[n].value : '');
    const numOrNull = x => (x === '' ? null : Number(x));
    if (f.id === 'inForm') {
      const cur = inputsOf(S.branch, S.month);
      const next = Object.assign({}, cur, {
        managers: numOrNull(v('managers')), staff: numOrNull(v('staff')), payoutPct: numOrNull(v('payoutPct')),
        complaints: numOrNull(v('complaints')), training: numOrNull(v('training')),
        inspections: [0, 1, 2, 3].map(n => numOrNull(v('insp' + n))).filter(x => x !== null),
        mysteries: [0, 1, 2, 3].map(n => numOrNull(v('mys' + n))).filter(x => x !== null)
      });
      const changed = ['managers', 'staff', 'payoutPct', 'complaints', 'training', 'inspections', 'mysteries'].filter(k => JSON.stringify(cur[k]) !== JSON.stringify(next[k]));
      (S.inputs[S.branch] = S.inputs[S.branch] || {})[S.month] = next;
      audit('monthly input', `${bname(S.branch)} ${S.month}: ${changed.map(k => k + ' ' + JSON.stringify(cur[k] == null ? '' : cur[k]) + '→' + JSON.stringify(next[k])).join(', ')}`);
    } else if (f.id === 'vForm') {
      const i = (S.inputs[S.branch] = S.inputs[S.branch] || {})[S.month] = inputsOf(S.branch, S.month);
      (i.violations = i.violations || []).push({ date: v('date'), desc: v('desc'), severity: v('severity'), staff: v('staff') === '1', status: 'active', at: now(), by: userLabel() });
      audit('violation add', `${bname(S.branch)} ${S.month}: ${v('desc')} (${v('severity')})`);
    } else if (f.id === 'calForm') {
      (S.calendar[S.branch] = S.calendar[S.branch] || []).push({ month: v('month'), type: v('type'), fromDay: numOrNull(v('fromDay')), toDay: numOrNull(v('toDay')), value: numOrNull(v('value')), reason: v('reason'), status: 'active' });
      audit('calendar add', `${bname(S.branch)} ${v('month')} ${v('type')} · ${v('reason')}`);
    } else if (f.id === 'setForm') {
      const before = eff(), next = clone(S.settings);
      if (v('salesBasis') !== before.salesBasis) { setP(next, 'salesBasis', v('salesBasis')); S.settingsLog.unshift({ at: now(), by: userLabel(), key: 'salesBasis', old: before.salesBasis, new: v('salesBasis') }); }
      FIELDS.forEach(([, fs]) => fs.forEach(([path]) => {
        const nv = Number(v(path)), ov = getP(before, path);
        if (isFinite(nv) && nv !== ov) { setP(next, path, nv); S.settingsLog.unshift({ at: now(), by: userLabel(), key: path, old: ov, new: nv }); }
      }));
      S.settings = next; audit('settings', 'saved');
    }
    save(); render();
  });
  render();
})();
