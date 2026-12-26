const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load({ send, history }) {
  const ref = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/lib/actions/admin-emails.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const dependencies = {
    '@/lib/prisma': { prisma: { adminEmailMessage: {
      findFirst: async () => null,
      create: async ({ data }) => { history.push({ ...data, id: 'mail1' }); return { ...data, id: 'mail1' }; },
      update: async ({ data }) => { history.push(data); },
    } } },
    '@/lib/onboarding': { requireOnboardingAdmin: async () => {} },
    '@/lib/email': { sendEmailWithResult: send },
    '@/lib/branded-email': { renderBrandedEmail: ({ paragraphs }) => `<img src="cid:an-logistics-logo">${paragraphs.join('|')}` },
    '@/lib/email-logo': { AN_LOGISTICS_EMAIL_LOGO: 'logo' },
    '@/lib/integration-settings': { getEmailConfig: async () => ({ emailFrom: 'noreply@angroup.in', resendApiKey: 'fake' }) },
    'next/cache': { revalidatePath() {} },
    zod: require('zod'),
  };
  vm.runInNewContext(code, { module: ref, exports: ref.exports, require: name => dependencies[name] ?? require(name), process: { env: { EMAIL_FROM: 'noreply@angroup.in', RESEND_API_KEY: 'fake' } }, Date, console, Buffer });
  return ref.exports;
}

const draft = { recipient: 'client@example.com', recipientName: 'Raju', subject: 'Update from AN Logistics', body: 'Please review the message we discussed.', template: 'CUSTOM' };

test('admin email requires an unchanged preview and explicit approval', async () => {
  const history = [];
  let sends = 0;
  const actions = load({ history, send: async () => { sends++; return { ok: true }; } });
  const preview = await actions.previewAdminEmailAction(draft);
  assert.match(preview.html, /data:image\/png;base64,logo/);
  assert.equal((await actions.sendAdminEmailAction(draft, preview.digest, false)).ok, false);
  assert.equal((await actions.sendAdminEmailAction({ ...draft, recipient: 'other@example.com' }, preview.digest, true)).ok, false);
  assert.equal(sends, 0);
  assert.equal(history.length, 0);
});

test('Resend rejection records FAILED; accepted email records SENT', async () => {
  const history = [];
  const actions = load({ history, send: async () => ({ ok: false, error: 'Sender is not verified. No email was sent.' }) });
  const preview = await actions.previewAdminEmailAction(draft);
  const result = await actions.sendAdminEmailAction(draft, preview.digest, true);
  assert.equal(result.ok, false);
  assert.equal(history[0].status, 'PENDING');
  assert.equal(history[1].status, 'FAILED');

  const accepted = [];
  const happy = load({ history: accepted, send: async ({ idempotencyKey, to }) => { assert.match(idempotencyKey, /^admin-email-[0-9a-f]{32}-\d{4}-\d\d-\d\d$/); assert.equal(to, draft.recipient); return { ok: true }; } });
  const good = await happy.previewAdminEmailAction(draft);
  assert.equal((await happy.sendAdminEmailAction(draft, good.digest, true)).ok, true);
  assert.equal(accepted[1].status, 'SENT');
});
