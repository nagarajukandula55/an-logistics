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
  vm.runInNewContext(code, { module: moduleRef, exports: moduleRef.exports, require: name => name in mocks ? mocks[name] : name === '@/lib/email-logo' ? { AN_LOGISTICS_EMAIL_LOGO: 'iVBORw0KGgo=' } : require(name), Date, console, process, Buffer });
  return moduleRef.exports;
}

test('admin proposal email records recipient, type, source and sent time only after delivery', async () => {
  const events = [];
  const updates = [];
  const applicationUpdates = [];
  const quote = { id: 'q1', applicationId: 'app1', status: 'DRAFT', quoteNumber: 'ANP-1', title: 'Indicative proposal', termsSnapshot: 'Discussion only', rateSnapshot: [{ zone: "METRO", minWeightKg: 0, maxWeightKg: 5, price: 100 }], tatSnapshot: null, courierPartner: null, documentTemplate: null, validUntil: null, application: { email: 'client@example.com', name: 'Client' }, emailEvents: [] };
  const prisma = {
    quotation: { findUnique: async () => quote, update: async args => updates.push(args) },
    quotationEmailEvent: { create: async args => events.push(args.data) },
    partnerApplication: { updateMany: async args => applicationUpdates.push(args) },
    $transaction: async operations => Promise.all(operations),
  };
  const actions = load({
    '@/lib/prisma': { prisma }, '@/lib/onboarding': { requireOnboardingAdmin: async () => {} },
    '@/lib/email': { sendEmailWithResult: async ({ to, html, attachments }) => { assert.equal(to, 'client@example.com'); assert.match(html, /discussion/i); assert.equal(attachments[0].contentId, 'an-logistics-logo'); return { ok: true }; } },
    '@/lib/proposal-email-template': { proposalEmailSubject: () => 'Indicative proposal ANP-1 | AN Logistics', renderProposalEmailHtml: () => '<html><body>Discussion rates</body></html>' },
    zod: require('zod'),
    'next/cache': { revalidatePath() {} },
  });
  const preview = await actions.previewProposalEmailAction('q1', 'PROPOSAL', 'client@example.com');
  const result = await actions.sendProposalEmailAction('q1', 'PROPOSAL', 'client@example.com', true, preview.previewDigest);
  assert.equal(result.ok, true);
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
    '@/lib/prisma': { prisma: { quotation: { findUnique: async () => ({ id: 'q2', status: 'DRAFT', quoteNumber: 'ANP-2', title: 'Proposal', termsSnapshot: '', rateSnapshot: [{ zone: "METRO", minWeightKg: 0, maxWeightKg: 5, price: 100 }], tatSnapshot: null, application: { email: 'client@example.com', name: 'Client' }, emailEvents: [] }) }, quotationEmailEvent: { create: () => writes++ } } },
    '@/lib/onboarding': { requireOnboardingAdmin: async () => {} }, '@/lib/email': { sendEmailWithResult: async () => ({ ok: false, error: 'The angroup.in sender domain is not verified in Resend. No email was sent.' }) },
    '@/lib/proposal-email-template': { proposalEmailSubject: () => 'Proposal', renderProposalEmailHtml: () => '<body>Draft</body>' }, zod: require('zod'), 'next/cache': { revalidatePath() {} },
  });
  const preview = await actions.previewProposalEmailAction('q2', 'PROPOSAL', 'client@example.com');
  const result = await actions.sendProposalEmailAction('q2', 'PROPOSAL', 'client@example.com', true, preview.previewDigest);
  assert.equal(result.ok, false);
  assert.match(result.error, /angroup.in.*not verified/i);
  assert.equal(writes, 0);
});

