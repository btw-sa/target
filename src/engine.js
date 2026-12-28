/*
 * engine.js — every calculation of the BTW Target system, in one place.
 *
 * Runs unchanged in the browser (window.BtwTarget) and in Node / the Supabase Edge Function
 * (module.exports). It is pure: no network, no storage, no clock unless one is passed in.
 * The server runs it on the full data to produce the official numbers; the browser runs the
 * same code to draw screens and previews. A change to any rule is made here, and tested in
 * test/engine.test.js.
 *
 *   month sales ──▶ target()  ──▶ achievement
 *   KPI inputs  ──▶ score()   ──▶ score % (out of 100)
 *   both        ──▶ payout()  ──▶ pool = sales × 1% × score % × payout %  ──▶ points split
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BtwTarget = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ---------------- settings: every number the management can change ---------------- */

  const DEFAULT_SETTINGS = Object.freeze({
    version: 1,
    salesBasis: 'all',            // 'all' = every channel; 'cashier' = dine-in + takeaway only. Net, before VAT.
    target: {
      weightLastYear: 0.30,       // same month last year
      weightPrevMonth: 0.70,      // the month before
      uplift: 0.10,               // added on top of the blend
      newBranchRule: 'prev_only', // no sales a year ago → 100% of the month before
      closedPrevRule: 'last_open' // month before was closed → use the last month the branch was fully open
    },
    mix: {
      sections: ['Dessert', 'Bakery', 'Sandwich'],
      uplift: 0.02                // percentage points added to the blended share
    },
    weights: { sales: 35, mix: 20, complaints: 15, inspection: 10, mystery: 5, training: 10, violations: 5 },
    thresholds: {
      salesFull: 1.00, salesHalf: 0.90,
      complaintsFull: 0.005, complaintsHalf: 0.0075,
      visitFull: 0.90, visitHalf: 0.85,
      trainingMin: 0.80,
      violationsHalfAt: 1,        // 0 → full, this many → half, more → zero (staff-caused only)
      majorCancels: true          // a major staff-caused violation cancels the month's payout
    },
    payout: {
      gate: 0.95,                 // the branch must reach this share of its target to be paid at all
      poolRate: 0.01,             // share of the month's sales that forms the pool
      tiers: [{ from: 0.95, rate: 1 }], // multiplier on the pool by achievement band (editable)
      points: { manager: 2, staff: 1, centralKitchen: 1, roastery: 0.5 },
      round: 1,                   // round each paid line to this many riyals
      roundMode: 'floor'          // 'floor' never pays more than the pool; 'nearest' rounds half up
    }
  });

  /* ---------------- small helpers ---------------- */

  const clone = o => JSON.parse(JSON.stringify(o));
  function merge(base, over) {
    if (!over || typeof over !== 'object' || Array.isArray(over)) return over === undefined ? clone(base) : clone(over);
    const out = clone(base);
    for (const k of Object.keys(over)) {
      out[k] = (base && typeof base[k] === 'object' && !Array.isArray(base[k]) && base[k] !== null)
        ? merge(base[k], over[k]) : clone(over[k]);
    }
    return out;
  }
  const settingsWith = over => merge(DEFAULT_SETTINGS, over || {});

  const pad = n => String(n).padStart(2, '0');
  const monthKey = (y, m) => `${y}-${pad(m)}`;
  function parseMonth(k) { const [y, m] = String(k).split('-').map(Number); return { y, m }; }
  function addMonths(k, n) { const { y, m } = parseMonth(k); const t = y * 12 + (m - 1) + n; return monthKey(Math.floor(t / 12), (t % 12) + 1); }
  function daysIn(k) { const { y, m } = parseMonth(k); return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  const num = v => (typeof v === 'number' && isFinite(v) ? v : null);
  const round2 = x => Math.round(x * 100) / 100;
  function roundTo(x, step, mode) { if (!step) return round2(x); const f = mode === 'nearest' ? Math.round : Math.floor; return f(round2(x / step)) * step; }

  /* ---------------- the month's facts for one branch ----------------
   * months: { 'YYYY-MM': { sales: {all, cashier}, orders: {all, cashier},
   *                        sections: {all: {Coffee,…}, cashier: {…}}, through: day } }
   * calendar: [{ month, type: 'closure'|'factor'|'manual_target', fromDay, toDay, value, reason }]
   */
  function salesOf(months, k, s) {
    const m = months && months[k];
    if (!m) return null;
    return num(m.sales && m.sales[s.salesBasis]);
  }
  function closedDays(calendar, k) {
    let days = 0; const dim = daysIn(k);
    for (const c of calendar || []) {
      if (c.month !== k || c.type !== 'closure') continue;
      const from = Math.max(1, c.fromDay || 1), to = Math.min(dim, c.toDay || dim);
      if (to >= from) days += to - from + 1;
    }
    return Math.min(dim, days);
  }
  const isClosedAll = (calendar, k) => closedDays(calendar, k) >= daysIn(k);
  // A month is no good as a base when the branch was closed any part of it, or the admin marked it
  // 'abnormal' (a one-off event, a system outage…): its sales would pull the next target down.
  const unfitBase = (calendar, k) => closedDays(calendar, k) > 0 || (calendar || []).some(c => c.month === k && c.type === 'abnormal');
  function lastOpenMonth(months, calendar, before, s, maxBack = 12) {
    for (let i = 1; i <= maxBack; i++) {
      const k = addMonths(before, -i);
      if (!unfitBase(calendar, k) && (salesOf(months, k, s) || 0) > 0) return k;
    }
    return null;
  }
  // Sales of a base month, scaled to the whole month when its data is not complete yet.
  function fullMonthSales(months, k, s, notes) {
    const v = salesOf(months, k, s);
    const m = months && months[k];
    if (v > 0 && m && m.through && m.through < daysIn(k)) {
      notes.push('projected:' + k + ' ' + m.through + '/' + daysIn(k));
      return v / m.through * daysIn(k);
    }
    return v;
  }

  /* ---------------- 1. target ---------------- */

  function target(months, k, opts = {}) {
    const s = settingsWith(opts.settings);
    const cal = opts.calendar || [];
    const dim = daysIn(k);
    const notes = [];

    const manual = cal.find(c => c.month === k && c.type === 'manual_target' && num(c.value) !== null);
    if (manual) return { month: k, status: 'manual', target: round2(manual.value), notes: [manual.reason || 'manual'], parts: null };
    if (isClosedAll(cal, k)) return { month: k, status: 'closed', target: null, notes: ['closed'], parts: null };

    const lyKey = addMonths(k, -12);
    let prevKey = addMonths(k, -1);
    const ly = salesOf(months, lyKey, s);
    if (unfitBase(cal, prevKey) || !(salesOf(months, prevKey, s) > 0)) {
      const alt = s.target.closedPrevRule === 'last_open' ? lastOpenMonth(months, cal, k, s) : null;
      if (alt && alt !== prevKey) { notes.push('prev_replaced:' + prevKey + '→' + alt); prevKey = alt; }
    }
    const prev = fullMonthSales(months, prevKey, s, notes);
    if (!(prev > 0)) return { month: k, status: 'no_base', target: null, notes: notes.concat('no_prev_sales'), parts: null };

    let wLy = s.target.weightLastYear, wPrev = s.target.weightPrevMonth;
    if (!(ly > 0) || unfitBase(cal, lyKey)) {
      if (s.target.newBranchRule === 'prev_only') { wLy = 0; wPrev = 1; notes.push('no_last_year'); }
    }
    const base = wLy * (ly || 0) + wPrev * prev;
    let value = base * (1 + s.target.uplift);

    const factors = cal.filter(c => c.month === k && c.type === 'factor' && num(c.value) !== null);
    for (const f of factors) { value *= f.value; notes.push('factor:' + f.value + (f.reason ? ' ' + f.reason : '')); }

    const closed = closedDays(cal, k);
    if (closed > 0) { value *= (dim - closed) / dim; notes.push('open_days:' + (dim - closed) + '/' + dim); }

    return {
      month: k, status: 'ok', target: round2(value), notes,
      parts: { lyMonth: lyKey, ly: ly || 0, prevMonth: prevKey, prev, wLy, wPrev, base: round2(base), uplift: s.target.uplift }
    };
  }

  /* ---------------- 2. food-mix share and its target ---------------- */

  function shareOf(months, k, s) {
    const m = months && months[k];
    if (!m || !m.sections) return null;
    const sec = m.sections[s.salesBasis] || m.sections.all;
    if (!sec) return null;
    const total = Object.values(sec).reduce((a, b) => a + (num(b) || 0), 0);
    if (!(total > 0)) return null;
    const part = s.mix.sections.reduce((a, name) => a + (num(sec[name]) || 0), 0);
    return part / total;
  }
  function mixTarget(months, k, opts = {}) {
    const s = settingsWith(opts.settings);
    const t = target(months, k, opts);
    if (!t.parts) return { share: shareOf(months, k, s), base: null, target: null };
    const lyS = t.parts.wLy > 0 ? shareOf(months, t.parts.lyMonth, s) : null;
    const prevS = shareOf(months, t.parts.prevMonth, s);
    let base = null;
    if (prevS !== null && lyS !== null) base = t.parts.wLy * lyS + t.parts.wPrev * prevS;
    else if (prevS !== null) base = prevS;
    else if (lyS !== null) base = lyS;
    return { share: shareOf(months, k, s), base, target: base === null ? null : base + s.mix.uplift };
  }

  /* ---------------- 3. the score out of 100 ----------------
   * kpi: { achievement, share, shareBase, shareTarget, orders, complaints,
   *        inspections: [0..1], mysteries: [0..1], training: 0..1,
   *        violations: [{ severity: 'major'|'minor', staff: true|false, voided: bool }] }
   */
  function band(value, full, half, higherIsBetter = true) {
    if (value === null || value === undefined) return 0;
    if (higherIsBetter) return value >= full ? 1 : value >= half ? 0.5 : 0;
    return value <= full ? 1 : value <= half ? 0.5 : 0;
  }
  function score(kpi, opts = {}) {
    const s = settingsWith(opts.settings);
    const w = s.weights, th = s.thresholds;
    const lines = {};

    lines.sales = w.sales * band(num(kpi.achievement), th.salesFull, th.salesHalf);

    let mixF = 0;
    if (num(kpi.share) !== null && num(kpi.shareTarget) !== null) {
      if (kpi.share >= kpi.shareTarget) mixF = 1;
      else if (num(kpi.shareBase) !== null && kpi.share > kpi.shareBase) mixF = 0.5;
    }
    lines.mix = w.mix * mixF;

    const rate = kpi.orders > 0 && num(kpi.complaints) !== null ? kpi.complaints / kpi.orders : null;
    lines.complaints = rate === null ? 0 : w.complaints * band(rate, th.complaintsFull, th.complaintsHalf, false);

    const low = arr => (Array.isArray(arr) && arr.filter(v => num(v) !== null).length ? Math.min(...arr.filter(v => num(v) !== null)) : null);
    const insp = low(kpi.inspections), mys = low(kpi.mysteries);
    lines.inspection = w.inspection * band(insp, th.visitFull, th.visitHalf);
    lines.mystery = w.mystery * band(mys, th.visitFull, th.visitHalf);

    const tr = num(kpi.training);
    lines.training = tr !== null && tr >= th.trainingMin ? w.training * Math.min(tr, 1) : 0;

    const counted = (kpi.violations || []).filter(v => !v.voided && v.staff);
    const n = counted.length;
    lines.violations = n === 0 ? w.violations : n <= th.violationsHalfAt ? w.violations / 2 : 0;
    const cancelled = th.majorCancels && counted.some(v => v.severity === 'major');

    const max = Object.values(w).reduce((a, b) => a + b, 0);
    const total = Object.values(lines).reduce((a, b) => a + b, 0);
    for (const k of Object.keys(lines)) lines[k] = round2(lines[k]);
    return {
      lines, total: round2(total), max, pct: max ? total / max : 0, cancelled,
      facts: { complaintRate: rate, lowestInspection: insp, lowestMystery: mys, counted: n }
    };
  }

  /* ---------------- 4. payout and the points split ----------------
   * team: { managers: 1, staff: 6, payoutPct: 1 }  (payoutPct set by the Operations Manager, 0..1,
   *        applied to everyone; the part not paid stays with the company)
   */
  function tierRate(ach, tiers) {
    let rate = 0;
    for (const t of [...tiers].sort((a, b) => a.from - b.from)) if (ach >= t.from) rate = t.rate;
    return rate;
  }
  function payout({ sales, achievement, scorePct, cancelled, team }, opts = {}) {
    const s = settingsWith(opts.settings);
    const p = s.payout;
    const pts = p.points;
    const managers = Math.max(0, team && num(team.managers) !== null ? team.managers : 1);
    const staff = Math.max(0, team && num(team.staff) !== null ? team.staff : 0);
    const pct = Math.min(1, Math.max(0, team && num(team.payoutPct) !== null ? team.payoutPct : 1));

    const eligible = num(achievement) !== null && achievement >= p.gate && !cancelled;
    const reason = cancelled ? 'cancelled_major_violation' : !eligible ? 'below_gate' : null;
    const rate = eligible ? tierRate(achievement, p.tiers) : 0;
    const gross = eligible ? sales * p.poolRate * rate * scorePct : 0;   // before the payout %

    const shares = [
      { role: 'manager', count: managers, points: pts.manager },
      { role: 'staff', count: staff, points: pts.staff },
      { role: 'centralKitchen', count: 1, points: pts.centralKitchen },
      { role: 'roastery', count: 1, points: pts.roastery }
    ];
    const totalPoints = shares.reduce((a, x) => a + x.count * x.points, 0);
    const pointValue = totalPoints > 0 ? gross / totalPoints : 0;
    const lines = shares.map(x => {
      const each = pointValue * x.points * pct;
      const r = roundTo(each, p.round, p.roundMode);
      return { ...x, eachExact: round2(each), each: r, total: r * x.count };
    });
    const paid = lines.reduce((a, l) => a + l.total, 0);
    return {
      eligible, reason, tierRate: rate, poolRate: p.poolRate, scorePct, payoutPct: pct,
      gross: round2(gross), totalPoints, pointValue: round2(pointValue),
      lines, paid: round2(paid), retained: round2(gross - paid)
    };
  }

  /* ---------------- 5. pace and forecast ---------------- */

  function forecast({ month, salesToDate, daysElapsed, target: tgt, daily }, opts = {}) {
    const s = settingsWith(opts.settings);
    const dim = daysIn(month);
    const left = Math.max(0, dim - daysElapsed);
    let expected = daysElapsed > 0 ? salesToDate / daysElapsed * dim : 0;
    let low = expected, high = expected;
    if (Array.isArray(daily) && daily.length >= 7 && left > 0) {
      // weekday weighting: average of each weekday so far, applied to the days that are left
      const byDow = {}; for (const d of daily) { (byDow[d.dow] = byDow[d.dow] || []).push(d.sales); }
      const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
      const all = daily.map(d => d.sales); const sd = Math.sqrt(avg(all.map(v => (v - avg(all)) ** 2)));
      const { y, m } = parseMonth(month);
      let rest = 0;
      for (let d = daysElapsed + 1; d <= dim; d++) {
        const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
        rest += byDow[dow] ? avg(byDow[dow]) : avg(all);
      }
      expected = salesToDate + rest;
      low = salesToDate + Math.max(0, rest - sd * left * 0.5);
      high = salesToDate + rest + sd * left * 0.5;
    }
    const need = share => (left > 0 && tgt ? Math.max(0, (tgt * share - salesToDate) / left) : 0);
    return {
      daysElapsed, daysLeft: left, expected: round2(expected), low: round2(low), high: round2(high),
      pace: tgt ? salesToDate / (tgt * daysElapsed / dim) : null,
      needDaily95: round2(need(s.payout.gate)), needDaily100: round2(need(1)),
      expectedAchievement: tgt ? expected / tgt : null
    };
  }

  /* ---------------- 6. one branch-month, end to end ---------------- */

  function evaluate({ months, month, calendar, kpi, team, settings }) {
    const s = settingsWith(settings);
    const opts = { settings: s, calendar };
    const t = target(months, month, opts);
    const mix = mixTarget(months, month, opts);
    const m = months[month] || {};
    const sales = salesOf(months, month, s) || 0;
    const orders = num(m.orders && m.orders[s.salesBasis]) || 0;
    const achievement = t.target ? sales / t.target : null;
    const sc = score({ ...(kpi || {}), achievement, share: mix.share, shareBase: mix.base, shareTarget: mix.target, orders }, opts);
    const closed = t.status === 'closed';
    const pay = closed ? null : payout({ sales, achievement, scorePct: sc.pct, cancelled: sc.cancelled, team }, opts);
    const fc = m.through && m.through < daysIn(month) && t.target
      ? forecast({ month, salesToDate: sales, daysElapsed: m.through, target: t.target, daily: m.daily }, opts) : null;
    return { month, sales, orders, target: t, mix, achievement, score: sc, payout: pay, forecast: fc, closed, final: !!(m.through && m.through >= daysIn(month)) };
  }

  /* ---------------- 7. from stored inputs (what the screens and the server both use) ----------------
   * inputs: { managers, staff, payoutPct (0..100), complaints, training (0..100),
   *           inspections: [0..100], mysteries: [0..100], violations: [{severity, staff, status}] }
   */
  function evaluateStored({ months, month, calendar, inputs, settings }) {
    const i = inputs || {};
    const has = v => v !== undefined && v !== null && v !== '';
    const kpi = {
      complaints: has(i.complaints) ? Number(i.complaints) : null,
      inspections: (i.inspections || []).filter(has).map(v => v / 100),
      mysteries: (i.mysteries || []).filter(has).map(v => v / 100),
      training: has(i.training) ? i.training / 100 : null,
      violations: (i.violations || []).map(v => ({ severity: v.severity, staff: v.staff, voided: v.status === 'voided' }))
    };
    const team = { managers: has(i.managers) ? Number(i.managers) : 1, staff: has(i.staff) ? Number(i.staff) : 0, payoutPct: has(i.payoutPct) ? i.payoutPct / 100 : 1 };
    const cal = (calendar || []).filter(c => c.status !== 'voided');
    const r = evaluate({ months: months || {}, month, calendar: cal, kpi, team, settings });
    r.upcoming = !(months && months[month]);
    r.missing = [];
    if (r.final && !r.closed) {
      if (!has(i.staff)) r.missing.push('staffCount');
      if (kpi.complaints === null) r.missing.push('complaints');
      if (!kpi.inspections.length) r.missing.push('inspections');
      if (!kpi.mysteries.length) r.missing.push('mysteries');
      if (kpi.training === null) r.missing.push('training');
    }
    r.inputs = i;
    return r;
  }

  return {
    DEFAULT_SETTINGS, settingsWith, monthKey, addMonths, daysIn, closedDays,
    target, shareOf, mixTarget, score, payout, forecast, evaluate, evaluateStored
  };
});
