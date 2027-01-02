const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function load(prisma, overrides = {}) {
  const source = fs.readFileSync(path.join(__dirname, "../src/lib/actions/managed-billing.ts"), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mocks = {
    "@/lib/prisma": { prisma }, "@/lib/onboarding": { requireOnboardingAdmin: async () => {} },
    "@/lib/managed-pricing": { priceManagedShipment: () => ({ amountPaisa: 10000 }), billingPeriod: () => ({ start: new Date(0), end: new Date() }), validateManagedPeriod: () => {} },
    "@/lib/managed-courier-bill": { getManagedCourierBill: review => review?.courierBill ?? null, approvedBillWeight: () => 1 },
    "@/lib/gst-state-codes": { invoiceLocalDate: () => "2026-12-01" },
    "next/cache": { revalidatePath() {} },
    ...overrides,
  };
  const mod = { exports: {} };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: n => mocks[n] ?? (n.startsWith("@/") ? {} : require(n)), Date, FormData, Buffer, File });
  return mod.exports;
}

test("failed Accounting publication leaves an invoice in review without notification", async () => {
  const now = new Date();
  const invoice = { id: "i1", customerId: "c1", status: "REVIEW", accountingSyncStarted: false, paymentDays: 7, seller: { gstin: "TEST" },
    taxDetails: { preparedAt: now.toISOString(), financialYear: "2627", eInvoice: "not-required" }, lines: [] };
  let notified = false;
  const tx = { managedInvoice: {
    findUnique: async () => invoice,
    updateMany: async ({ data }) => { Object.assign(invoice, data); return { count: 1 }; },
  } };
  const api = load({ $transaction: async fn => fn(tx) }, {
    "@/lib/gst-state-codes": { invoiceLocalDate: d => d.toISOString().slice(0, 10), invoiceFinancialYear: () => "2627" },
    "@/lib/any-pay-accounting": { getAccountingInvoiceBusiness: async () => ({ gstin: "TEST" }), publishAnyPay: async () => { throw new Error("timeout"); } },
    "@/lib/managed-notifications": { queueManagedEvent: async () => { notified = true; } },
  });
  const result = await api.changeManagedInvoiceAction({}, form({ invoiceId: "i1", operation: "ISSUE", verified: "yes" }));
  assert.equal(result.ok, false);
  assert.equal(invoice.status, "REVIEW");
  assert.equal(invoice.taxDetails.issuePending, true);
  assert.equal(notified, false);
});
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

test("approved courier surcharge is included once in the draft and tax", async () => {
  let saved;
  const rate = { stepKg: 1, divisor: 5000, pricePerStepPaisa: 10000, taxBasisPoints: 1800 };
  const tx = {
    customer: { findFirst: async () => ({ billingName: "Client", billingAddress: "Address", managedBillingCycle: "MONTHLY", managedRate: { paymentDays: 7 }, bizFlowConnection: null }) },
    managedShipment: { findMany: async () => [{ id: "s1", awb: "ABC123", bookedAt: new Date("2026-12-01"), destination: "Pune",
      billingReview: { rate, insurancePaisa: 2500, extrasPaisa: 1000, reason: "Handling", reviewedAt: "2026-12-01",
        declaredValuePaisa: 100000, insuranceRequired: true, courierBill: { status: "APPROVED", approvedSurchargePaisa: 500 } } }] },
    managedInvoice: { create: async q => { saved = q.data; } },
  };
  const result = await load({ $transaction: async fn => fn(tx) }).draftManagedInvoiceAction({}, form({ customerId: "c1", from: "2026-12-01", to: "2026-12-31" }));
  assert.equal(result.ok, true, result.error);
  assert.equal(saved.lines.create[0].amountPaisa, 14000);
  assert.equal(saved.lines.create[0].taxPaisa, 2520);
  assert.equal(saved.taxDetails.shipmentSnapshots[0].courierSurchargePaisa, 500);
});
test("monthly invoices cannot silently bill a shipment without a courier review", async () => {
  const tx = { customer: { findFirst: async () => ({ billingName: "Client", billingAddress: "Address", managedBillingCycle: "MONTHLY", managedRate: {}, bizFlowConnection: null }) },
    managedShipment: { findMany: async () => [{ id: "s1", awb: "ABC123", billingReview: null }] } };
  const api = load({ $transaction: async fn => fn(tx) });
  const result = await api.draftManagedInvoiceAction({}, form({ customerId: "c1", from: "2026-12-01", to: "2026-12-31" }));
  assert.equal(result.ok, false);
  assert.match(result.error, /Import and approve the courier bill.*ABC123/);
});