test('manual recipient must be valid and explicitly confirmed; preview never sends', async () => {
  let sends = 0;
  const quote = { id: 'q3', status: 'DRAFT', quoteNumber: 'ANP-3', title: 'Proposal', termsSnapshot: 'Discussion only', rateSnapshot: [{ zone: "METRO", minWeightKg: 0, maxWeightKg: 5, price: 100 }], tatSnapshot: null, application: { email: 'old@example.com', name: 'Client' }, emailEvents: [] };
  const actions = load({
    '@/lib/prisma': { prisma: { quotation: { findUnique: async () => quote } } },
    '@/lib/onboarding': { requireOnboardingAdmin: async () => {} },
    '@/lib/email': { sendEmailWithResult: async () => { sends++; return { ok: true }; } },
    '@/lib/proposal-email-template': { proposalEmailSubject: () => 'Proposal ANP-3', renderProposalEmailHtml: () => '<body>Discussion only</body>' },
    zod: require('zod'), 'next/cache': { revalidatePath() {} },
  });
  await assert.rejects(actions.previewProposalEmailAction('q3', 'PROPOSAL', 'invalid address'), /valid recipient/i);
  const preview = await actions.previewProposalEmailAction('q3', 'PROPOSAL', 'correct@example.com');
  assert.equal(preview.recipient, 'correct@example.com');
  assert.equal(sends, 0);
  await assert.rejects(actions.sendProposalEmailAction('q3', 'PROPOSAL', 'correct@example.com', false, preview.previewDigest), /confirm the recipient/i);
  await assert.rejects(actions.sendProposalEmailAction('q3', 'PROPOSAL', 'changed@example.com', true, preview.previewDigest), /changed since your preview/i);
  assert.equal(sends, 0);
});

test('direct prospect is used as the default recipient and editing the personal note invalidates preview', async () => {
  let sends = 0;
  const quote = { id: 'direct', status: 'DRAFT', quoteNumber: 'ANP-4', recipientName: 'Prospect', recipientEmail: 'prospect@example.com', title: 'Proposal', termsSnapshot: 'Discussion only', rateSnapshot: [{ zone: "METRO", minWeightKg: 0, maxWeightKg: 5, price: 100 }], tatSnapshot: null, application: null, customer: null, emailEvents: [] };
  const actions = load({
    '@/lib/prisma': { prisma: { quotation: { findUnique: async () => quote } } },
    '@/lib/onboarding': { requireOnboardingAdmin: async () => {} },
    '@/lib/email': { sendEmailWithResult: async () => { sends++; return { ok: true }; } },
    '@/lib/proposal-email-template': { proposalEmailSubject: () => 'Proposal ANP-4', renderProposalEmailHtml: input => `<body>${input.personalMessage}</body>` },
    zod: require('zod'), 'next/cache': { revalidatePath() {} },
  });
  const preview = await actions.previewProposalEmailAction('direct', 'PROPOSAL', undefined, 'Discuss local lane');
  assert.equal(preview.recipient, 'prospect@example.com');
  assert.match(preview.html, /Discuss local lane/);
  await assert.rejects(actions.sendProposalEmailAction('direct', 'PROPOSAL', preview.recipient, true, preview.previewDigest, 'Changed note'), /changed since your preview/i);
  assert.equal(sends, 0);
});

test('editing the subject or message requires a fresh preview before sending', async () => {
  const quote = { id: 'custom', status: 'DRAFT', quoteNumber: 'ANP-5', recipientName: 'Raju', recipientEmail: 'nraj.k55@gmail.com', title: 'OPO proposal', termsSnapshot: 'GST is extra', rateSnapshot: [{ zone: "METRO", minWeightKg: 0, maxWeightKg: 5, price: 100 }], tatSnapshot: null, application: null, customer: null, emailEvents: [] };
  const actions = load({
    '@/lib/prisma': { prisma: { quotation: { findUnique: async () => quote } } },
    '@/lib/onboarding': { requireOnboardingAdmin: async () => {} },
    '@/lib/email': { sendEmailWithResult: async () => { throw new Error('Must not send changed copy'); } },
    '@/lib/proposal-email-template': { proposalEmailSubject: () => 'Default subject', renderProposalEmailHtml: input => `<body>${input.bodyText}</body>` },
    zod: require('zod'), 'next/cache': { revalidatePath() {} },
  });
  const preview = await actions.previewProposalEmailAction('custom', 'PROPOSAL', undefined, '', 'OPO indicative rates', 'Please review these rates.');
  assert.equal(preview.subject, 'OPO indicative rates');
  assert.match(preview.html, /Please review these rates/);
  await assert.rejects(actions.sendProposalEmailAction('custom', 'PROPOSAL', preview.recipient, true, preview.previewDigest, '', 'Changed subject', 'Please review these rates.'), /changed since your preview/i);
  await assert.rejects(actions.sendProposalEmailAction('custom', 'PROPOSAL', preview.recipient, true, preview.previewDigest, '', 'OPO indicative rates', 'Changed message here.'), /changed since your preview/i);
});
