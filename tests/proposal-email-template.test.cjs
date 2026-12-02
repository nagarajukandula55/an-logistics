const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const mod = { exports: {} };
const source = fs.readFileSync(path.join(__dirname, '..', 'src/lib/proposal-email-template.ts'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
vm.runInNewContext(code, { module: mod, exports: mod.exports, require: name => name === '@/lib/dtdc-reference' ? { AN_LOGISTICS_DETAILS: { brand: 'AN Logistics', email: 'hello@example.com', address: 'Example address' } } : require(name), Date });

test('all four email templates use branded subjects and a non-final rate notice', () => {
  for (const type of ['PROPOSAL', 'FOLLOW_UP', 'TAT_UPDATE', 'DISCUSSION_REMINDER']) {
    const subject = mod.exports.proposalEmailSubject(type, 'ANP-123');
    const html = mod.exports.renderProposalEmailHtml({ type, quoteNumber: 'ANP-123', customerName: 'Client & Co', title: 'Shipping plan', terms: 'Discuss before agreement', rates: [{ zone: 'LOCAL', minWeightKg: 0, maxWeightKg: 1, price: 100 }], tat: { requestedPincodes: ['530001'], rows: [] } });
    assert.match(subject, /ANP-123.*AN Logistics/);
    assert.match(html, /Dear Client &amp; Co/);
    assert.match(html, /&#8377;100\.00/);
    assert.match(html, /Confirmation pending/);
    assert.match(html, /not final or binding rates/i);
  }
});

test('customer-provided text is escaped in the email', () => {
  const html = mod.exports.renderProposalEmailHtml({ type: 'PROPOSAL', quoteNumber: 'ANP-1', customerName: '<script>alert(1)</script>', title: '<img src=x>', terms: '<b>unsafe</b>', rates: [{ zone: '<lane>', minWeightKg: 0, maxWeightKg: 1, price: 20 }] });
  assert.doesNotMatch(html, /<script>|<img src=x>|<b>unsafe<\/b>/);
  assert.match(html, /&lt;script&gt;/);
});

test('signup, agreement and renewal notices share a branded and escaped format', () => {
  const notice = { exports: {} };
  const content = fs.readFileSync(path.join(__dirname, '..', 'src/lib/branded-email.ts'), 'utf8');
  vm.runInNewContext(ts.transpileModule(content, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module: notice, exports: notice.exports, require: name => name === '@/lib/dtdc-reference' ? { AN_LOGISTICS_DETAILS: { brand: 'AN Logistics', email: 'hello@example.com', address: 'Example address' } } : require(name) });
  const html = notice.exports.renderBrandedEmail({ label: 'Renewal', recipientName: 'A & B', heading: 'Agreement reminder', paragraphs: ['Contact <customer>'] });
  assert.match(html, /AN Logistics/);
  assert.match(html, /Dear A &amp; B/);
  assert.match(html, /Contact &lt;customer&gt;/);
});
