const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const sourceModule = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', 'src/lib/walkin-source-rate.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module: sourceModule, exports: sourceModule.exports, Math });

function load(overrides = {}) {
  const file = path.join(__dirname, '..', 'src/lib/actions/route-pricing.ts');
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const mod = { exports: {} };
  const mocks = {
    zod: require('zod'),
    '@/lib/tenant': { requireTenantSession: async () => ({ isStaff: true, session: { user: { id: 'admin', role: 'ADMIN' } } }) },
    '@/lib/validation': { pincodeSchema: require('zod').z.string().regex(/^[1-9]\d{5}$/) },
    '@/lib/prisma': { prisma: { courierCostRateMatrix: { findFirst: async () => ({ courierPartnerId: 'dtdc', courierPartner: { name: 'DTDC' }, name: 'Priority', sourceFile: 'source.xlsx', includesFuelSurcharge: true, rows: [
      { lane: 'LOCAL', weightBasis: 'FLAT', maxWeightKg: 0.25, costPrice: 10 },
      { lane: 'LOCAL', weightBasis: 'FLAT', maxWeightKg: 0.5, costPrice: 20 },
      { lane: 'LOCAL', weightBasis: 'ADDITIONAL_500G', costPrice: 5 },
      { lane: 'ROI_B', weightBasis: 'FLAT', maxWeightKg: 0.25, costPrice: 25 },
      { lane: 'ROI_B', weightBasis: 'FLAT', maxWeightKg: 0.5, costPrice: 40 },
      { lane: 'ROI_B', weightBasis: 'ADDITIONAL_500G', costPrice: 10 },
      { lane: 'ROI_B', weightBasis: 'PER_KG', minWeightKg: 3, maxWeightKg: 10, costPrice: 20 },
    ] }) } } },
    '@/lib/courier-queries': { findServiceableBranches: async () => [] },
    '@/lib/volumetric-weight': { calculateVolumetricWeight: ({ actualWeightKg, lengthCm, widthCm, heightCm }) => ({ chargeableWeightKg: Math.max(actualWeightKg, lengthCm * widthCm * heightCm / 5000) }) },
    '@/lib/walkin-source-rate': sourceModule.exports,
    '@/lib/pincode-coverage': { getPincodeCoverage: pin => pin === '530001' ? { deliveryStatus: 'Delivery', endMileTatDays: 0, pickupStatus: 'Normal Pick Up Service Available' } : pin === '522268' ? { deliveryStatus: 'Delivery', pickupStatus: 'Normal Pick Up Service Available' } : null, hasDeliveryCoverage: record => record?.deliveryStatus === 'Delivery' },
    ...overrides,
  };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: name => name in mocks ? mocks[name] : require(name), FormData, console, process, Date });
  return mod.exports;
}

function form(values = {}) {
  const fd = new FormData();
  for (const [key, value] of Object.entries({ pickupPincode: '522268', deliveryPincode: '530001', shipmentType: 'DOC', lane: 'AUTO_SAFE', weightKg: '1', discountPercent: '0', additionalCharge: '0', taxPercent: '18', ...values })) fd.set(key, value);
  return fd;
}

test('document route gets a flagged safe estimate without dimensions or a branch mapping', async () => {
  const result = await load().calculateRoutePricingAction(form());
  assert.equal(result.prices[0].lane, 'ROI_B');
  assert.equal(result.prices[0].customerTotal, 118);
  assert.match(result.notice, /branch is not mapped/i);
  assert.equal(result.endMileTatDays, 0);
});

test('non-document material requires dimensions and uses volumetric weight', async () => {
  const action = load().calculateRoutePricingAction;
  await assert.rejects(() => action(form({ shipmentType: 'NON_DOC' })), /lengthCm|dimensions/i);
  const result = await action(form({ shipmentType: 'NON_DOC', lengthCm: '50', widthCm: '50', heightCm: '10' }));
  assert.equal(result.chargeableWeightKg, 5);
  assert.equal(result.prices[0].customerTotal, 236);
});

test('unknown destination does not produce a price', async () => {
  const result = await load().calculateRoutePricingAction(form({ deliveryPincode: '999999' }));
  assert.equal(result.prices.length, 0);
  assert.match(result.notice, /not marked deliverable/i);
});
