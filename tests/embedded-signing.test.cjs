const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { loadLibrary } = require('./helpers/load-library.cjs');

function setup(email = 'client@example.com', remoteName = 'AN Logistics managed agreement a1') {
  const calls = [];
  const agreement = { id: 'a1', customerId: 'c1', embeddedClient: true, signerEmail: 'client@example.com', status: 'SENT', externalEnvelopeId: '123' };
  const mocks = { 'server-only': {}, '@/lib/managed-signing-origin': { signingOrigin: () => 'https://logistics.example.com' }, '@/lib/prisma': { prisma: {
    user: { findUnique: async () => ({ email, customerId: 'c1', isActive: true }) },
    managedAgreement: { findFirst: async q => q.where.customerId === 'c1' && q.where.id === 'a1' ? agreement : null },
  } }, '@/lib/customer-session': { requireCustomerSession: async () => ({ customerId: 'c1', session: { user: { id: 'u1' } } }) },
  '@/lib/agreements': { getZohoAccessToken: async () => 'token' } };
  const source = fs.readFileSync(path.join(__dirname, '../src/lib/managed-embedded-signing.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: n => mocks[n] ?? require(n), URL, URLSearchParams, AbortSignal,
    process: { env: { NEXT_PUBLIC_APP_URL: 'https://logistics.example.com', ZOHO_SIGN_API_DOMAIN: 'sign.zoho.in' } },
    fetch: async (url, options) => { calls.push({ url, options }); return { ok: true, json: async () => url.includes('/embedtoken')
      ? { status: 'success', sign_url: 'https://sign.zoho.in/sign/temporary' }
      : { requests: { request_name: remoteName, request_status: 'inprogress', actions: [{ action_id: '456', action_type: 'SIGN', recipient_email: 'client@example.com', is_embedded: true }] } } }; },
  });
  return { api: mod.exports, calls };
}
test('embedded signing only issues a short-lived link to the matching portal signatory', async () => {
  const valid = setup();
  assert.equal(await valid.api.getManagedSigningUrl('a1'), 'https://sign.zoho.in/sign/temporary');
  assert.equal(valid.calls[1].options.method, 'POST');
  assert.equal(new URL(valid.calls[1].url).searchParams.get('host'), 'https://logistics.example.com');
  const other = setup('other@example.com');
  await assert.rejects(other.api.getManagedSigningUrl('a1'));
  assert.equal(other.calls.length, 0);
  const wrongEnvelope = setup('client@example.com', 'Other');
  await assert.rejects(wrongEnvelope.api.getManagedSigningUrl('a1'));
  assert.equal(wrongEnvelope.calls.length, 1);
});
test('only the client is marked embedded; the countersigner retains email signing', () => {
  const { zohoSigners } = loadLibrary('zoho-sign-actions');
  const signers = zohoSigners({ name: 'Client', email: 'client@example.com' }, { name: 'AN', email: 'an@example.com' }, true);
  assert.equal(signers[0].is_embedded, true);
  assert.equal(signers[1].is_embedded, undefined);
});
