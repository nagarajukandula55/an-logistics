const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const mod = { exports: {} };
const source = fs.readFileSync(path.join(__dirname, '..', 'src/lib/mlb-safe-rate.ts'), 'utf8');
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module: mod, exports: mod.exports });
const rate = (overrides) => mod.exports.mlbSafeSellRate({ costPrice: 26.43, weightBasis: 'FLAT', minWeightKg: 0, maxWeightKg: 0.1, pickupChargePerKg: 7, pickupMinimumCharge: 35, fuelSurchargePercent: 36.5, includesFuelSurcharge: false, ...overrides });

test('flat MLB band includes pickup minimum inside the rate without adding FSC a second time', () => {
  assert.equal(rate({}), 122.86);
});

test('per-kg MLB band reserves enough pickup at its lightest billable weight', () => {
  assert.equal(rate({ costPrice: 39.46, weightBasis: 'UP_TO_BAND', minWeightKg: 0, maxWeightKg: 5 }), 148.92);
  assert.equal(rate({ costPrice: 38.39, weightBasis: 'UP_TO_BAND', minWeightKg: 5, maxWeightKg: 10 }), 90.78);
});

test('workbook fuel flag does not change a rate already uplifted by 55 percent', () => {
  assert.equal(rate({ includesFuelSurcharge: true }), 122.86);
});

test('known book cost is included in a B2C MLB rate', () => {
  assert.equal(rate({ bookCost: 12 }), 146.86);
});

test('inclusive three-kilo minimum has enough pickup allowance at three kilos', () => {
  const pricePerKg = rate({ costPrice: 50, weightBasis: 'BAND', minWeightKg: 3, maxWeightKg: 25 });
  assert.ok(pricePerKg * 3 >= 2 * (50 * 3 + 35));
});
