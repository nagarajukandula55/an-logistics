const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function load(prisma) {
  const source = fs.readFileSync(path.join(__dirname, "../src/lib/actions/managed-billing.ts"), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mocks = {
    "@/lib/prisma": { prisma }, "@/lib/onboarding": { requireOnboardingAdmin: async () => {} },
    "@/lib/managed-pricing": { priceManagedShipment: () => ({ amountPaisa: 10000 }), billingPeriod: () => ({ start: new Date(0), end: new Date() }), validateManagedPeriod: () => {} },
    "next/cache": { revalidatePath() {} },
  };
  const mod = { exports: {} };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: n => mocks[n] ?? (n.startsWith("@/") ? {} : require(n)), Date, FormData, Buffer, File });
  return mod.exports;
}
function form(fields) { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; }
test("direct shipment review stores insurance and the agreed rate snapshot", async () => {
  let saved;
  const rate = { stepKg: 0.5, divisor: 5000, pricePerStepPaisa: 1200, taxBasisPoints: 1800 };
  const tx = { customer: { findFirst: async () => ({ managedRate: rate, bizFlowConnection: null }) },
    managedShipment: { findFirst: async q => { assert.equal(q.where.customerId, "c1"); return { id: "s1" }; },
      update: async q => { saved = q.data.billingReview; } } };
  const api = load({ $transaction: async fn => fn(tx) });
  const result = await api.reviewDirectShipmentBillingAction({}, form({ customerId: "c1", awb: "ABC123", declaredValue: "1000",
    extras: "20", reason: "Agreed handling", insuranceRequired: "yes", verified: "yes" }));
  assert.equal(result.ok, true);
  assert.equal(saved.insurancePaisa, 2500);
  assert.equal(saved.extrasPaisa, 2000);
  assert.equal(saved.rate.pricePerStepPaisa, 1200);
});
test("direct invoices cannot silently bill a shipment without a review", async () => {
  const tx = { customer: { findFirst: async () => ({ billingName: "Client", billingAddress: "Address", managedRate: {}, bizFlowConnection: null }) },
    managedShipment: { findMany: async () => [{ id: "s1", awb: "ABC123", billingReview: null }] } };
  const api = load({ $transaction: async fn => fn(tx) });
  const result = await api.draftManagedInvoiceAction({}, form({ customerId: "c1", from: "2026-12-01", to: "2026-12-31" }));
  assert.equal(result.ok, false);
  assert.match(result.error, /Review billing.*ABC123/);
});
