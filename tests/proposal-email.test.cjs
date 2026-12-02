const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(mocks) {
  const moduleRef = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, '..', 'src/lib/actions/proposal-emails.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { module: moduleRef, exports: moduleRef.exports, require: name => mocks[name], Date, console });
  return moduleRef.exports;
}

test('admin proposal email records recipient, type, source and sent time only after delivery', async () => {
  const events = [];
  const updates = [];
  const applicationUpdates = [];
  const quote = { id: 'q1', applicationId: 'app1', status: 'DRAFT', quoteNumber: 'ANP-1', title: 'Indicative proposal', termsSnapshot: 'Discussion only', rateSnapshot: [], tatSnapshot: null, courierPartner: null, documentTemplate: null, validUntil: null, application: { email: 'client@example.com', name: 'Client' }, emailEvents: [] };
  const prisma = {
    quotation: { findUnique: async () => quote, update: async args => updates.push(args) },
    quotationEmailEvent: { create: async args => events.push(args.data) },
    partnerApplication: { updateMany: async args => applicationUpdates.push(args) },
    $transaction: async operations => Promise.all(operations),
  };
  const actions = load({
    '@/lib/prisma': { prisma }, '@/lib/onboarding': { requireOnboardingAdmin: async () => {} },
    '@/lib/email': { sendEmail: async ({ to, html }) => { assert.equal(to, 'client@example.com'); assert.match(html, /discussion/i); return true; } },
    '@/lib/quotation-html': { renderQuotationHtml: () => '<html><body>Indicative rates</body></html>' },
    'next/cache': { revalidatePath() {} },
  });
  await actions.sendProposalEmailAction('q1', 'PROPOSAL');
  assert.equal(events.length, 1);
  assert.equal(events[0].source, 'ADMIN');
  assert.equal(events[0].triggerType, 'PROPOSAL');
  assert.ok(events[0].sentAt instanceof Date);
  assert.equal(updates[0].data.status, 'SENT');
  assert.equal(applicationUpdates.length, 1);
});

test('failed delivery leaves the proposal unsent and writes no email event', async () => {
  let writes = 0;
  const actions = load({
    '@/lib/prisma': { prisma: { quotation: { findUnique: async () => ({ id: 'q2', status: 'DRAFT', quoteNumber: 'ANP-2', title: 'Proposal', termsSnapshot: '', rateSnapshot: [], tatSnapshot: null, application: { email: 'client@example.com', name: 'Client' }, emailEvents: [] }) }, quotationEmailEvent: { create: () => writes++ } } },
    '@/lib/onboarding': { requireOnboardingAdmin: async () => {} }, '@/lib/email': { sendEmail: async () => false },
    '@/lib/quotation-html': { renderQuotationHtml: () => '<body>Draft</body>' }, 'next/cache': { revalidatePath() {} },
  });
  await assert.rejects(actions.sendProposalEmailAction('q2', 'PROPOSAL'), /could not be sent/i);
  assert.equal(writes, 0);
});
