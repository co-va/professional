import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { startProfessionalBackend } from '../../backend/server.mjs';
import { excel, pdf } from '../../backend/inventory/order-export.mjs';

const order = { orderId: 'order-123', createdAt: '2026-12-06T00:00:00Z', lines: [
  { article: 'A001', name: 'Краситель', packages: 5 },
  { article: '', name: '', packages: 2 },
] };
// Fail directly at the real renderer, rather than masking library failures behind HTTP 502.
assert.ok((await excel(order)).length > 1000);
assert.ok((await pdf(order)).length > 1000);
const facts = { orderId: order.orderId, createdAt: order.createdAt, lines: [
  { savedArticle: 'A001', itemArticle: 'NEW', name: 'Краситель', packages: 5 },
  { savedArticle: '', itemArticle: 'MUST-NOT-APPEAR', name: '', packages: 2 },
  { savedArticle: null, itemArticle: '  CURRENT  ', name: 'Запасной артикул', packages: 1 },
] };
const calls = [];
const backend = await startProfessionalBackend({ port: 0, coreOrigin: 'http://127.0.0.1:9000',
  fetchImpl: async (url, opts) => {
    calls.push({ url: String(url), ...opts });
    const status = opts.headers.authorization === 'Bearer denied' ? 403 : 200;
    return new Response(JSON.stringify(status === 200 ? facts : {}), { status });
  },
});
try {
  const url = 'http://127.0.0.1:' + backend.address().port + '/inventory/orders/order-123/export/';
  const auth = { headers: { Authorization: 'Bearer fixture' } };
  assert.equal((await fetch(url + 'pdf')).status, 401);
  assert.equal(calls.length, 0);
  assert.equal((await fetch(url + 'pdf', { headers: { Authorization: 'Bearer denied' } })).status, 403);
  const x = await fetch(url + 'xlsx', auth);
  assert.equal(x.status, 200, x.ok ? undefined : await x.text());
  assert.match(x.headers.get('content-disposition'), /zakaz_ORDER123\.xlsx/);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(await x.arrayBuffer()));
  const sheet = book.getWorksheet('Заказ');
  assert.equal(sheet.columnCount, 3);
  assert.deepEqual(sheet.getRow(1).values.slice(1), ['Артикул','Наименование','Количество, шт.']);
  assert.deepEqual(sheet.getRow(2).values.slice(1), ['A001','Краситель',5]);
  assert.equal(sheet.getCell('A3').value, null);
  assert.equal(sheet.getCell('B3').value, null);
  assert.equal(sheet.getCell('C3').value, 2);
  assert.deepEqual(sheet.getRow(4).values.slice(1), ['CURRENT','Запасной артикул',1]);
  const p = await fetch(url + 'pdf', auth);
  assert.equal(p.status, 200, p.ok ? undefined : await p.text());
  assert.equal(p.headers.get('content-type'), 'application/pdf');
  const bytes = Buffer.from(await p.arrayBuffer());
  assert.equal(bytes.subarray(0,5).toString(), '%PDF-');
  assert.ok(bytes.length > 1000);
  assert.equal((await fetch(url + 'csv', auth)).status, 400);
  assert.equal((await fetch(url + 'pdf', { ...auth, method: 'POST' })).status, 405);
  assert.ok(calls.every(call => call.url === 'http://127.0.0.1:9000/inventory/orders/order-123/export-data' && call.redirect === 'error'));
  assert.ok(calls.every(call => call.headers.authorization === 'Bearer fixture' || call.headers.authorization === 'Bearer denied'));
} finally {
  await new Promise(resolve => backend.close(resolve));
}
console.log('PASS: Professional owns PDF/XLSX rendering, exact stored order, three columns, tenant authorization delegated to Core');
