const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const path = require('node:path');

const source = path.join(__dirname, '..', 'src/lib/walkin-source-rate.ts');
const moduleRef = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(source, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { module: moduleRef, exports: moduleRef.exports });
const { priorityCost, priorityPickupCost } = moduleRef.exports;
const matrices = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'prisma/rate-data/dtdc-rates.json'), 'utf8')).matrices;
const rows = segment => matrices.find(m => m.customerSegment === segment && m.serviceCode === 'PRIORITY').rows.map(row => ({ ...row, costPrice: Math.round(row.sourceCostPrice * 1.55 * 100) / 100 }));

test('document weight follows the supplied 250 g, 500 g and additional 500 g rows', () => {
  const dox = rows('DOX');
  const local = dox.filter(r => r.lane === 'LOCAL');
  assert.equal(priorityCost(dox, 'DOC', 'LOCAL', 0.2), local.find(r => r.maxWeightKg === 0.25).costPrice);
  assert.equal(priorityCost(dox, 'DOC', 'LOCAL', 0.5), local.find(r => r.maxWeightKg === 0.5 && r.weightBasis === 'FLAT').costPrice);
  assert.equal(priorityCost(dox, 'DOC', 'LOCAL', 0.51), Math.round((local.find(r => r.maxWeightKg === 0.5 && r.weightBasis === 'FLAT').costPrice + local.find(r => r.weightBasis === 'ADDITIONAL_500G').costPrice) * 100) / 100);
  assert.equal(priorityCost(dox, 'DOC', 'LOCAL', 1.01), Math.round((local.find(r => r.maxWeightKg === 0.5 && r.weightBasis === 'FLAT').costPrice + 2 * local.find(r => r.weightBasis === 'ADDITIONAL_500G').costPrice) * 100) / 100);
});

test('material uses the source per-kg band and minimum 3 kg weight', () => {
  const nonDox = rows('NON_DOX');
  const local = nonDox.filter(r => r.lane === 'LOCAL');
  assert.equal(priorityCost(nonDox, 'NON_DOC', 'LOCAL', 0.5), Math.round(3 * local.find(r => r.minWeightKg === 3).costPrice * 100) / 100);
  assert.equal(priorityCost(nonDox, 'NON_DOC', 'LOCAL', 25.1), Math.round(26 * local.find(r => r.minWeightKg === 25.001).costPrice * 100) / 100);
  assert.equal(priorityCost(nonDox, 'NON_DOC', 'UNKNOWN', 5), null);
});

test('pickup uses the workbook per-kg charge with a minimum per consignment', () => {
  assert.equal(priorityPickupCost(0.25, 7, 35), 35);
  assert.equal(priorityPickupCost(5, 7, 35), 35);
  assert.equal(priorityPickupCost(5.1, 7, 35), 42);
  assert.equal(priorityPickupCost(3, null, null), 0);
});
