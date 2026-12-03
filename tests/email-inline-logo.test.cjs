const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

test('branded mail sends its logo inline while preserving an agreement PDF', async () => {
  const mod = { exports: {} };
  const content = fs.readFileSync(path.join(__dirname, '../src/lib/email.ts'), 'utf8');
  const code = ts.transpileModule(content, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  let sent;
  vm.runInNewContext(code, {
    module: mod, exports: mod.exports, Buffer,
    require: name => name === '@/lib/email-logo' ? { AN_LOGISTICS_EMAIL_LOGO: Buffer.from('png').toString('base64') } : require(name),
    process: { env: { RESEND_API_KEY: 'test', EMAIL_FROM: 'sender@example.com' } }, console,
    fetch: async (_url, options) => { sent = JSON.parse(options.body); return { ok: true }; },
  });
  const ok = await mod.exports.sendEmail({ to: 'client@example.com', subject: 'Agreement', html: '<img src="cid:an-logistics-logo">', attachments: [{ filename: 'signed.pdf', content: Buffer.from('pdf') }] });
  assert.equal(ok, true);
  assert.equal(sent.attachments.length, 2);
  assert.equal(sent.attachments[0].filename, 'signed.pdf');
  assert.equal(sent.attachments[1].content_id, 'an-logistics-logo');
  assert.equal(sent.attachments[1].content_type, 'image/png');
});
