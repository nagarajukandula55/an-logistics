const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(prisma) {
  const ref = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/lib/actions/proposal-workflow.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const dependencies = {
    '@/lib/portal-invites': { preparePortalInvite: async () => null, deliverPortalInvite: async () => 'EXISTING' },
    '@/lib/prisma': { prisma }, '@/lib/onboarding': { requireOnboardingAdmin: async () => ({ session: { user: { email: 'admin@example.com' } } }) },
    '@/lib/marketplace-tenant': { getMarketplaceTenantId: async () => 'marketplace' }, 'next/cache': { revalidatePath() {} },
    bcryptjs: { default: { hash: async () => 'hashed' } }, '@prisma/client': { Prisma: { TransactionIsolationLevel: { Serializable: 'Serializable' } } }, zod: require('zod'),
  };
  vm.runInNewContext(code, { module: ref, exports: ref.exports, require: name => dependencies[name] ?? require(name), Date, Buffer, console });
  return ref.exports;
}

test('direct proposal creates an inactive fortnightly customer and links it exactly once', async () => {
  let saved;
  let linked = 0;
  const tx = {
    customer: { findFirst: async () => null, create: async ({ data }) => { saved = data; return { id: 'new-customer' }; } },
    quotation: { updateMany: async ({ data }) => { linked++; assert.equal(data.customerId, 'new-customer'); return { count: 1 }; } },
  };
  const actions = load({ quotation: { findUnique: async () => ({ id: 'q1', status: 'SENT', recipientEmail: 'raju@example.com', applicationId: null, customerId: null }) }, $transaction: async callback => callback(tx) });
  const fd = new FormData();
  for (const [key, value] of Object.entries({ quotationId: 'q1', name: 'OPO', kind: 'BUSINESS', phone: '9876543210', address: 'A complete billing address', billingState: 'Telangana', billingEmail: 'raju@example.com' })) fd.set(key, value);
  const result = await actions.linkDirectProposalCustomerAction(fd);
  assert.equal(result.customerId, 'new-customer');
  assert.equal(saved.billingCycle, 'FORTNIGHTLY');
  assert.equal(saved.isActive, false);
  assert.equal(linked, 1);
});

test('final rates require a linked customer, explicit confirmation and exact contiguous bands', async () => {
  const actions = load({ quotation: { findUnique: async () => ({ id: 'q1', status: 'SENT', customer: null }) }, $transaction: async callback => callback({ quotation: { findUnique: async () => ({ id: 'q1', status: 'SENT', customer: null }) } }) });
  const fd = new FormData();
  fd.set('quotationId', 'q1'); fd.set('cardName', 'Agreed rates'); fd.set('effectiveFrom', '2026-12-04');
  fd.set('slabsJson', JSON.stringify([{ zone: 'LOCAL', minWeightKg: 0, maxWeightKg: 5, price: 100 }]));
  assert.match((await actions.confirmDirectProposalRatesAction(fd)).error, /confirm.*discussed/i);
  fd.set('confirmed', 'on');
  fd.set('slabsJson', JSON.stringify([{ zone: 'LOCAL', minWeightKg: 1, maxWeightKg: 5, price: 100 }]));
  assert.match((await actions.confirmDirectProposalRatesAction(fd)).error, /start at 0/i);
  fd.set('slabsJson', JSON.stringify([{ zone: 'LOCAL', minWeightKg: 0, maxWeightKg: 5, price: 100 }]));
  assert.match((await actions.confirmDirectProposalRatesAction(fd)).error, /link a customer/i);
});

test('a signed agreement for another proposal cannot activate this customer', async () => {
  let writes = 0;
  const quote = { id: 'q1', applicationId: null, status: 'ACCEPTED', recipientEmail: 'raju@example.com', customer: { id: 'customer', isActive: false, agreements: [{ sourceQuotationId: 'q2', status: 'SIGNED', sellRateCardId: 'card', renewalDate: null }] } };
  const actions = load({ $transaction: async callback => callback({ quotation: { findUnique: async () => quote }, customerCourier: { createMany: async () => writes++ }, user: { create: async () => writes++ }, customer: { update: async () => writes++ } }) });
  const result = await actions.activateDirectProposalCustomerAction('q1', ['courier']);
  assert.equal(result.ok, false);
  assert.match(result.error, /this proposal/i);
  assert.equal(writes, 0);
});
