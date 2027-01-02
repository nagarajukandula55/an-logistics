const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadLibrary } = require('./helpers/load-library.cjs');

test('daily tracking accepts dated repeat scans and rejects backward status', () => {
  const { readCourierTrackingRows, validateTrackingStep } = loadLibrary('courier-tracking-import');
  const rows = readCourierTrackingRows('updates.csv', Buffer.from('tracking_code,status,event_at,note\nAN-ABCDEF12,IN_TRANSIT,2020-01-02T10:00:00Z,Hub scan\nAN-ABCDEF12,IN_TRANSIT,2020-01-03T10:00:00Z,Another hub\n'));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].status, 'IN_TRANSIT');
  assert.equal(validateTrackingStep('IN_TRANSIT', 'IN_TRANSIT'), null);
  assert.match(validateTrackingStep('IN_TRANSIT', 'PICKED_UP'), /backwards/);
  assert.throws(() => readCourierTrackingRows('updates.csv', Buffer.from('tracking_code,status,event_at\nAN-ABCDEF12,CANCELLED,2020-01-02\n')), /operations review/);
});

test('courier bill parser keeps weight, cost and shipment type separate', () => {
  const { readCourierBillRows } = loadLibrary('courier-billing-review');
  const [row] = readCourierBillRows('bill.csv', Buffer.from('tracking_code,billed_weight_kg,courier_charge,surcharge,shipment_type,billed_at\nAN-ABCDEF12,2.5,99,12,DOC,2020-01-02\n'));
  assert.equal(row.billedWeightKg, 2.5);
  assert.equal(row.courierCharge, 99);
  assert.equal(row.surcharge, 12);
  assert.equal(row.shipmentType, 'DOC');
  assert.throws(() => readCourierBillRows('bill.csv', Buffer.from('tracking_code,billed_weight_kg,courier_charge,billed_at\nAN-ABCDEF12,2,-1,2020-01-02\n')), /nonnegative/);
});
