const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { loadLibrary } = require('./helpers/load-library.cjs');
function signing(remote) {
  let archived = 0, updated = 0;
  const prisma = { managedAgreement: {
    findUnique: async () => ({ id: 'a1', status: 'SENT', externalEnvelopeId: '123' }),
    updateMany: async q => { updated++; assert.equal(q.data.signedDriveId, 'drive1'); return { count: 1 }; },
  } };
  const mocks = { 'server-only': {}, '@/lib/prisma': { prisma }, '@/lib/zoho-sign-actions': loadLibrary('zoho-sign-actions'),
    '@/lib/email': {}, '@/lib/managed-signing-origin': loadLibrary('managed-signing-origin'),
    '@/lib/agreements': { getZohoAccessToken: async () => 'token', fetchAgreementPdf: async () => Buffer.from('%PDF-signed') },
    '@/lib/google-drive': {}, '@/lib/managed-document-storage': { storeShipmentDocument: async () => { archived++; return 'drive1'; } } };
  const src = fs.readFileSync(path.join(__dirname, '../src/lib/managed-agreements.ts'), 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, { module: mod, exports: mod.exports, require: n => mocks[n] ?? require(n), Buffer, Blob, FormData, AbortSignal,
    process, fetch: async () => ({ ok: true, json: async () => ({ requests: remote }) }) });
  return { api: mod.exports, counts: () => ({ archived, updated }) };
}
test('signing archives only a verified completed matching envelope', async () => {
  const wrong = signing({ request_name: 'Other', request_status: 'completed' });
  await assert.rejects(wrong.api.completeManagedAgreement('a1'));
  assert.equal(wrong.counts().archived, 0);
  const pending = signing({ request_name: 'AN Logistics managed agreement a1', request_status: 'inprogress' });
  await assert.rejects(pending.api.completeManagedAgreement('a1'));
  const done = signing({ request_name: 'AN Logistics managed agreement a1', request_status: 'completed' });
  await done.api.completeManagedAgreement('a1');
  assert.equal(done.counts().archived, 1); assert.equal(done.counts().updated, 1);
});

test('managed send creates recipients before submitting the verified draft', async () => {
  const calls = [];
  const agreement = { id: 'a1', status: 'DRAFT', signerName: 'Client', signerEmail: 'client@example.com', sourceDriveId: 'source' };
  const prisma = { managedAgreement: {
    findUnique: async () => agreement,
    updateMany: async () => ({ count: 1 }),
    update: async () => ({}),
  } };
  const mocks = { 'server-only': {}, '@/lib/prisma': { prisma }, '@/lib/zoho-sign-actions': loadLibrary('zoho-sign-actions'),
    '@/lib/email': {}, '@/lib/managed-signing-origin': loadLibrary('managed-signing-origin'),
    '@/lib/agreements': { getZohoAccessToken: async () => 'token' },
    '@/lib/google-drive': { downloadFileFromGoogleDrive: async () => ({ bytes: Buffer.from('%PDF-test') }) },
    '@/lib/managed-document-storage': {} };
  const src = fs.readFileSync(path.join(__dirname, '../src/lib/managed-agreements.ts'), 'utf8');
  const code = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: n => mocks[n] ?? require(n), Buffer, Blob, FormData, AbortSignal, process,
    fetch: async (url, options = {}) => {
      calls.push({ url, options });
      const body = options.method === 'POST' && url.endsWith('/requests') ? { status: 'success', requests: { request_id: '123' } }
        : url.endsWith('/submit') ? { status: 'success' }
        : { requests: { request_name: 'AN Logistics managed agreement a1', request_status: 'draft', actions: [
          { action_id: '456', action_type: 'SIGN', recipient_email: 'client@example.com', fields: [{ field_type_name: 'Signature' }] },
        ] } };
      return { ok: true, json: async () => body };
    } });
  await mod.exports.sendManagedAgreement('a1');
  assert.equal(JSON.parse(calls[0].options.body.get('data')).requests.actions[0].recipient_email, 'client@example.com');
  assert.equal(JSON.parse(calls[2].options.body.get('data')).requests.actions[0].action_id, '456');
});
test('cutover preserves old requests and requires prepayment for new ones', () => {
  const { isInstantRequest } = loadLibrary('managed-billing-mode');
  const cutover = new Date('2027-01-01T00:00:00Z');
  const c = { managedBillingCycle: 'PER_SHIPMENT', managedBillingCutoverAt: cutover };
  assert.equal(isInstantRequest(c, new Date('2026-12-31T23:59:59Z')), false);
  assert.equal(isInstantRequest(c, cutover), true);
  assert.equal(isInstantRequest({ ...c, managedBillingCycle: 'MONTHLY' }, cutover), false);
});
