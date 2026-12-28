// Engine tests: node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/engine.js');

const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);
const mk = (all, extra = {}) => ({ sales: { all, cashier: all }, orders: { all: 5000, cashier: 5000 }, through: 31, ...extra });

test('target: 30% last year + 70% last month, plus 10% (the approved example)', () => {
  const months = { '2026-01': mk(200000), '2026-12': mk(250000), '2027-01': mk(252000) };
  const t = E.target(months, '2027-01');
  assert.equal(t.status, 'ok');
  near(t.parts.base, 235000);
  near(t.target, 258500);
});

test('target: a branch with no sales a year ago uses 100% of last month', () => {
  const months = { '2026-12': mk(250000) };
  const t = E.target(months, '2027-01');
  assert.equal(t.parts.wPrev, 1);
  near(t.target, 275000);
});

test('target: weights and uplift come from settings', () => {
  const months = { '2026-01': mk(200000), '2026-12': mk(250000) };
  const t = E.target(months, '2027-01', { settings: { target: { weightLastYear: 0.5, weightPrevMonth: 0.5, uplift: 0 } } });
  near(t.target, 225000);
});

test('target: a closed month has no target; the month after uses the last open month', () => {
  const months = { '2025-12': mk(100000), '2026-10': mk(120000), '2026-11': mk(0), '2026-12': mk(0) };
  const calendar = [{ month: '2026-11', type: 'closure' }, { month: '2026-12', type: 'closure' }];
  assert.equal(E.target(months, '2026-12', { calendar }).status, 'closed');
  const jan = E.target({ ...months, '2026-01': mk(90000) }, '2027-01', { calendar });
  assert.equal(jan.parts.prevMonth, '2026-10');
  near(jan.target, (0.3 * 90000 + 0.7 * 120000) * 1.1);
});

test('target: closed for part of the month scales by open days; manual target wins', () => {
  const months = { '2026-01': mk(200000), '2026-12': mk(250000) };
  const part = E.target(months, '2027-01', { calendar: [{ month: '2027-01', type: 'closure', fromDay: 1, toDay: 10 }] });
  near(part.target, 258500 * 21 / 31);
  const man = E.target(months, '2027-01', { calendar: [{ month: '2027-01', type: 'manual_target', value: 300000, reason: 'Ramadan' }] });
  assert.equal(man.status, 'manual');
  assert.equal(man.target, 300000);
});

test('target: an abnormal month is skipped as a base; an unfinished month is projected', () => {
  const months = { '2026-09': mk(160000), '2026-10': mk(43000), '2026-12': mk(250000, { through: 27 }) };
  const t = E.target(months, '2026-11', { calendar: [{ month: '2026-10', type: 'abnormal', reason: 'closed part of the month' }] });
  assert.equal(t.parts.prevMonth, '2026-09');
  near(t.target, 160000 * 1.1);
  const j = E.target(months, '2027-01');
  near(j.parts.prev, 250000 / 27 * 31);
  assert.ok(j.notes.some(n => n.startsWith('projected:')));
});

test('score: old 100-point rules', () => {
  const full = E.score({ achievement: 1.02, share: 0.3, shareBase: 0.25, shareTarget: 0.27, orders: 10000, complaints: 40,
    inspections: [0.95, 0.92], mysteries: [0.91], training: 0.92, violations: [] });
  assert.equal(full.lines.sales, 35);
  assert.equal(full.lines.mix, 20);
  assert.equal(full.lines.complaints, 15);
  assert.equal(full.lines.inspection, 10);
  assert.equal(full.lines.mystery, 5);
  near(full.lines.training, 9.2);
  assert.equal(full.lines.violations, 5);
  near(full.total, 99.2);

  const half = E.score({ achievement: 0.93, share: 0.26, shareBase: 0.25, shareTarget: 0.27, orders: 10000, complaints: 60,
    inspections: [0.95, 0.86], mysteries: [0.80], training: 0.7, violations: [{ severity: 'minor', staff: true }, { severity: 'major', staff: false }] });
  assert.equal(half.lines.sales, 17.5);
  assert.equal(half.lines.mix, 10);
  assert.equal(half.lines.complaints, 7.5);
  assert.equal(half.lines.inspection, 5);
  assert.equal(half.lines.mystery, 0);
  assert.equal(half.lines.training, 0);
  assert.equal(half.lines.violations, 2.5);
  assert.equal(half.cancelled, false);

  const major = E.score({ achievement: 1, violations: [{ severity: 'major', staff: true }] });
  assert.equal(major.cancelled, true);
  const voided = E.score({ achievement: 1, violations: [{ severity: 'major', staff: true, voided: true }] });
  assert.equal(voided.cancelled, false);
  assert.equal(voided.lines.violations, 5);
});

