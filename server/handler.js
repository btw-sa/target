/*
 * handler.js — the live server of BTW Target. Runs inside one Supabase Edge Function (Deno) and in
 * Node for the tests. Sign-in is BTW Training's: the browser signs in with the training server and
 * sends its session token here; this server checks the token's signature with the same key and
 * looks the person up in the training data. Target roles (full access, branch manager, read only)
 * are kept in the target data; Training administrators always have full access.
 *
 *   Browser ──POST {op, …} + x-btw-session──▶ handle() ──▶ state.apply() ──▶ store.save (optimistic lock)
 *   GitHub Actions (05:00) ──POST {op:'ingest'} + x-btw-sync──▶ sales.upsert + sync log
 *
 * Secrets used here never reach the browser: the service key (adapters), SESSION_SECRET (if set,
 * otherwise the service key, exactly as BTW Training) and SYNC_TOKEN (the daily sales job).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../src/engine.js'), require('../src/state.js'));
  else root.BtwTargetServer = factory(root.BtwTarget, root.BtwState);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E, State) {
  'use strict';
  const { ApiError } = State;
  const enc = new TextEncoder();
  const b64u = bytes => { let s = ''; const a = new Uint8Array(bytes); for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const fromB64u = s => { const b = atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
  function sameText(a, b) { const x = String(a), y = String(b); let d = x.length ^ y.length; for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0); return d === 0; }
  const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

  function createServer(deps) {
    const { store, training, sales } = deps;
    const env = deps.env || {};
    const subtle = (deps.crypto || globalThis.crypto).subtle;
    const now = deps.now || (() => Date.now());
    const iso = () => new Date(now()).toISOString();
    const log = deps.log || (() => {});

    /* ---------- sign-in: verify a BTW Training session ---------- */
    let hmacKey = null;
    async function sign(text) {
      if (!hmacKey) {
        const secret = env.SESSION_SECRET || env.SERVICE_KEY;
        if (!secret || String(secret).length < 16) throw new ApiError('server_config', 'The server is missing its signing key.');
        hmacKey = await subtle.importKey('raw', enc.encode(String(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      }
      return b64u(await subtle.sign('HMAC', hmacKey, enc.encode(text)));
    }
    async function actorFrom(token, state) {
      if (!token || typeof token !== 'string' || token.length > 2000) throw new ApiError('unauthenticated', 'Sign in.');
      const [payload, sig] = token.split('.');
      if (!payload || !sig || !sameText(await sign(payload), sig)) throw new ApiError('unauthenticated', 'Sign in again.');
      let p; try { p = JSON.parse(new TextDecoder().decode(fromB64u(payload))); } catch (e) { throw new ApiError('unauthenticated', 'Sign in again.'); }
      if (!p || typeof p.e !== 'number' || p.e < now()) throw new ApiError('unauthenticated', 'Your session ended. Sign in again.');
      const doc = await training.load();
      const users = (doc && doc.users) || [];
      const u = users.find(x => x.id === p.u);
      if (!u || u.status !== 'active' || (u.sessionVer || 0) !== p.s) throw new ApiError('unauthenticated', 'Sign in again.');
      const name = (u.name && (u.name.ar || u.name.en)) || u.code || u.id;
      const r = state.roles[u.id];
      const role = u.role === 'admin' ? 'admin' : r ? r.role : null;
      if (!role) throw new ApiError('no_access', 'You do not have access to BTW Target yet. Ask the Operations Manager.');
      return { id: u.id, name, code: u.code || '', role, branches: role === 'manager' ? (r.branches || []) : [], doc };
    }

    /* ---------- data ---------- */
    async function loadState() {
      const row = await store.load();
      return row ? { state: Object.assign(State.empty(), row.doc), version: row.version } : { state: State.empty(), version: 0 };
    }
    async function monthsFor(codes) {
      const rows = await sales.list(codes);
      const out = {};
      for (const r of rows) (out[r.branch_code] = out[r.branch_code] || {})[r.month] = r.data;
      return out;
    }
    async function viewFor(actor, state) {
      const sc = State.scoped(state, actor);
      const codes = sc.branches.map(b => b.code);
      const v = { user: { id: actor.id, name: actor.name, role: actor.role, branches: actor.branches }, ...sc, data: await monthsFor(codes), serverTime: iso() };
      v.sync = actor.role === 'manager' ? null : await sales.lastRuns(actor.role === 'admin' ? 30 : 1);
      if (actor.role === 'admin') {
        v.people = (actor.doc.users || []).filter(u => u.status === 'active').map(u => ({ id: u.id, code: u.code || '', name: (u.name && (u.name.ar || u.name.en)) || u.code, trainingRole: u.role }));
      }
      return v;
    }
    function snapshotOf(state, months, month) {
      const s = E.settingsWith(state.settings), snap = {};
      for (const b of state.branches) {
        snap[b.code] = E.evaluateStored({ months: months[b.code] || {}, month, calendar: state.calendar[b.code] || [], inputs: (state.inputs[b.code] || {})[month], settings: s });
      }
      return snap;
    }

    /* ---------- sync job ---------- */
    async function syncOk(token) {
      if (!env.SYNC_TOKEN || String(env.SYNC_TOKEN).length < 16) throw new ApiError('server_config', 'Add a SYNC_TOKEN secret (16+ characters) in Supabase.');
      if (!token || !sameText(await sign('sync:' + token), await sign('sync:' + env.SYNC_TOKEN))) throw new ApiError('unauthenticated', 'Wrong sync token.');
    }

    const ops = {
      async me(body, ctx) {
        const { state } = await loadState();
        const actor = await actorFrom(ctx.session, state);
        return viewFor(actor, state);
      },
      async act(body, ctx) {
        for (let attempt = 0; attempt < 3; attempt++) {
          const { state, version } = await loadState();
          const actor = await actorFrom(ctx.session, state);
          const action = body.action || {};
          const c = { actor, now: iso(), settingsNow: E.settingsWith(state.settings) };
          if (action.type === 'month.lock') {
            if (!MONTH.test(String(action.month))) throw new ApiError('invalid', 'Month must be YYYY-MM.');
            c.snapshot = snapshotOf(state, await monthsFor(state.branches.map(b => b.code)), action.month);
          }
          const res = State.apply(state, action, c);
          const v = await store.save(version, res.state, res.audit);
          if (v !== null) { log('act', action.type, actor.id); return viewFor(actor, res.state); }
        }
        throw new ApiError('busy', 'Someone else saved at the same time. Try again.');
      },
      // Sales sent by a full-access person (the daily job running in their signed-in browser).
      async importSales(body, ctx) {
        const { state } = await loadState();
        const actor = await actorFrom(ctx.session, state);
        if (actor.role !== 'admin') throw new ApiError('forbidden_role', 'Only full-access users can import sales.');
        const r = await ops.ingest(body, { trusted: true });
        log('importSales', actor.id, r.saved);
        return r;
      },
      async config(body, ctx) {
        const { state } = await loadState();
        const actor = await actorFrom(ctx.session, state);
        if (actor.role !== 'admin') throw new ApiError('forbidden_role', 'Only full-access users.');
        return { branches: state.branches.filter(b => b.active !== false).map(b => b.code), products: state.products };
      },
      async syncConfig(body, ctx) {
        await syncOk(ctx.sync);
        const { state } = await loadState();
        return { branches: state.branches.filter(b => b.active !== false).map(b => b.code), products: state.products };
      },
      async ingest(body, ctx) {
        if (!ctx.trusted) await syncOk(ctx.sync);
        const rows = Array.isArray(body.rows) ? body.rows.slice(0, 500) : [];
        const clean = [];
        for (const r of rows) {
          if (!r || !MONTH.test(String(r.month)) || !/^[A-Za-z0-9_-]{1,30}$/.test(String(r.code))) throw new ApiError('invalid', 'Bad row.', { row: r && r.code });
          const d = r.data || {};
          const num = x => (typeof x === 'number' && isFinite(x) && x >= 0 && x < 1e10 ? x : 0);
          const sec = o => Object.fromEntries(['Coffee', 'Dessert', 'Bakery', 'Sandwich', 'Other', 'Unclassified'].map(k => [k, num(o && o[k])]));
          clean.push({ branch_code: r.code, month: r.month, data: {
            sales: { all: num(d.sales && d.sales.all), cashier: num(d.sales && d.sales.cashier) },
            orders: { all: num(d.orders && d.orders.all), cashier: num(d.orders && d.orders.cashier) },
            sections: { all: sec(d.sections && d.sections.all), cashier: sec(d.sections && d.sections.cashier) },
            through: Math.max(0, Math.min(31, Math.floor(num(d.through)))),
            daily: Array.isArray(d.daily) ? d.daily.slice(0, 31).map(x => ({ day: num(x.day), dow: num(x.dow) % 7, sales: num(x.sales) })) : undefined,
            unknown: Array.isArray(d.unknown) ? d.unknown.slice(0, 200).map(x => ({ sku: String(x.sku).slice(0, 40), name: String(x.name || '').slice(0, 120), sales: num(x.sales) })) : [],
            items: Array.isArray(d.items) ? d.items.slice(0, 1000).filter(x => Array.isArray(x) && x[0] != null)
              .map(x => [String(x[0]).slice(0, 40), String(x[1] || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 120), num(x[2]), num(x[3])]) : undefined
          } });
        }
        if (clean.length) await sales.upsert(clean);
        const run = body.run || {};
        await sales.logRun({ status: run.status === 'failed' ? 'failed' : clean.length ? 'ok' : 'empty', records: clean.length,
          months: [...new Set(clean.map(r => r.month))].join(','), note: String(run.note || '').slice(0, 1000), started_at: run.startedAt || iso() });
        return { saved: clean.length };
      },
      async syncFailed(body, ctx) {
        await syncOk(ctx.sync);
        await sales.logRun({ status: 'failed', records: 0, months: '', note: String(body.note || '').slice(0, 1000), started_at: body.startedAt || iso() });
        return { logged: true };
      }
    };

    const STATUS = { unauthenticated: 401, no_access: 403, forbidden_role: 403, not_found: 404, locked: 409, busy: 503, server_config: 500 };
    async function handle(req) {
      const op = String((req.body && req.body.op) || '');
      if (!Object.prototype.hasOwnProperty.call(ops, op)) return { status: 400, body: { error: { code: 'invalid', message: 'Unknown operation.' } } };
      try {
        return { status: 200, body: await ops[op](req.body || {}, { session: req.session || null, sync: req.sync || null }) };
      } catch (e) {
        if (e instanceof ApiError || (e && e.code && e.constructor && e.constructor.name === 'ApiError')) return { status: STATUS[e.code] || 400, body: { error: { code: e.code, message: e.message, detail: e.detail === undefined ? null : e.detail } } };
        log('server error', e && (e.stack || e.message || e));
        return { status: 500, body: { error: { code: 'server_error', message: 'Something went wrong on the server.' } } };
      }
    }
    return { handle };
  }

  /* ---------- Supabase adapters (plain HTTPS, service key) ---------- */
  function supabaseAdapters(url, serviceKey, fetchImpl) {
    const f = fetchImpl || fetch;
    const base = String(url).replace(/\/+$/, '');
    const headers = { apikey: serviceKey, 'Content-Type': 'application/json' };
    if (/^eyJ/.test(serviceKey)) headers.Authorization = 'Bearer ' + serviceKey;
    async function ok(r, what) { if (r.ok) return r; let t = ''; try { t = await r.text(); } catch (e) { /* ignore */ } throw new Error(`${what} failed: ${r.status} ${t.slice(0, 300)}`); }
    const get = async (path, what) => (await ok(await f(base + path, { headers }), what)).json();
    return {
      training: { async load() { const rows = await get('/rest/v1/app_state?id=eq.1&select=doc', 'training load'); return rows && rows[0] ? rows[0].doc : null; } },
      store: {
        async load() { const rows = await get('/rest/v1/target_state?id=eq.1&select=doc,version', 'load'); return rows && rows[0] ? rows[0] : null; },
        async save(version, doc, audit) {
          const r = await ok(await f(base + '/rest/v1/rpc/target_save_state', { method: 'POST', headers, body: JSON.stringify({ p_version: version, p_doc: doc, p_audit: audit || [] }) }), 'save');
          const v = await r.json(); return v == null ? null : Number(v);
        }
      },
      sales: {
        async list(codes) {
          if (!codes.length) return [];
          const inList = codes.map(c => '"' + String(c).replace(/"/g, '') + '"').join(',');
          return get(`/rest/v1/target_sales?select=branch_code,month,data&branch_code=in.(${encodeURIComponent(inList)})&order=month.asc`, 'sales');
        },
        async upsert(rows) {
          await ok(await f(base + '/rest/v1/target_sales?on_conflict=branch_code,month', { method: 'POST', headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows.map(r => ({ ...r, updated_at: new Date().toISOString() }))) }), 'sales upsert');
        },
        async logRun(run) { await ok(await f(base + '/rest/v1/target_sync_log', { method: 'POST', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify(run) }), 'sync log'); },
        async lastRuns(n) { return get(`/rest/v1/target_sync_log?select=status,records,months,note,started_at,finished_at&order=id.desc&limit=${n}`, 'sync log read'); }
      }
    };
  }

  return { createServer, supabaseAdapters };
});
