/*
 * state.js — the one set of rules for changing BTW Target data.
 *
 * The trial copy runs apply() in the browser; the live server runs the same apply() on the full
 * data, with the signed-in person's identity, before it saves. Hiding a button is never the
 * protection: every change is checked here.
 *
 * Nothing is deleted. Violations and calendar entries are voided with a reason; a month lock is
 * lifted only with a reason; every change is written to the audit trail.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BtwState = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  class ApiError extends Error { constructor(code, message, detail) { super(message); this.code = code; this.detail = detail; } }
  const clone = o => JSON.parse(JSON.stringify(o));
  const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
  const clean = (s, n = 300) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
  const numOrNull = (v, min, max) => {
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(v);
    if (!isFinite(n) || n < min || n > max) throw new ApiError('invalid', 'A number is out of range.', { value: v, min, max });
    return n;
  };

  function empty() {
    return { version: 1, branches: [], settings: {}, settingsLog: [], inputs: {}, calendar: {}, locks: {}, roles: {}, products: {}, audit: [] };
  }

  /* ---------- who may do what ---------- */
  // actor: { id, name, role: 'admin' | 'manager' | 'viewer', branches: [codes] }
  const canSeeBranch = (actor, code) => actor && (actor.role === 'admin' || actor.role === 'viewer' || (actor.branches || []).includes(code));
  function needAdmin(actor) { if (!actor || actor.role !== 'admin') throw new ApiError('forbidden_role', 'Only full-access users can do this.'); }
  function needBranch(st, code) { if (!st.branches.some(b => b.code === code)) throw new ApiError('not_found', 'Unknown branch.', { code }); }
  function needMonth(m) { if (!MONTH.test(String(m))) throw new ApiError('invalid', 'Month must be YYYY-MM.', { month: m }); }
  function notLocked(st, m) { if (st.locks[m]) throw new ApiError('locked', 'This month is locked. Unlock it first, with a reason.', { month: m }); }

  /* ---------- settings paths the management may change ---------- */
  const SETTING_PATHS = {
    salesBasis: v => (v === 'all' || v === 'cashier' ? v : bad()),
    'target.weightLastYear': r(0, 1), 'target.weightPrevMonth': r(0, 1), 'target.uplift': r(-0.5, 2), 'mix.uplift': r(-0.5, 0.5),
    'weights.sales': r(0, 100), 'weights.mix': r(0, 100), 'weights.complaints': r(0, 100), 'weights.inspection': r(0, 100),
    'weights.mystery': r(0, 100), 'weights.training': r(0, 100), 'weights.violations': r(0, 100),
    'thresholds.salesFull': r(0, 3), 'thresholds.salesHalf': r(0, 3), 'thresholds.complaintsFull': r(0, 1), 'thresholds.complaintsHalf': r(0, 1),
    'thresholds.visitFull': r(0, 1), 'thresholds.visitHalf': r(0, 1), 'thresholds.trainingMin': r(0, 1),
    'payout.gate': r(0, 2), 'payout.poolRate': r(0, 0.2), 'payout.points.manager': r(0, 10), 'payout.points.staff': r(0, 10),
    'payout.points.centralKitchen': r(0, 10), 'payout.points.roastery': r(0, 10), 'payout.round': r(0, 100)
  };
  function r(min, max) { return v => numOrNull(v, min, max); }
  function bad() { throw new ApiError('invalid', 'Not an allowed value.'); }
  const getP = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  function setP(o, p, v) { const ks = p.split('.'); let c = o; ks.slice(0, -1).forEach(k => { c[k] = c[k] && typeof c[k] === 'object' ? c[k] : {}; c = c[k]; }); c[ks[ks.length - 1]] = v; }

  /* ---------- the changes ----------
   * apply(state, action, ctx) → { state, audit: [entries] }
   * ctx: { actor, now: ISO time, settingsNow: effective settings (for settings.save old values),
   *        snapshot: { code: result } (month.lock, computed by the caller from the full data) }
   */
  function apply(state, action, ctx) {
    const st = clone(state || empty());
    const actor = ctx.actor, at = ctx.now;
    const by = actor ? { id: actor.id, name: actor.name || actor.id } : { id: 'system', name: 'system' };
    const audit = [];
    const log = (what, detail) => audit.push({ at, by, action: what, detail });
    const a = action || {};

    switch (a.type) {
      case 'inputs.save': {
        needAdmin(actor); needBranch(st, a.code); needMonth(a.month); notLocked(st, a.month);
        const v = a.values || {};
        const pctList = list => (Array.isArray(list) ? list : []).slice(0, 8).map(x => numOrNull(x, 0, 100)).filter(x => x !== null);
        const cur = (st.inputs[a.code] && st.inputs[a.code][a.month]) || {};
        const next = Object.assign({}, cur, {
          managers: numOrNull(v.managers, 0, 10), staff: numOrNull(v.staff, 0, 200), payoutPct: numOrNull(v.payoutPct, 0, 100),
          complaints: numOrNull(v.complaints, 0, 100000), training: numOrNull(v.training, 0, 100),
          inspections: pctList(v.inspections), mysteries: pctList(v.mysteries)
        });
        const changed = ['managers', 'staff', 'payoutPct', 'complaints', 'training', 'inspections', 'mysteries'].filter(k => JSON.stringify(cur[k]) !== JSON.stringify(next[k]));
        (st.inputs[a.code] = st.inputs[a.code] || {})[a.month] = next;
        log('inputs.save', { code: a.code, month: a.month, changes: changed.map(k => ({ key: k, old: cur[k] === undefined ? null : cur[k], new: next[k] })) });
        break;
      }
      case 'violation.add': {
        needAdmin(actor); needBranch(st, a.code); needMonth(a.month); notLocked(st, a.month);
        const v = a.violation || {};
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v.date)) || String(v.date).slice(0, 7) !== a.month) throw new ApiError('invalid', 'The date must be inside the month.');
        const desc = clean(v.desc); if (!desc) throw new ApiError('invalid', 'Describe the violation.');
        if (!['minor', 'major'].includes(v.severity)) throw new ApiError('invalid', 'Severity must be minor or major.');
        const i = (st.inputs[a.code] = st.inputs[a.code] || {})[a.month] = (st.inputs[a.code][a.month] || {});
        const row = { date: v.date, desc, cause: clean(v.cause), severity: v.severity, staff: !!v.staff, status: 'active', at, by };
        (i.violations = i.violations || []).push(row);
        log('violation.add', { code: a.code, month: a.month, violation: row });
        break;
      }
      case 'violation.void': {
        needAdmin(actor); needBranch(st, a.code); needMonth(a.month); notLocked(st, a.month);
        const reason = clean(a.reason); if (!reason) throw new ApiError('invalid', 'A reason is required.');
        const list = (st.inputs[a.code] && st.inputs[a.code][a.month] && st.inputs[a.code][a.month].violations) || [];
        const v = list[a.index]; if (!v) throw new ApiError('not_found', 'Unknown violation.');
        if (v.status === 'voided') throw new ApiError('invalid', 'Already voided.');
        Object.assign(v, { status: 'voided', voidReason: reason, voidedAt: at, voidedBy: by });
        log('violation.void', { code: a.code, month: a.month, index: a.index, reason });
        break;
      }
      case 'calendar.add': {
        needAdmin(actor); needBranch(st, a.code);
        const c = a.entry || {}; needMonth(c.month); notLocked(st, c.month);
        if (!['closure', 'abnormal', 'factor', 'manual_target'].includes(c.type)) throw new ApiError('invalid', 'Unknown type.');
        const reason = clean(c.reason); if (!reason) throw new ApiError('invalid', 'A reason is required.');
        const row = { month: c.month, type: c.type, fromDay: numOrNull(c.fromDay, 1, 31), toDay: numOrNull(c.toDay, 1, 31),
          value: c.type === 'factor' ? numOrNull(c.value, 0, 5) : c.type === 'manual_target' ? numOrNull(c.value, 0, 1e9) : null,
          reason, status: 'active', at, by };
        if ((row.type === 'factor' || row.type === 'manual_target') && row.value === null) throw new ApiError('invalid', 'A value is required.');
        (st.calendar[a.code] = st.calendar[a.code] || []).push(row);
        log('calendar.add', { code: a.code, entry: row });
        break;
      }
      case 'calendar.void': {
        needAdmin(actor); needBranch(st, a.code);
        const reason = clean(a.reason); if (!reason) throw new ApiError('invalid', 'A reason is required.');
        const c = (st.calendar[a.code] || [])[a.index]; if (!c) throw new ApiError('not_found', 'Unknown entry.');
        notLocked(st, c.month);
        Object.assign(c, { status: 'voided', voidReason: reason, voidedAt: at, voidedBy: by });
        log('calendar.void', { code: a.code, index: a.index, reason });
        break;
      }
      case 'settings.save': {
        needAdmin(actor);
        const changes = Array.isArray(a.changes) ? a.changes : [];
        for (const ch of changes) {
          const check = SETTING_PATHS[ch.path]; if (!check) throw new ApiError('invalid', 'Unknown setting.', { path: ch.path });
          const nv = check(ch.value), ov = getP(ctx.settingsNow || {}, ch.path);
          if (nv === null || JSON.stringify(nv) === JSON.stringify(ov)) continue;
          setP(st.settings, ch.path, nv);
          st.settingsLog.unshift({ at, by, key: ch.path, old: ov === undefined ? null : ov, new: nv });
          log('settings.save', { key: ch.path, old: ov === undefined ? null : ov, new: nv });
        }
        st.settingsLog = st.settingsLog.slice(0, 1000);
        break;
      }
      case 'month.lock': {
        needAdmin(actor); needMonth(a.month);
        if (st.locks[a.month]) throw new ApiError('invalid', 'Already locked.');
        if (!ctx.snapshot) throw new ApiError('invalid', 'Missing snapshot.');
        st.locks[a.month] = { at, by, snapshot: clone(ctx.snapshot) };
        log('month.lock', { month: a.month });
        break;
      }
      case 'month.unlock': {
        needAdmin(actor); needMonth(a.month);
        const reason = clean(a.reason); if (!reason) throw new ApiError('invalid', 'A reason is required.');
        const lk = st.locks[a.month]; if (!lk) throw new ApiError('invalid', 'Not locked.');
        st.unlocked = st.unlocked || [];
        st.unlocked.unshift({ month: a.month, lockedAt: lk.at, lockedBy: lk.by, snapshot: lk.snapshot, unlockedAt: at, unlockedBy: by, reason });
        st.unlocked = st.unlocked.slice(0, 120);
        delete st.locks[a.month];
        log('month.unlock', { month: a.month, reason });
        break;
      }
      case 'role.set': {
        needAdmin(actor);
        const id = clean(a.userId, 80); if (!id) throw new ApiError('invalid', 'Pick a person.');
        if (!['admin', 'manager', 'viewer', 'none'].includes(a.role)) throw new ApiError('invalid', 'Unknown role.');
        const branches = (Array.isArray(a.branches) ? a.branches : []).filter(c => st.branches.some(b => b.code === c));
        if (a.role === 'manager' && !branches.length) throw new ApiError('invalid', 'A branch manager needs a branch.');
        if (id === actor.id && a.role !== 'admin') throw new ApiError('invalid', 'You cannot remove your own full access.');
        const old = st.roles[id] || null;
        if (a.role === 'none') delete st.roles[id]; else st.roles[id] = { role: a.role, branches: a.role === 'manager' ? branches : [], name: clean(a.name, 120), at, by };
        log('role.set', { userId: id, name: clean(a.name, 120), old: old && { role: old.role, branches: old.branches }, new: { role: a.role, branches } });
        break;
      }
      case 'branch.save': {
        needAdmin(actor);
        const code = clean(a.code, 30); if (!/^[A-Za-z0-9_-]{1,30}$/.test(code)) throw new ApiError('invalid', 'Branch code: letters and digits.');
        const row = { code, ar: clean(a.ar, 80), en: clean(a.en, 80), active: a.active !== false };
        if (!row.ar && !row.en) throw new ApiError('invalid', 'A branch name is required.');
        const i = st.branches.findIndex(b => b.code === code);
        const old = i >= 0 ? st.branches[i] : null;
        if (i >= 0) st.branches[i] = Object.assign({}, old, row); else st.branches.push(row);
        log('branch.save', { old, new: row });
        break;
      }
      case 'products.save': {
        needAdmin(actor);
        const sections = ['Coffee', 'Dessert', 'Bakery', 'Sandwich', 'Other'];
        const changes = a.products && typeof a.products === 'object' ? a.products : {};
        const done = [];
        for (const [sku, sec] of Object.entries(changes).slice(0, 2000)) {
          const k = clean(sku, 40); if (!k) continue;
          if (!sections.includes(sec)) throw new ApiError('invalid', 'Unknown section.', { sku: k });
          if (st.products[k] !== sec) { done.push({ sku: k, old: st.products[k] || null, new: sec }); st.products[k] = sec; }
        }
        if (done.length) log('products.save', { changes: done });
        break;
      }
      default:
        throw new ApiError('invalid', 'Unknown change.', { type: a.type });
    }
    st.audit = audit.concat(st.audit || []).slice(0, 500);
    return { state: st, audit };
  }

  /* ---------- what one person may see ---------- */
  function scoped(state, actor) {
    const st = state || empty();
    const see = code => canSeeBranch(actor, code);
    const pick = obj => Object.fromEntries(Object.entries(obj || {}).filter(([code]) => see(code)));
    const locks = {};
    for (const [m, lk] of Object.entries(st.locks || {})) locks[m] = { at: lk.at, by: lk.by, snapshot: pick(lk.snapshot) };
    return {
      branches: st.branches.filter(b => see(b.code)),
      settings: st.settings, settingsLog: actor.role === 'manager' ? [] : st.settingsLog,
      inputs: pick(st.inputs), calendar: pick(st.calendar), locks,
      audit: actor.role === 'admin' ? st.audit : actor.role === 'viewer' ? st.audit.filter(e => e.action !== 'role.set') : [],
      roles: actor.role === 'admin' ? st.roles : {},
      products: actor.role === 'admin' ? st.products : {}
    };
  }

  return { ApiError, empty, apply, scoped, canSeeBranch, SETTING_PATHS };
});
