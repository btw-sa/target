// Server tests with in-memory stand-ins for Supabase: node --test test/server.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { createServer } = require('../server/handler.js');
const State = require('../src/state.js');

const SECRET = 'test-service-key-0123456789';
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function token(userId, ver = 0, days = 7) {
  // the same token BTW Training issues
  const payload = b64u(JSON.stringify({ u: userId, s: ver, i: Date.now(), e: Date.now() + days * 86400000 }));
  const key = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return payload + '.' + b64u(Buffer.from(await webcrypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))));
}
function world() {
  const trainingDoc = { users: [
    { id: 'u1', code: '1001', name: { ar: 'إبراهيم' }, role: 'admin', status: 'active' },
    { id: 'u2', code: '1002', name: { ar: 'مدير العليا' }, role: 'staff', status: 'active' },
    { id: 'u3', code: '1003', name: { ar: 'بدون صلاحية' }, role: 'staff', status: 'active' },
    { id: 'u4', code: '1004', name: { ar: 'موقوف' }, role: 'staff', status: 'inactive' }
  ] };
  const seed = State.empty();
  seed.branches = [{ code: 'A', ar: 'أ', en: 'A' }, { code: 'B', ar: 'ب', en: 'B' }];
  seed.roles = { u2: { role: 'manager', branches: ['A'] } };
  let row = { doc: seed, version: 1 }; const audit = [];
  let salesRows = [
    { branch_code: 'A', month: '2026-01', data: { sales: { all: 200000, cashier: 200000 }, orders: { all: 5000, cashier: 5000 }, through: 31 } },
    { branch_code: 'A', month: '2026-12', data: { sales: { all: 250000, cashier: 250000 }, orders: { all: 5000, cashier: 5000 }, through: 31 } },
    { branch_code: 'A', month: '2027-01', data: { sales: { all: 252000, cashier: 252000 }, orders: { all: 5000, cashier: 5000 }, through: 31 } },
    { branch_code: 'B', month: '2027-01', data: { sales: { all: 99, cashier: 99 }, orders: { all: 1, cashier: 1 }, through: 31 } }
  ];
  const runs = [];
  const server = createServer({
    crypto: webcrypto, env: { SERVICE_KEY: SECRET, SYNC_TOKEN: 'sync-token-0123456789' },
    training: { async load() { return trainingDoc; } },
    store: { async load() { return JSON.parse(JSON.stringify(row)); }, async save(v, doc, a) { if (v !== row.version) return null; row = { doc, version: v + 1 }; audit.push(...a); return row.version; } },
    sales: {
      async list(codes) { return salesRows.filter(r => codes.includes(r.branch_code)); },
      async upsert(rows) { for (const r of rows) { salesRows = salesRows.filter(x => !(x.branch_code === r.branch_code && x.month === r.month)); salesRows.push(r); } },
      async logRun(r) { runs.unshift(r); }, async lastRuns(n) { return runs.slice(0, n); }
    }
  });
  return { server, audit, runs, get row() { return row; }, get sales() { return salesRows; } };
}
const call = (w, body, session, sync) => w.server.handle({ body, session, sync });

test('sign-in: training admin has full access; manager sees one branch; others are refused', async () => {
  const w = world();
  const a = await call(w, { op: 'me' }, await token('u1'));
  assert.equal(a.status, 200); assert.equal(a.body.user.role, 'admin'); assert.equal(a.body.branches.length, 2); assert.ok(a.body.people.length >= 3);
  const m = await call(w, { op: 'me' }, await token('u2'));
  assert.equal(m.body.user.role, 'manager'); assert.deepEqual(m.body.branches.map(b => b.code), ['A']); assert.deepEqual(Object.keys(m.body.data), ['A']);
  assert.equal(m.body.people, undefined);
  assert.equal((await call(w, { op: 'me' }, await token('u3'))).status, 403);
  assert.equal((await call(w, { op: 'me' }, await token('u4'))).status, 401);
  assert.equal((await call(w, { op: 'me' }, await token('u1', 1))).status, 401);       // old session version
  assert.equal((await call(w, { op: 'me' }, (await token('u1')).replace(/.$/, 'x'))).status, 401); // forged
  assert.equal((await call(w, { op: 'me' }, await token('u1', 0, -1))).status, 401);   // expired
});

test('changes: admin saves inputs with an audit row; a manager cannot', async () => {
  const w = world();
  const r = await call(w, { op: 'act', action: { type: 'inputs.save', code: 'A', month: '2027-01', values: { staff: 6, complaints: 10, training: 90, inspections: [93], mysteries: [90] } } }, await token('u1'));
  assert.equal(r.status, 200);
  assert.equal(r.body.inputs.A['2027-01'].staff, 6);
  assert.equal(w.audit[0].action, 'inputs.save');
  const no = await call(w, { op: 'act', action: { type: 'inputs.save', code: 'A', month: '2027-01', values: { staff: 99 } } }, await token('u2'));
  assert.equal(no.status, 403);
});

