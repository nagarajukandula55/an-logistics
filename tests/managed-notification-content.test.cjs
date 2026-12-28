const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(prisma, env = {}) {
  const mod = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, '../src/lib/managed-notification-content.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: n => n === '@/lib/prisma' ? { prisma } : require(n), process: { env }, URL });
  return mod.exports;
}
test('document notifications are scoped to the customer and link to their shipment', async () => {
  let query;
  const api = load({ managedShipmentDocument: { findFirst: async q => { query = q; return { name: 'Label.pdf', shipment: { awb: 'ABC123' } }; } },
    bizFlowConnection: { findFirst: async () => ({ partnerRef: 'partner1' }) } }, { MY_BIZ_FLOW_PUBLIC_URL: 'https://biz.example.com' });
  const result = await api.managedNotificationContent({ customerId: 'c1', eventKey: 'document:d1', audience: 'CUSTOMER', message: '' }, 'https://logistics.example.com');
  assert.equal(query.where.shipment.customerId, 'c1');
  assert.match(result.message, /Label.pdf[\s\S]*ABC123/);
  assert.equal(result.url, 'https://biz.example.com/partner/partner1/logistics-service?awb=ABC123');
  assert.equal(api.escapeNotificationHtml('<unsafe>'), '&lt;unsafe&gt;');
});
test('batch tracking sends one portal link and rejects insecure My Biz Flow origins', async () => {
  const api = load({}, { MY_BIZ_FLOW_PUBLIC_URL: 'http://biz.example.com' });
  const result = await api.managedNotificationContent({ customerId: 'c1', eventKey: 'tracking-batch:abc', audience: 'CUSTOMER', message: '3 updated' }, 'https://logistics.example.com');
  assert.equal(result.url, 'https://logistics.example.com/portal/managed');
  assert.equal(result.message, '3 updated');
});

test('attachment notifications resolve the document only within the customer account', async () => {
  let query;
  const api = load({ managedShipmentDocument: { findFirst: async q => { query = q; return { name: 'POD.pdf', shipment: { awb: 'ABC123' } }; } },
    bizFlowConnection: { findFirst: async () => null } });
  const result = await api.managedNotificationContent({ customerId: 'c1', eventKey: 'document-attachment:d1:attempt', audience: 'CUSTOMER', message: '' }, 'https://logistics.example.com');
  assert.equal(query.where.id, 'd1');
  assert.equal(query.where.shipment.customerId, 'c1');
  assert.match(result.message, /POD.pdf[\s\S]*ABC123/);
});
