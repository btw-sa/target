// foodics-sync.js against a stand-in Foodics report API: node --test test/sync.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

test('btwFoodicsPull: sections, unknown products and the product list per branch', async () => {
  const calls = [];
  global.document = { querySelector: () => ({ content: 'csrf' }) };
  global.fetch = async (url, opt) => {
    const b = JSON.parse(opt.body); calls.push(b);
    let data = [];
    if (b.url === '/v2/sales-by-branch' && b.group_by) data = [{ branch_id: 'id-a', order_source: 1, net_sales: 80, order_count: 8 }, { branch_id: 'id-a', order_source: 3, net_sales: 20, order_count: 1 }];
    else if (b.url === '/v2/sales-by-product') data = [
      { product_sku: 'C1', product: 'Latte', order_source: 1, net_sales: 60 }, { product_sku: 'C1', product: 'Latte', order_source: 3, net_sales: 10 },
      { product_sku: 'D1', product: 'Cake', order_source: 1, net_sales: 20 }, { product_sku: 'N1', product: 'New tea', order_source: 3, net_sales: 10 }];
    else if (b.url === '/v2/sales-by-branch') data = b.date.startsWith('2027-01-01') ? [{ branch_id: 'id-a', net_sales: 100 }] : [];
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  delete require.cache[require.resolve('../scripts/foodics-sync.js')];
  require('../scripts/foodics-sync.js');
  const rows = await globalThis.btwFoodicsPull({ months: [{ month: '2027-01', through: 2 }], branchIds: { A: 'id-a' }, products: { C1: 'Coffee', D1: 'Dessert' } });
  assert.equal(rows.length, 1);
  const d = rows[0].data;
  assert.deepEqual(d.sales, { all: 100, cashier: 80 });
  assert.equal(d.sections.all.Coffee, 70); assert.equal(d.sections.all.Unclassified, 10); assert.equal(d.sections.cashier.Coffee, 60);
  assert.deepEqual(d.unknown, [{ sku: 'N1', name: 'New tea', sales: 10 }]);
  assert.deepEqual(d.items, [['C1', 'Latte', 70, 60], ['D1', 'Cake', 20, 20], ['N1', 'New tea', 10, 0]]);
  assert.deepEqual(d.daily.map(x => x.sales), [100, 0]);
});
