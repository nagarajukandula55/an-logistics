const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function loadPayment(config) {
  const source = fs.readFileSync(path.join(__dirname, "../src/lib/biz-flow-payment.ts"), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: name => name === "@/lib/integration-settings" ? { getPaymentInstructionsConfig: async () => config } : require(name) });
  return mod.exports;
}

test("payment claims use the configured bank and UPI details", async () => {
  const payment = loadPayment({ beneficiary: "AN Logistics", bankName: "Example Bank", accountNumber: "1234567890", ifsc: "ABCD0123456", upiId: "an@example" });
  assert.deepEqual({ ...await payment.partnerPaymentInstructions() }, { beneficiary: "AN Logistics", bankName: "Example Bank", accountNumber: "1234567890", ifsc: "ABCD0123456", upiId: "an@example" });
});

test("incomplete payment settings never produce instructions", async () => {
  const payment = loadPayment({ beneficiary: "AN Logistics", bankName: "Example Bank", accountNumber: "", ifsc: "ABCD0123456", upiId: "" });
  assert.equal(await payment.partnerPaymentInstructions(), null);
});
