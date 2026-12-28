const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadLibrary } = require('./helpers/load-library.cjs');
const { boxesSchema, boxWeights, boxColumns, storedBoxes, importBoxes, parseFormBoxes } = loadLibrary('shipment-boxes');
const { priceManagedShipment, validateManagedPeriod } = loadLibrary('managed-pricing');
const boxes = [
  { weightKg: 10, lengthCm: 10, breadthCm: 10, heightCm: 10 },
  { weightKg: 1, lengthCm: 50, breadthCm: 40, heightCm: 25 }
];
test('each box uses its higher weight before shipment weights are added', () => {
  const w = boxWeights(boxes, 5000);
  assert.equal(w.actualKg, 11);
  assert.equal(w.volumetricKg, 10.2);
  assert.equal(w.chargeableKg, 20);
  const p = priceManagedShipment({ ...boxColumns(boxes) }, { stepKg: 0.5, divisor: 5000, pricePerStepPaisa: 1000, taxBasisPoints: 1800 });
  assert.equal(p.chargeableKg, 20); assert.equal(p.steps, 40); assert.equal(p.amountPaisa, 40000); assert.equal(p.taxPaisa, 7200);
});
test('box dimensions, counts and import data are validated', () => {
  assert.equal(boxesSchema.safeParse([{ weightKg: 1, lengthCm: 10, breadthCm: 10 }]).success, false);
  assert.throws(() => importBoxes({ box_count: '2' }));
  assert.throws(() => importBoxes({ box_count: '3', boxes_json: JSON.stringify(boxes) }));
  assert.equal(importBoxes({ box_count: '2', boxes_json: JSON.stringify(boxes) }).length, 2);
  const columns = boxColumns(boxes);
  assert.equal(columns.weightKg, 11); assert.equal(columns.lengthCm, null);
  assert.equal(storedBoxes(columns).length, 2);
  const form = new FormData(); form.set('boxes', JSON.stringify(boxes));
  assert.equal(parseFormBoxes(form).length, 2);
});
test('legacy single-box measurements still work', () => {
  const b = importBoxes({ box_count: '1', weight_kg: '2.5', length_cm: '30', breadth_cm: '20', height_cm: '15' });
  assert.equal(b[0].weightKg, 2.5);
  assert.equal(storedBoxes(b[0]).length, 1);
});
test('periodic invoices use full calendar periods and instant invoices use requests', () => {
  assert.doesNotThrow(() => validateManagedPeriod('MONTHLY', '2028-02-01', '2028-02-29'));
  assert.doesNotThrow(() => validateManagedPeriod('FORTNIGHTLY', '2026-12-16', '2026-12-31'));
  assert.doesNotThrow(() => validateManagedPeriod('FORTNIGHTLY', '2026-12-01', '2026-12-15'));
  assert.throws(() => validateManagedPeriod('MONTHLY', '2026-12-01', '2026-12-15'));
  assert.throws(() => validateManagedPeriod('PER_SHIPMENT', '2026-12-01', '2026-12-31'));
});