test('lock: server computes the snapshot from its own data; locked month refuses changes; unlock needs a reason', async () => {
  const w = world();
  const t1 = await token('u1');
  await call(w, { op: 'act', action: { type: 'inputs.save', code: 'A', month: '2027-01', values: { staff: 6, complaints: 0, training: 100, inspections: [95], mysteries: [95] } } }, t1);
  const l = await call(w, { op: 'act', action: { type: 'month.lock', month: '2027-01' } }, t1);
  assert.equal(l.status, 200);
  const snap = l.body.locks['2027-01'].snapshot.A;
  assert.ok(Math.abs(snap.target.target - 258500) < 1);
  assert.ok(snap.payout.eligible);
  assert.equal((await call(w, { op: 'act', action: { type: 'inputs.save', code: 'A', month: '2027-01', values: { staff: 1 } } }, t1)).status, 409);
  assert.equal((await call(w, { op: 'act', action: { type: 'month.unlock', month: '2027-01' } }, t1)).status, 400);
  assert.equal((await call(w, { op: 'act', action: { type: 'month.unlock', month: '2027-01', reason: 'fix staff count' } }, t1)).status, 200);
  assert.equal(w.row.doc.unlocked[0].reason, 'fix staff count');
});

test('violations are voided, never deleted', async () => {
  const w = world(); const t1 = await token('u1');
  await call(w, { op: 'act', action: { type: 'violation.add', code: 'A', month: '2027-01', violation: { date: '2027-01-05', desc: 'late opening', severity: 'minor', staff: true } } }, t1);
  assert.equal((await call(w, { op: 'act', action: { type: 'violation.void', code: 'A', month: '2027-01', index: 0 } }, t1)).status, 400);
  const v = await call(w, { op: 'act', action: { type: 'violation.void', code: 'A', month: '2027-01', index: 0, reason: 'duplicate' } }, t1);
  const row = v.body.inputs.A['2027-01'].violations[0];
  assert.equal(row.status, 'voided'); assert.equal(row.desc, 'late opening');
});

test('settings: only allowed paths and ranges; every change logged with old and new', async () => {
  const w = world(); const t1 = await token('u1');
  const r = await call(w, { op: 'act', action: { type: 'settings.save', changes: [{ path: 'target.uplift', value: 0.12 }] } }, t1);
  assert.equal(r.body.settings.target.uplift, 0.12);
  assert.deepEqual([r.body.settingsLog[0].old, r.body.settingsLog[0].new], [0.1, 0.12]);
  assert.equal((await call(w, { op: 'act', action: { type: 'settings.save', changes: [{ path: 'payout.gate', value: 9 }] } }, t1)).status, 400);
  assert.equal((await call(w, { op: 'act', action: { type: 'settings.save', changes: [{ path: '__proto__.x', value: 1 }] } }, t1)).status, 400);
});

test('sync: needs the token; rows are cleaned and stored; runs are logged', async () => {
  const w = world();
  assert.equal((await call(w, { op: 'syncConfig' }, null, 'wrong-token-xxxxxxxx')).status, 401);
  const cfg = await call(w, { op: 'syncConfig' }, null, 'sync-token-0123456789');
  assert.deepEqual(cfg.body.branches, ['A', 'B']);
  const r = await call(w, { op: 'ingest', rows: [{ code: 'A', month: '2027-02', data: { sales: { all: 1000, cashier: 900 }, orders: { all: 10, cashier: 9 }, through: 3, evil: '<script>' } }], run: { note: 'test' } }, null, 'sync-token-0123456789');
  assert.equal(r.body.saved, 1);
  const saved = w.sales.find(x => x.month === '2027-02');
  assert.equal(saved.data.sales.cashier, 900); assert.equal(saved.data.evil, undefined);
  assert.equal(w.runs[0].status, 'ok');
  const admin = await call(w, { op: 'me' }, await token('u1'));
  assert.equal(admin.body.sync[0].status, 'ok');
});

test('importSales: full access only, through the signed-in session', async () => {
  const w = world();
  const rows = [{ code: 'A', month: '2027-03', data: { sales: { all: 5, cashier: 5 }, orders: { all: 1, cashier: 1 }, through: 1 } }];
  assert.equal((await call(w, { op: 'importSales', rows }, await token('u2'))).status, 403);
  assert.equal((await call(w, { op: 'importSales', rows, trusted: true })).status, 401);
  const ok = await call(w, { op: 'importSales', rows, run: { note: 'chrome job' } }, await token('u1'));
  assert.equal(ok.body.saved, 1);
  const cfg = await call(w, { op: 'config' }, await token('u1'));
  assert.deepEqual(cfg.body.branches, ['A', 'B']);
});

test('importSales: the product list is kept, cleaned and capped', async () => {
  const w = world();
  const items = [['FGBT-1', 'اسبريسو\n', 120.5, 100], ['FGBT-2', '<b>x</b>', -4, 'bad'], 'junk', [null, 'no sku', 1, 1]];
  const ok = await call(w, { op: 'importSales', rows: [{ code: 'A', month: '2027-04', data: { sales: { all: 116.5, cashier: 100 }, through: 1, items } }] }, await token('u1'));
  assert.equal(ok.body.saved, 1);
  const saved = w.sales.find(x => x.month === '2027-04');
  assert.deepEqual(saved.data.items, [['FGBT-1', 'اسبريسو ', 120.5, 100], ['FGBT-2', '<b>x</b>', 0, 0]]);
  const old = await call(w, { op: 'importSales', rows: [{ code: 'A', month: '2027-05', data: { sales: { all: 1, cashier: 1 }, through: 1 } }] }, await token('u1'));
  assert.equal(old.body.saved, 1);
  assert.equal(w.sales.find(x => x.month === '2027-05').data.items, undefined);
});
