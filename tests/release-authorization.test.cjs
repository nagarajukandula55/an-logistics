const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, mocks) {
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(code, { module, exports: module.exports, require: name => name in mocks ? mocks[name] : require(name) });
  return module.exports;
}

test('client session updates cannot clear the temporary password flag', () => {
  const { authConfig } = load('src/auth.config.ts', {});
  const token = authConfig.callbacks.jwt({ token: { mustChangePassword: true }, trigger: 'update', session: { user: { mustChangePassword: false } } });
  assert.equal(token.mustChangePassword, true);
});

function tenantGuard(user) {
  return load('src/lib/tenant.ts', {
    'next/navigation': { redirect: url => { throw new Error(`redirect:${url}`); } },
    '@/auth': { auth: async () => ({ user: { id: 'u', role: 'ADMIN', tenantId: 't', tenantType: 'INTERNAL' } }) },
    '@/lib/prisma': { prisma: { user: { findUnique: async () => user } } },
  }).requireTenantSession;
}

test('staff access checks current account state and password requirements', async () => {
  const active = { isActive: true, mustChangePassword: false, role: 'ADMIN', tenantId: 't', tenant: { type: 'INTERNAL' } };
  assert.equal((await tenantGuard(active)()).isStaff, true);
  await assert.rejects(tenantGuard({ ...active, isActive: false })(), /account has changed/);
  await assert.rejects(tenantGuard({ ...active, role: 'STAFF' })(), /account has changed/);
  await assert.rejects(tenantGuard({ ...active, tenant: { type: 'CLIENT' } })(), /account has changed/);
  await assert.rejects(tenantGuard({ ...active, mustChangePassword: true })(), /redirect:\/change-password/);
});