test('payout: the approved example — 97.5%, score 82, 6 staff, payout 100%', () => {
  const p = E.payout({ sales: 252000, achievement: 252000 / 258500, scorePct: 0.82, cancelled: false, team: { managers: 1, staff: 6, payoutPct: 1 } },
    { settings: { payout: { round: 0 } } });
  assert.equal(p.eligible, true);
  near(p.gross, 2066.40);
  assert.equal(p.totalPoints, 9.5);
  near(p.pointValue, 217.52);
  const by = Object.fromEntries(p.lines.map(l => [l.role, l]));
  near(by.manager.each, 435.03);
  near(by.staff.each, 217.52);
  near(by.centralKitchen.each, 217.52);
  near(by.roastery.each, 108.76);
});

test('payout: the payout % applies to everyone, the rest stays with the company', () => {
  const p = E.payout({ sales: 252000, achievement: 0.975, scorePct: 0.82, cancelled: false, team: { managers: 1, staff: 6, payoutPct: 0.8 } },
    { settings: { payout: { round: 0 } } });
  const by = Object.fromEntries(p.lines.map(l => [l.role, l]));
  near(by.staff.each, 174.01);
  near(by.manager.each, 348.03);
  near(p.retained, 2066.40 * 0.2, 0.05);
});

test('payout: below 95% or a major violation pays nothing; rounding to the riyal', () => {
  assert.equal(E.payout({ sales: 252000, achievement: 0.949, scorePct: 1, team: { staff: 6 } }).gross, 0);
  const c = E.payout({ sales: 252000, achievement: 1.1, scorePct: 1, cancelled: true, team: { staff: 6 } });
  assert.equal(c.reason, 'cancelled_major_violation');
  assert.equal(c.paid, 0);
  const r = E.payout({ sales: 252000, achievement: 0.975, scorePct: 0.82, team: { staff: 6 } });
  assert.equal(r.lines.find(l => l.role === 'manager').each, 435);
});

test('payout: tiers are settings, not code', () => {
  const settings = { payout: { tiers: [{ from: 0.95, rate: 0.75 }, { from: 1, rate: 1 }], round: 0 } };
  near(E.payout({ sales: 100000, achievement: 0.97, scorePct: 1, team: { staff: 0 } }, { settings }).gross, 750);
  near(E.payout({ sales: 100000, achievement: 1.01, scorePct: 1, team: { staff: 0 } }, { settings }).gross, 1000);
});

test('forecast: run rate and the daily amount needed', () => {
  const f = E.forecast({ month: '2027-01', salesToDate: 160000, daysElapsed: 20, target: 258500 });
  near(f.expected, 248000);
  assert.equal(f.daysLeft, 11);
  near(f.needDaily95, (258500 * 0.95 - 160000) / 11);
  near(f.needDaily100, (258500 - 160000) / 11);
});

test('evaluate: end to end for one branch-month', () => {
  const months = {
    '2026-01': mk(200000, { sections: { all: { Coffee: 140000, Dessert: 40000, Bakery: 10000, Sandwich: 5000, Other: 5000 } } }),
    '2026-12': mk(250000, { sections: { all: { Coffee: 180000, Dessert: 45000, Bakery: 12000, Sandwich: 8000, Other: 5000 } } }),
    '2027-01': mk(252000, { sections: { all: { Coffee: 170000, Dessert: 55000, Bakery: 14000, Sandwich: 9000, Other: 4000 } } })
  };
  const r = E.evaluate({ months, month: '2027-01', kpi: { complaints: 10, inspections: [0.93], mysteries: [0.9], training: 0.9, violations: [] }, team: { staff: 6 } });
  near(r.target.target, 258500);
  assert.ok(r.achievement > 0.95);
  assert.equal(r.score.lines.mix, 20);
  assert.equal(r.final, true);
  assert.ok(r.payout.eligible);
});
