const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(channel, document, eventKey = "document-attachment:d1") {
  const calls = [], updates = [];
  const item = { id: 'n1', customerId: 'c1', channel, audience: 'CUSTOMER', eventKey,
    customer: { isActive: true, managedOperations: true, email: 'client@example.com', billingEmail: 'billing@example.com', managedTelegram: { chatId: 'chat1' } } };
  const prisma = { managedNotification: {
    findMany: async q => { calls.push(['query', q]); return [item]; },
    updateMany: async () => ({ count: 1 }), update: async q => { updates.push(q.data); },
  }, managedShipmentDocument: { findFirst: async q => { calls.push(['document', q]); return document; } },
    managedInvoice: { findFirst: async q => { calls.push(['invoice', q]); return { number: 'INV1', invoicePdfDriveFileId: 'drive1', billTo: { email: 'accounts@example.com' } }; } } };
  const mocks = {
    '@/lib/prisma': { prisma }, '@/lib/managed-notification-utils': { managedPublicUrl: () => 'https://logistics.example.com' },
    '@/lib/managed-document-storage': { readShipmentDocument: async doc => new Uint8Array(doc.bytes).buffer },
    '@/lib/google-drive': { downloadFileFromGoogleDrive: async () => ({ bytes: new ArrayBuffer(3) }) },
    '@/lib/managed-notification-content': { managedNotificationContent: async () => ({ subject: 'Document', message: 'Ready', url: 'https://logistics.example.com/portal' }), escapeNotificationHtml: x => x },
    '@/lib/integration-settings': { getEmailConfig: async () => ({ resendApiKey: 'configured', emailFrom: 'sender' }), getTelegramConfig: async () => ({ botToken: 'configured' }) },
    '@/lib/email': { sendEmailWithResult: async p => { calls.push(['email', p]); return { ok: true }; } },
    '@/lib/telegram': { sendTelegramDocumentBytes: async (...p) => { calls.push(['telegram', p]); return true; }, sendRawTelegramMessage: async () => { throw Error('unexpected'); } },
  };
  const mod = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, '../src/lib/managed-notifications.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: n => mocks[n] ?? require(n), Buffer, Uint8Array, Date, process });
  return { api: mod.exports, calls, updates };
}

for (const channel of ['EMAIL', 'TELEGRAM']) test(`send only the selected ${channel} notification with the scoped attachment`, async () => {
  const { api, calls, updates } = load(channel, { name: 'POD.pdf', mimeType: 'application/pdf', bytes: Buffer.from('%PDF-test') });
  const result = await api.dispatchManagedNotifications(1, 'n1');
  assert.equal(result.sent, 1);
  assert.equal(calls[0][1].where.id, 'n1');
  assert.equal(calls[1][1].where.shipment.customerId, 'c1');
  assert.equal(calls[2][0], channel === 'EMAIL' ? 'email' : 'telegram');
  assert.equal(updates[0].status, 'SENT');
});

test('missing or foreign attachment is never sent', async () => {
  const { api, calls, updates } = load('EMAIL', null);
  assert.equal((await api.dispatchManagedNotifications(1, 'n1')).skipped, 1);
  assert.equal(calls.length, 2);
  assert.equal(updates[0].status, 'FAILED');
});

test('invoice PDF uses the billing email snapshot and customer-scoped invoice', async () => {
  const { api, calls } = load('EMAIL', null, 'invoice-pdf:inv1:attempt');
  assert.equal((await api.dispatchManagedNotifications(1, 'n1')).sent, 1);
  const invoiceQueries = calls.filter(c => c[0] === 'invoice');
  assert.ok(invoiceQueries.every(c => c[1].where.customerId === 'c1'));
  const email = calls.find(c => c[0] === 'email')[1];
  assert.equal(email.to, 'accounts@example.com');
  assert.equal(email.attachments[0].filename, 'INV1.pdf');
});
