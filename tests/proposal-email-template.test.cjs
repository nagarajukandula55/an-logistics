const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const matrixMod = { exports: {} };
const matrixSource = fs.readFileSync(path.join(__dirname, '..', 'src/lib/rate-matrix-html.ts'), 'utf8');
vm.runInNewContext(ts.transpileModule(matrixSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module: matrixMod, exports: matrixMod.exports });

const mod = { exports: {} };
const source = fs.readFileSync(path.join(__dirname, '..', 'src/lib/proposal-email-template.ts'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
vm.runInNewContext(code, { module: mod, exports: mod.exports, require: name => name === '@/lib/dtdc-reference' ? { AN_LOGISTICS_DETAILS: { brand: 'AN Logistics', email: 'hello@example.com', address: 'Example address' } } : name === '@/lib/rate-matrix-html' ? matrixMod.exports : name === '@/lib/email-logo' ? { AN_LOGISTICS_EMAIL_LOGO: 'TESTBASE64' } : name === '@/lib/proposal-email-copy' ? { PROPOSAL_EMAIL_COPY: { PROPOSAL: { label: 'Indicative proposal', heading: 'Shipping proposal', subject: 'Indicative proposal', body: 'Please find our indicative rates.\nPlease suggest a time for a call.' }, FOLLOW_UP: { label: 'Follow-up', heading: 'Following up', subject: 'Follow-up', body: 'Following up.' }, TAT_UPDATE: { label: 'TAT update', heading: 'TAT update', subject: 'TAT update', body: 'TAT details.' }, DISCUSSION_REMINDER: { label: 'Reminder', heading: 'Reminder', subject: 'Reminder', body: 'Please reply.' } } } : require(name), Date });

test('all four email templates use branded subjects and a non-final rate notice', () => {
  for (const type of ['PROPOSAL', 'FOLLOW_UP', 'TAT_UPDATE', 'DISCUSSION_REMINDER']) {
    const subject = mod.exports.proposalEmailSubject(type, 'ANP-123');
    const html = mod.exports.renderProposalEmailHtml({ type, quoteNumber: 'ANP-123', customerName: 'Client & Co', title: 'Shipping plan', terms: 'Discuss before agreement', rates: [{ zone: 'REGION', minWeightKg: 3, maxWeightKg: 25, price: 100, weightBasis: 'BAND' }], tat: { coverageScope: 'WITHIN_STATE', destinationState: 'Telangana', requestedPincodes: ['530001'], rows: [] } });
    assert.match(subject, /ANP-123.*AN Logistics/);
    assert.match(html, /Dear Client &amp; Co/);
    assert.match(html, /&#8377;100\.00/);
    assert.match(html, /Lane/);
    assert.match(html, /REGION/);
    assert.match(html, /3-25 kg/);
    assert.match(html, /within Telangana/);
    assert.match(html, /Confirmation pending/);
    assert.match(html, /Final rates will be confirmed/i);
  }
});

test('customer-provided text is escaped in the email', () => {
  const html = mod.exports.renderProposalEmailHtml({ type: 'PROPOSAL', quoteNumber: 'ANP-1', customerName: '<script>alert(1)</script>', title: '<img src=x>', terms: '<b>unsafe</b>', personalMessage: 'Hello <script>please reply</script>', rates: [{ zone: '<lane>', minWeightKg: 0, maxWeightKg: 1, price: 20 }] });
  assert.doesNotMatch(html, /<script>|<img src=x>|<b>unsafe<\/b>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /Hello &lt;script&gt;please reply&lt;\/script&gt;/);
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

test('client email omits internal costs and shows cargo minimums', () => {
  const html = mod.exports.renderProposalEmailHtml({ type: 'PROPOSAL', quoteNumber: 'ANP-4', customerName: 'Raju, OPO', title: 'Cargo proposal', terms: 'Source workbook zone: South Zone. MLB rates include 55% cost uplift and pickup allowance.\nFortnightly billing.', rates: [
    { category: 'MLB', schedule: 'MLB DTDC South Zone Air Cargo', courierName: 'DTDC', serviceCode: 'AIR_CARGO', zone: 'METRO', minWeightKg: 0, maxWeightKg: 5, weightBasis: 'UP_TO_BAND', price: 366.88 },
    { category: 'MLB', schedule: 'MLB India Post South Zone Surface Cargo', courierName: 'India Post', serviceCode: 'SURFACE_CARGO', zone: 'ZONE', minWeightKg: 0, maxWeightKg: 3, weightBasis: 'UP_TO_BAND', price: 346.64 },
  ] });
  assert.match(html, /Minimum chargeable weight: 5 kg/);
  assert.match(html, /Minimum chargeable weight: 3 kg/);
  assert.match(html, /DTDC · Air/);
  assert.match(html, /India Post · Surface/);
  assert.doesNotMatch(html, /55%|cost uplift|pickup allowance|Source workbook|MLB DTDC South Zone/);
});

test('the proposal has a single meeting request and a right-aligned brand logo', () => {
  const html = mod.exports.renderProposalEmailHtml({ type: 'PROPOSAL', quoteNumber: 'ANP-5', customerName: 'Raju', title: 'OPO rates', rates: [], terms: 'Pickup is included in the quoted rates.\nGST is extra.', personalMessage: 'Please suggest a time for a call to finalise the rates.' });
  assert.equal((html.match(/Please suggest a time for a call/g) || []).length, 1);
  assert.match(html, /<td align="right"[^>]*><img src="data:image\/png;base64,TESTBASE64"/);
  assert.doesNotMatch(html, /Pickup is included|cargo rates/i);
});

test('each email type has editable body copy without removing the rate table or GST note', () => {
  for (const type of ['PROPOSAL', 'FOLLOW_UP', 'TAT_UPDATE', 'DISCUSSION_REMINDER']) {
    const html = mod.exports.renderProposalEmailHtml({ type, quoteNumber: 'ANP-6', customerName: 'OPO', title: 'Rates', rates: [{ zone: 'METRO', minWeightKg: 0, maxWeightKg: 5, price: 100 }], terms: 'Fortnightly billing.', bodyText: 'Hello OPO.\nPlease review the selected routes.' });
    assert.match(html, /Hello OPO/);
    assert.match(html, /Please review the selected routes/);
    assert.match(html, /100\.00/);
    assert.match(html, /GST is extra/);
    assert.doesNotMatch(html, /undefined|source.cost/i);
  }
});
