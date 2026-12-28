const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
function load(name) {
  const mod = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, '../src/lib/' + name + '.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: n => n.startsWith('@/lib/') ? require('./helpers/load-library.cjs').loadLibrary(n.slice(6)) : require(n), Date, URL, process, Buffer });
  return mod.exports;
}
const { priceManagedShipment, billingPeriod } = load('managed-pricing');
const { managedToken, hashManagedToken, managedPublicUrl } = load('managed-notification-utils');
test('billing uses volumetric or actual weight, rounds up to steps and tax to paise', () => {
  const rate = { stepKg: 0.5, divisor: 5000, pricePerStepPaisa: 999, taxBasisPoints: 1800 };
  const p = priceManagedShipment({ weightKg: 1, lengthCm: 30, breadthCm: 20, heightCm: 15 }, rate);
  assert.equal(p.chargeableKg, 2); assert.equal(p.steps, 4); assert.equal(p.amountPaisa, 3996); assert.equal(p.taxPaisa, 719);
  const exact = priceManagedShipment({ weightKg: 2, lengthCm: 10, breadthCm: 10, heightCm: 10 }, rate);
  assert.equal(exact.steps, 4);
  assert.throws(() => priceManagedShipment({ weightKg: null, lengthCm: 10, breadthCm: 10, heightCm: 10 }, rate));
  assert.throws(() => priceManagedShipment({ weightKg: 2, lengthCm: 10, breadthCm: 10, heightCm: 10 }, { ...rate, divisor: 0 }));
});
test('billing dates are inclusive India dates and invalid dates are rejected', () => {
  const p = billingPeriod('2026-12-01', '2026-12-31');
  assert.equal(p.start.toISOString(), '2026-11-30T18:30:00.000Z');
  assert.equal(p.end.toISOString(), '2026-12-31T18:30:00.000Z');
  assert.throws(() => billingPeriod('2026-02-30', '2026-03-01'));
  assert.throws(() => billingPeriod('2026-03-02', '2026-03-01'));
});
test('Telegram link tokens are random and hashed, and portal origin requires HTTPS', () => {
  const a = managedToken(), b = managedToken();
  assert.match(a.token, /^[A-Za-z0-9_-]{32}$/); assert.notEqual(a.token, b.token);
  assert.equal(a.hash, hashManagedToken(a.token)); assert.notEqual(a.hash, a.token);
  const original = process.env.MANAGED_PUBLIC_URL;
  try {
    process.env.MANAGED_PUBLIC_URL = 'http://example.com'; assert.equal(managedPublicUrl(), null);
    process.env.MANAGED_PUBLIC_URL = 'https://example.com/path'; assert.equal(managedPublicUrl(), null);
    process.env.MANAGED_PUBLIC_URL = 'https://example.com'; assert.equal(managedPublicUrl(), 'https://example.com');
  } finally { if (original === undefined) delete process.env.MANAGED_PUBLIC_URL; else process.env.MANAGED_PUBLIC_URL = original; }
});
