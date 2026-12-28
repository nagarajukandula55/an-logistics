const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(prisma, customerId = 'client-a') {
  prisma.managedInvoiceLine ??= { findUnique: async () => null };
  const cache = {};
  function loadLibrary(name) {
    if (cache[name]) return cache[name].exports;
    const mod = cache[name] = { exports: {} };
    const source = fs.readFileSync(path.join(__dirname, '../src/lib', name + '.ts'), 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    vm.runInNewContext(code, { module: mod, exports: mod.exports, require: n => n.startsWith('./') ? loadLibrary(n.slice(2)) : n.startsWith('@/lib/') ? loadLibrary(n.slice(6)) : require(n), Buffer, process, Date });
    return mod.exports;
  }
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, '../src/lib/actions/managed-operations.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const measurements = { exports: {} };
  const measurementSource = fs.readFileSync(path.join(__dirname, '../src/lib/package-measurements.ts'), 'utf8');
  const measurementCode = ts.transpileModule(measurementSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(measurementCode, { module: measurements, exports: measurements.exports, require });
  const mocks = {
    '@/lib/prisma': { prisma },
    '@/lib/managed-import': {},
    '@/lib/managed-notifications': { queueManagedEvent: async () => {} },
    '@/lib/package-measurements': measurements.exports,
    '@/lib/onboarding': { requireOnboardingAdmin: async () => ({ tenantId: 'internal' }) },
    '@/lib/managed-access': { requireManagedOperations: async () => ({}) },
    '@/lib/customer-session': { requireCustomerSession: async () => ({ customerId }) },
    '@/lib/portal-invites': { preparePortalInvite: async () => null, deliverPortalInvite: async () => 'EXISTING' },
    '@/lib/managed-document-storage': { storeShipmentDocument: async () => 'drive-file' },
    '@/lib/any-pay-accounting': { syncAnyPay: async () => {} },
    'next/cache': { revalidatePath() {} },
  };
  vm.runInNewContext(code, { module, exports: module.exports, require: name => mocks[name] ?? (name.startsWith('@/lib/') ? loadLibrary(name.slice(6)) : require(name)), FormData, File, Buffer, Date, process, console });
  return module.exports;
}
function form(values) { const f = new FormData(); for (const [k,v] of Object.entries(values)) f.set(k,v); return f; }
const measurements = { weightKg: '2.5', lengthCm: '30', breadthCm: '20', heightCm: '15' };
const contents = { restrictedGoodsClear: 'yes', packedItems: 'Clothing | 1', declaredValue: '1000', insuranceRequired: 'no',
  pickupContactName: 'Sender', pickupContactPhone: '9876543210', deliveryContactName: 'Receiver', deliveryContactPhone: '9876543211',
  pickupDate: '2026-12-27', invoiceNumber: '', ewayBill: '' };

test('booking requests cannot use another customer location', async () => {
  let query, created = false;
  const actions = load({ customerLocation: { findFirst: async q => { query = q; return null; } }, managedBookingRequest: { create: async () => { created = true; } } });
  const result = await actions.requestManagedBookingAction({}, form({ ...measurements, ...contents, locationId: 'other-location', deliveryLocationId: 'other-delivery', details: 'Ship one parcel to Delhi' }));
  assert.equal(result.ok, false); assert.equal(query.where.customerId, 'client-a'); assert.equal(created, false);
});
test('confirmation requires an AWB belonging to the same client and location', async () => {
  let query, updated = false;
  const tx = {
    managedBookingRequest: { findUnique: async () => ({ id: 'r', customerId: 'client-a', locationId: 'loc-a', status: 'REQUESTED', restrictedGoodsClear: true, goodsReviewedAt: new Date() }), updateMany: async () => { updated = true; return { count: 1 }; } },
    managedShipment: { findUnique: async q => { query = q; return { id: 's', locationId: 'loc-b' }; } },
  };
  const actions = load({ $transaction: async fn => fn(tx) });
  const result = await actions.confirmManagedRequestAction({}, form({ requestId: 'r', awb: 'abc123' }));
  assert.equal(result.ok, false); assert.equal(query.where.customerId_awb.customerId, 'client-a'); assert.equal(query.where.customerId_awb.awb, 'ABC123'); assert.equal(updated, false);
});
test('instant booking cannot be confirmed without a paid invoice', async () => {
  let shipmentRead = false;
  const tx = {
    managedBookingRequest: { findUnique: async () => ({ id: 'r', customerId: 'client-a', status: 'REQUESTED',
      customer: { managedBillingCycle: 'PER_SHIPMENT' }, prepaymentLine: { invoice: { status: 'ISSUED' } } }) },
    managedShipment: { findUnique: async () => { shipmentRead = true; } },
  };
  const actions = load({ $transaction: async fn => fn(tx) });
  const result = await actions.confirmManagedRequestAction({}, form({ requestId: 'r', awb: 'ABC123' }));
  assert.equal(result.ok, false); assert.match(result.error, /Verified payment/); assert.equal(shipmentRead, false);
});
test('paid instant invoice is linked to the confirmed shipment', async () => {
  let linked;
  const tx = {
    managedBookingRequest: { findUnique: async () => ({ id: 'r', customerId: 'client-a', locationId: 'loc-a', status: 'REQUESTED',
      customer: { managedBillingCycle: 'PER_SHIPMENT' }, prepaymentLine: { id: 'line', invoice: { status: 'PAID' } },
      restrictedGoodsClear: true, goodsReviewedAt: new Date() }), updateMany: async () => ({ count: 1 }) },
    managedShipment: { findUnique: async () => ({ id: 'shipment', locationId: 'loc-a' }) },
    managedInvoiceLine: { update: async q => { linked = q; } },
  };
  const actions = load({ $transaction: async fn => fn(tx) });
  const result = await actions.confirmManagedRequestAction({}, form({ requestId: 'r', awb: 'ABC123' }));
  assert.equal(result.ok, true); assert.equal(linked.where.id, 'line'); assert.equal(linked.data.shipmentId, 'shipment');
});

test('booking requests snapshot both saved locations and reject foreign delivery addresses', async () => {
  const pickup = { id: 'p', code: 'P1', name: 'Warehouse', address: 'Main road', city: 'Delhi', pincode: '110001', contactName: null, contactPhone: null };
  const delivery = { id: 'd', code: 'D1', name: 'Store', address: 'Market road', city: 'Pune', pincode: '411001', contactName: 'Receiver', contactPhone: '12345' };
  let saved;
  const actions = load({
    customerLocation: { findFirst: async ({ where }) => {
      assert.equal(where.customerId, 'client-a');
      return where.id === 'p' && where.pickupEnabled ? pickup : where.id === 'd' && where.deliveryEnabled ? delivery : null;
    } },
    $transaction: async fn => fn({ managedBookingRequest: { create: async ({ data }) => { saved = data; return { id: 'r' }; } } }),
  });
  assert.equal((await actions.requestManagedBookingAction({}, form({ ...measurements, locationId: 'p', deliveryLocationId: 'foreign', details: 'One parcel for delivery' }))).ok, false);
  assert.equal(saved, undefined);
  assert.equal((await actions.requestManagedBookingAction({}, form({ ...measurements, ...contents, locationId: 'p', deliveryLocationId: 'd', details: 'One parcel for delivery' }))).ok, true);
  assert.equal(saved.pickupSnapshot.address, 'Main road'); assert.equal(saved.deliverySnapshot.address, 'Market road');
  assert.equal(saved.deliveryLocationId, 'd');
  assert.equal(saved.weightKg, 2.5); assert.equal(saved.lengthCm, 30); assert.equal(saved.breadthCm, 20); assert.equal(saved.heightCm, 15);
});

test('package measurements must be present, positive and within limits', async () => {
  const actions = load({ customerLocation: { findFirst: async () => { throw new Error('Unexpected lookup'); } } });
  for (const change of [{ weightKg: '' }, { weightKg: '0' }, { lengthCm: '-1' }, { breadthCm: '501' }, { heightCm: 'abc' }]) {
    const result = await actions.requestManagedBookingAction({}, form({ ...measurements, ...change, locationId: 'p', deliveryLocationId: 'd', details: 'One parcel for delivery' }));
    assert.equal(result.ok, false);
  }
});

test('confirmation rejects a shipment with a different delivery address', async () => {
  let updated = false;
  const tx = {
    managedBookingRequest: { findUnique: async () => ({ customerId: 'client-a', locationId: 'p', deliveryLocationId: 'd', status: 'REQUESTED', restrictedGoodsClear: true, goodsReviewedAt: new Date() }), updateMany: async () => { updated = true; return { count: 1 }; } },
    managedShipment: { findUnique: async () => ({ id: 's', locationId: 'p', deliveryLocationId: 'other' }) },
  };
  const result = await load({ $transaction: async fn => fn(tx) }).confirmManagedRequestAction({}, form({ requestId: 'r', awb: 'ABC123' }));
  assert.equal(result.ok, false); assert.equal(updated, false);
});
