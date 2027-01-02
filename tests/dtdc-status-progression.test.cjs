const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadLibrary } = require('./helpers/load-library.cjs');

const { shouldApplyDtdcStatus } = loadLibrary('courier-providers/dtdc-status');

test('DTDC updates advance a shipment and ignore delayed or terminal updates', () => {
  assert.equal(shouldApplyDtdcStatus('ASSIGNED', 'IN_TRANSIT'), true);
  assert.equal(shouldApplyDtdcStatus('OUT_FOR_DELIVERY', 'IN_TRANSIT'), false);
  assert.equal(shouldApplyDtdcStatus('OUT_FOR_DELIVERY', 'DELIVERED'), true);
  assert.equal(shouldApplyDtdcStatus('DELIVERED', 'IN_TRANSIT'), false);
  assert.equal(shouldApplyDtdcStatus('CANCELLED', 'DELIVERED'), false);
});
