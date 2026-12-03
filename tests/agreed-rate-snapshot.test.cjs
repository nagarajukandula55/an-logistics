const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const mod = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', 'src/lib/agreed-rate-snapshot.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module: mod, exports: mod.exports });

test('signed rate snapshot accepts identical reordered slabs and rejects missing or changed prices', () => {
  const first = { zone: 'LOCAL', minWeightKg: 0, maxWeightKg: 1, price: 125 };
  const second = { zone: 'METRO', minWeightKg: 1, maxWeightKg: 5, price: 420 };
  assert.equal(mod.exports.matchesSignedRateSnapshot([second, first], [first, second]), true);
  assert.equal(mod.exports.matchesSignedRateSnapshot([first], [first, second]), false);
  assert.equal(mod.exports.matchesSignedRateSnapshot([first, { ...second, price: 425 }], [first, second]), false);
});
