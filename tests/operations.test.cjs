const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const path = require('node:path');

function loadRenewalRoute(prisma, overrides = {}) {
  const file = path.join(__dirname, '..', 'src/app/api/cron/agreement-renewals/route.ts');
  const source = fs.readFileSync(file, 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  const mocks = {
    'next/server': { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } },
    '@/lib/prisma': { prisma },
    '@/lib/email': { sendEmail: async () => true },
    '@/lib/branded-email': { renderBrandedEmail: () => '<html><body>Renewal notice</body></html>' },
    '@/lib/telegram': { escapeTelegramHtml: value => value.replace(/[&<>]/g, ''), notifyOpsTelegram: async () => {} },
    '@prisma/client': { AgreementStatus: { SIGNED: 'SIGNED' }, TelegramNotificationEvent: { AGREEMENT_RENEWAL_DUE: 'AGREEMENT_RENEWAL_DUE' } },
    ...overrides,
  };
  vm.runInNewContext(code, {
    module: mod, exports: mod.exports, process, Request,
    require: name => name in mocks ? mocks[name] : require(name),
    console,
  });
  return mod.exports;
}

function dueAgreement() {
  return { id: 'agreement-1', kind: 'B2B', renewalDate: new Date('2026-12-01T00:00:00Z'), customer: { name: 'Test Customer' } };
}

test('renewal reminder remains eligible when Telegram delivery fails', async () => {
  const oldSecret = process.env.CRON_SECRET;
  const oldEmail = process.env.AGREEMENTS_NOTIFY_EMAIL;
  process.env.CRON_SECRET = 'test-secret';
  delete process.env.AGREEMENTS_NOTIFY_EMAIL;
  let markedSent = false;
  try {
    const route = loadRenewalRoute({
      agreement: { findMany: async () => [dueAgreement()], update: async () => { markedSent = true; } },
    }, { '@/lib/telegram': { escapeTelegramHtml: value => value, notifyOpsTelegram: async () => { throw new Error('Telegram unavailable'); } } });
    const result = await route.GET(new Request('https://local.test', { headers: { authorization: 'Bearer test-secret' } }));
    assert.equal(result.body.failed.length, 1);
    assert.equal(result.body.failed[0], 'agreement-1');
    assert.equal(markedSent, false);
  } finally {
    if (oldSecret === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = oldSecret;
    if (oldEmail === undefined) delete process.env.AGREEMENTS_NOTIFY_EMAIL; else process.env.AGREEMENTS_NOTIFY_EMAIL = oldEmail;
  }
});

test('renewal reminder records completion after all configured channels succeed', async () => {
  const oldSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'test-secret';
  let markedSent = false;
  try {
    const route = loadRenewalRoute({
      agreement: { findMany: async () => [dueAgreement()], update: async () => { markedSent = true; } },
    });
    const result = await route.GET(new Request('https://local.test', { headers: { authorization: 'Bearer test-secret' } }));
    assert.equal(result.body.notified, 1);
    assert.equal(result.body.failed.length, 0);
    assert.equal(markedSent, true);
  } finally {
    if (oldSecret === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = oldSecret;
  }
});
