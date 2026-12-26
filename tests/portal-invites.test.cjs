const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(prisma, send) {
  const mod = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, '../src/lib/portal-invites.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const mocks = { '@/lib/prisma': { prisma }, '@/lib/email': { sendEmailWithResult: send },
    '@/lib/managed-notification-utils': { managedPublicUrl: () => 'https://example.com' }, bcryptjs: { hash: async p => 'hash:' + p } };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: n => mocks[n] ?? require(n), Buffer, Date });
  return mod.exports;
}
test('new login requires a password change and only the hash is persisted', async () => {
  let created;
  const tx = { customer: { findUniqueOrThrow: async () => ({ id: 'c', name: 'Client', logisticsId: 'ANL0001', tenantId: 't', isActive: true }) },
    user: { findUnique: async () => null, create: async ({ data }) => { created = data; return { id: 'u' }; } } };
  const invite = await load({}, async () => ({ ok: true })).preparePortalInvite(tx, 'c', 'CLIENT@example.com');
  assert.equal(created.portalLoginId, 'ANL0001'); assert.equal(created.mustChangePassword, true);
  assert.equal(created.portalInviteStatus, 'PENDING'); assert.equal(created.passwordHash, 'hash:' + invite.password);
  assert.equal(invite.email, 'client@example.com');
});
test('unconfirmed delivery is recorded for review', async () => {
  let update, mail;
  const api = load({ user: { updateMany: async q => { update = q; } } }, async m => { mail = m; return { ok: false, error: 'Delivery unconfirmed' }; });
  const status = await api.deliverPortalInvite({ userId: 'u', email: 'client@example.com', login: 'ANL0001', password: 'temporary' });
  assert.equal(status, 'UNCERTAIN'); assert.equal(update.data.portalInviteStatus, 'UNCERTAIN');
  assert.match(mail.html, /ANL0001/); assert.match(mail.html, /temporary/);
});
