/*
 * foodics-sync.js — the daily sales pull, run by the Claude scheduled task in the
 * Operations Manager's signed-in Chrome. It holds no data and no secret.
 *
 * Step 1 (in a console.foodics.com tab):
 *     await btwFoodicsPull({ months, branchIds, products })
 *   months    [{ month: 'YYYY-MM', through: N }]  — day N is the last full day to count
 *   branchIds { RD03002: '<foodics branch id>', … }
 *   products  { '<sku>': 'Coffee' | 'Dessert' | 'Bakery' | 'Sandwich' | 'Other' }  (from op "config")
 *   → rows ready for op "importSales": [{ code, month, data: { sales, orders, sections, through, daily, unknown, items } }]
 *     items: [[sku, name, net sales all channels, net sales cashier]] for every product sold that month
 *
 * Step 2 (in a btw-sa.github.io/target tab, signed in as a full-access user):
 *     await btwTargetImport(rows)
 *
 * Sales are net (after discounts, before VAT). Cashier = Foodics order source 1
 * (dine-in + takeaway at the till); "all" = every source, delivery apps included.
 */
(function (root) {
  'use strict';
  const SECTIONS = ['Coffee', 'Dessert', 'Bakery', 'Sandwich', 'Other', 'Unclassified'];
  const pad = n => String(n).padStart(2, '0');
  const r2 = x => Math.round(x * 100) / 100;

  async function reading(body) {
    const meta = document.querySelector('meta[name=csrf-token]');
    if (!meta) throw new Error('Not on a signed-in Foodics console page.');
    const res = await fetch('/reports-api/reading', {
      method: 'POST', credentials: 'include',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'X-CSRF-TOKEN': meta.content, 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify(body)
    });
    if (res.status === 401 || res.status === 419) throw new Error('Foodics session expired — sign in to console.foodics.com again.');
    if (!res.ok) throw new Error('Foodics report ' + body.url + ' failed: HTTP ' + res.status);
    const j = await res.json();
    if (j.links && j.links.next) throw new Error('Foodics returned more than one page for ' + body.url + ' — paging needed.');
    return j.data || [];
  }

  async function btwFoodicsPull({ months, branchIds, products }) {
    const ids = Object.values(branchIds);
    const codeOf = Object.fromEntries(Object.entries(branchIds).map(([c, id]) => [id, c]));
    const rows = [];
    for (const { month, through } of months) {
      if (!(through >= 1)) continue;
      const from = month + '-01', to = month + '-' + pad(through);
      const date = from + ' - ' + to;
      const out = {};
      for (const code of Object.keys(branchIds)) out[code] = {
        sales: { all: 0, cashier: 0 }, orders: { all: 0, cashier: 0 },
        sections: { all: Object.fromEntries(SECTIONS.map(s => [s, 0])), cashier: Object.fromEntries(SECTIONS.map(s => [s, 0])) },
        through, daily: [], unknown: {}
      };
      // totals by order source, all branches in one call
      for (const r of await reading({ url: '/v2/sales-by-branch', filters: { branches: ids }, group_by: 'order_source', page: 1, date })) {
        const o = out[codeOf[r.branch_id] || r.branch_reference]; if (!o) continue;
        o.sales.all += r.net_sales || 0; o.orders.all += r.order_count || 0;
        if (Number(r.order_source) === 1) { o.sales.cashier += r.net_sales || 0; o.orders.cashier += r.order_count || 0; }
      }
      // product mix per branch; items keeps each product: [sku, name, all channels, cashier]
      const items = {};
      for (const [code, id] of Object.entries(branchIds)) {
        items[code] = {};
        const o = out[code];
        for (const p of await reading({ url: '/v2/sales-by-product', filters: { branches: [id] }, group_by: 'order_source', page: 1, date })) {
          const sec = products[p.product_sku] || 'Unclassified';
          const v = p.net_sales || 0;
          o.sections.all[sec] += v;
          if (Number(p.order_source) === 1) o.sections.cashier[sec] += v;
          if (v) {
            const k = p.product_sku || p.product_id;
            const it = items[code][k] = items[code][k] || [k, p.product || '', 0, 0];
            it[2] += v; if (Number(p.order_source) === 1) it[3] += v;
          }
          if (sec === 'Unclassified' && v) {
            const k = p.product_sku || p.product_id;
            const u = o.unknown[k] = o.unknown[k] || { sku: k, name: p.product || '', sales: 0 };
            u.sales += v;
          }
        }
      }
      // daily totals (all channels), one call per day for all branches
      for (let d = 1; d <= through; d++) {
        const day = month + '-' + pad(d);
        const dow = new Date(day + 'T12:00:00Z').getUTCDay();
        const seen = {};
        for (const r of await reading({ url: '/v2/sales-by-branch', filters: { branches: ids }, page: 1, date: day + ' - ' + day })) {
          const code = codeOf[r.branch_id] || r.branch_reference; if (!out[code]) continue;
          seen[code] = (seen[code] || 0) + (r.net_sales || 0);
        }
        for (const code of Object.keys(out)) out[code].daily.push({ day: d, dow, sales: r2(seen[code] || 0) });
      }
      for (const [code, o] of Object.entries(out)) {
        o.sales.all = r2(o.sales.all); o.sales.cashier = r2(o.sales.cashier);
        for (const ch of ['all', 'cashier']) for (const s of SECTIONS) o.sections[ch][s] = r2(o.sections[ch][s]);
        o.unknown = Object.values(o.unknown).map(u => ({ ...u, sales: r2(u.sales) })).sort((a, b) => b.sales - a.sales);
        o.items = Object.values(items[code] || {}).map(([s, n, a, c]) => [s, n, r2(a), r2(c)]).sort((a, b) => b[2] - a[2]);
        rows.push({ code, month, data: o });
      }
    }
    return rows;
  }

  async function btwTargetCall(body) {
    const cfg = root.BTW_CONFIG || {};
    const token = localStorage.getItem('btw-session');
    if (!token) throw new Error('Not signed in to btw-sa.github.io/target — sign in again.');
    const res = await fetch(String(cfg.supabaseUrl).replace(/\/+$/, '') + '/functions/v1/btw-target', {
      method: 'POST',
      headers: { 'content-type': 'application/json', apikey: cfg.publishableKey, 'x-btw-session': token },
      body: JSON.stringify(body)
    });
    const j = await res.json().catch(() => null);
    if (!res.ok || !j || j.error) throw new Error((j && j.error && (j.error.code + ': ' + j.error.message)) || ('HTTP ' + res.status));
    return j;
  }
  const btwTargetConfig = () => btwTargetCall({ op: 'config' });
  const btwTargetImport = rows => btwTargetCall({ op: 'importSales', rows });

  Object.assign(root, { btwFoodicsPull, btwTargetConfig, btwTargetImport });
})(typeof window !== 'undefined' ? window : globalThis);
