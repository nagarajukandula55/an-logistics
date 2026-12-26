const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const source = fs.readFileSync(path.join(__dirname, "../src/lib/any-pay-validation.ts"), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const mod = { exports: {} };
vm.runInNewContext(code, { module: mod, exports: mod.exports, URL });
const { rupeesToPaise, validCheckoutUrl } = mod.exports;

test("amounts are converted to integer paise without rounding extra decimals", () => {
  assert.equal(rupeesToPaise("100.29"), 10029);
  assert.equal(rupeesToPaise("0.5"), 50);
  assert.ok(Number.isNaN(rupeesToPaise("1.001")));
  assert.ok(Number.isNaN(rupeesToPaise("-1")));
});
test("checkout links must belong to the configured origin and invoice", () => {
  const origin = "https://accounts.example.com", token = "a".repeat(43);
  const url = `${origin}/pay/inv_123/${token}`;
  assert.equal(validCheckoutUrl(url, origin, "inv_123"), true);
  assert.equal(validCheckoutUrl(url, origin, "other"), false);
  assert.equal(validCheckoutUrl(url.replace("accounts.example.com", "evil.example.com"), origin, "inv_123"), false);
  assert.equal(validCheckoutUrl(url + "?redirect=evil", origin, "inv_123"), false);
});
