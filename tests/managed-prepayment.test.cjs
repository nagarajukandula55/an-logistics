const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { loadLibrary } = require('./helpers/load-library.cjs');
function load(prisma) {
  const src = fs.readFileSync(path.join(__dirname, '../src/lib/actions/managed-billing.ts'), 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mocks = { '@/lib/prisma': { prisma }, '@/lib/onboarding': { requireOnboardingAdmin: async () => ({}) },
    '@/lib/any-pay-accounting': {}, '@/lib/managed-document-storage': {},
    '@/lib/managed-notifications': { queueManagedEvent: async () => {} }, 'next/cache': { revalidatePath() {} } };
  const mod = { exports: {} };
  vm.runInNewContext(js, { module: mod, exports: mod.exports, require: n => mocks[n] ?? (n.startsWith('@/lib/') ? loadLibrary(n.slice(6)) : require(n)),
    Date, Buffer, FormData, File, process });
  return mod.exports;
}
const request = { id: 'r1', status: 'REQUESTED', restrictedGoodsClear: true, goodsReviewedAt: new Date(),
  boxes: [{ weightKg: 2, lengthCm: 10, breadthCm: 10, heightCm: 10 }],
  packedItems: [{ name: 'Clothing', quantity: 1 }], declaredValuePaisa: 100000, insuranceRequired: true,
  bookingMeta: { pickupContactName: 'A', pickupContactPhone: '9876543210', deliveryContactName: 'B', deliveryContactPhone: '9876543211',
    pickupDate: '2026-12-27', invoiceNumber: '', ewayBill: '' },
  deliveryLocation: { address: 'Road', city: 'Delhi', state: 'Delhi', pincode: '110001' },
  customer: { id: 'c1', isActive: true, managedOperations: true, managedBillingCycle: 'PER_SHIPMENT', billingName: 'Client', billingAddress: 'Road',
    billingEmail: 'a@example.com', billingState: 'Delhi', gstin: null, phone: null, bizFlowConnection: null,
    managedRate: { stepKg: 0.5, divisor: 5000, pricePerStepPaisa: 1000, taxBasisPoints: 1800 } } };
test('instant invoice includes freight, insurance, extras and GST once', async () => {
  let saved;
  const tx = { managedBookingRequest: { findUnique: async () => request }, managedInvoice: { create: async q => { saved = q.data; } } };
  const api = load({ $transaction: async fn => fn(tx) });
  const form = new FormData(); form.set('requestId', 'r1'); form.set('verified', 'yes'); form.set('extras', '20'); form.set('reason', 'Handling');
  assert.equal((await api.draftPrepaymentInvoiceAction({}, form)).ok, true);
  assert.equal(saved.paymentDays, 0); assert.equal(saved.lines.create.bookingRequestId, 'r1');
  assert.equal(saved.subtotalPaisa, 8500); assert.equal(saved.taxPaisa, 1530); assert.equal(saved.totalPaisa, 10030);
});
test('duplicate prepayment invoice is rejected', async () => {
  const tx = { managedBookingRequest: { findUnique: async () => ({ ...request, prepaymentLine: { id: 'existing' } }) } };
  const form = new FormData(); form.set('requestId', 'r1');
  const result = await load({ $transaction: async fn => fn(tx) }).draftPrepaymentInvoiceAction({}, form);
  assert.equal(result.ok, false); assert.match(result.error, /already exists/);
});
