const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src/lib/billing-period.ts'), 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const transpiledModule = { exports: {} };
vm.runInNewContext(code, { module: transpiledModule, exports: transpiledModule.exports });
const { parseBillingPeriod, isCompleteFortnight } = transpiledModule.exports;

test('billing period includes both full Indian calendar days', () => {
  const period = parseBillingPeriod('2026-11-01', '2026-11-30');
  assert.equal(period.from.toISOString(), '2026-10-31T18:30:00.000Z');
  assert.equal(period.to.toISOString(), '2026-11-30T18:29:59.999Z');
});

test('billing period rejects malformed, impossible, and reversed dates', () => {
  assert.equal(parseBillingPeriod('2026-02-30', '2026-03-01'), null);
  assert.equal(parseBillingPeriod('2026-11-02', '2026-11-01'), null);
  assert.equal(parseBillingPeriod('', '2026-11-01'), null);
});

test('billing period accepts leap day', () => {
  assert.equal(parseBillingPeriod('2028-02-29', '2028-02-29').from.toISOString(), '2028-02-28T18:30:00.000Z');
});

test('signed commercial billing accepts only complete Indian fortnights', () => {
  assert.equal(isCompleteFortnight('2026-12-01', '2026-12-15'), true);
  assert.equal(isCompleteFortnight('2026-12-16', '2026-12-31'), true);
  assert.equal(isCompleteFortnight('2028-02-16', '2028-02-29'), true);
  assert.equal(isCompleteFortnight('2026-12-02', '2026-12-15'), false);
  assert.equal(isCompleteFortnight('2026-12-01', '2026-12-31'), false);
});
