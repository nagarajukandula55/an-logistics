const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadLibrary } = require('./helpers/load-library.cjs');
const { zohoSigners, zohoSubmissionActions } = loadLibrary('zoho-sign-actions');

test('submission binds the intended signers to existing Zoho action IDs and signature fields', () => {
  const signers = zohoSigners({ name: 'Client', email: 'client@example.com' }, { name: 'AN', email: 'an@example.com' });
  const actions = signers.map((s, i) => ({ ...s, action_id: String(i + 1), fields: [{ field_type_name: 'Signature' }] }));
  const result = zohoSubmissionActions(actions, signers);
  assert.equal(result[0].action_id, '1');
  assert.equal(result[1].action_id, '2');
  assert.equal(result[1].signing_order, 1);
  assert.throws(() => zohoSubmissionActions([{ ...actions[0], fields: [] }, actions[1]], signers), /signature field/);
  assert.throws(() => zohoSubmissionActions([actions[0], { ...actions[1], recipient_email: 'other@example.com' }], signers), /signatories/);
});
