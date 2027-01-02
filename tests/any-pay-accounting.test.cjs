const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
function load(name, dependencies = {}, globals = {}) {
  const src = fs.readFileSync(path.join(__dirname, `../src/lib/${name}.ts`), "utf8");
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, { module: mod, exports: mod.exports, require: n => dependencies[n] ?? require(n), URL, AbortSignal, ...globals });
  return mod.exports;
}
const states = load("gst-state-codes"), validation = load("any-pay-validation");
const invoice = { id: "local", number: "LG/26-27/000001", status: "ISSUED", paymentClaimRef: null,
  issuedAt: new Date("2026-12-26T10:00:00Z"), dueAt: new Date("2027-01-26T10:00:00Z"), totalPaisa: 11800,
  seller: { gstin: "37ABCDE1234F1Z5", stateCode: "37" }, billTo: { name: "Buyer", address: "Address", gstin: "29ABCDE1234F1Z5" },
  taxDetails: { billingStateCode: "29", placeOfSupplyCode: "29", sacCode: "9965" },
  lines: [{ awb: "123", amountPaisa: 10000, taxBasisPoints: 1800 }] };
function setup(overrides = {}) {
  const calls = [], updates = [];
  const prisma = { managedInvoice: { findUnique: async () => ({ ...invoice, accountingInvoiceId: "acc1" }),
    updateMany: async q => { updates.push(q); return { count: 1 }; } } };
  prisma.$transaction = async fn => fn(prisma);
  const fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    const path = new URL(url).pathname;
    const body = path.endsWith("/business") ? { id: "business", gstin: "37ABCDE1234F1Z5", state: "Andhra Pradesh", anyPayConfigured: true, ...overrides.business }
      : path.endsWith("/status") ? { invoiceId: "acc1", invoiceNumber: invoice.number, grandTotal: "118.00", status: "PAID",
        payments: [{ amount: "118.00", reference: "UTR123", method: "UPI" }], ...overrides.status }
      : { invoiceId: "acc1", invoiceNumber: invoice.number, grandTotal: "118.00", status: "SENT",
        checkoutUrl: `https://accounts.example.com/pay/acc1/${"a".repeat(43)}`, ...overrides.checkout };
    return { ok: true, json: async () => body };
  };
  const api = load("any-pay-accounting", { "server-only": {}, "@/lib/prisma": { prisma },
    "@/lib/managed-document-storage": { hydrateInvoiceDriveAssets: async details => details },
    "@/lib/gst-state-codes": states, "@/lib/any-pay-validation": validation, "@/lib/managed-notifications": { queueManagedEvent: async () => {} } },
    { fetch, process: { env: { AN_ACCOUNTING_URL: "https://accounts.example.com", AN_ACCOUNTING_API_KEY: "secret", AN_ACCOUNTING_BUSINESS_ID: "business" } } });
  return { api, calls, updates };
}
test("publishes a matching invoice with GST-exclusive lines and links only the approved host", async () => {
  const { api, calls, updates } = setup();
  await api.publishAnyPay(invoice);
  const body = JSON.parse(calls[1].options.body);
  assert.equal(body.expectedTotalPaisa, 11800);
  assert.equal(body.lines[0].rate, 100);
  assert.equal(body.lines[0].gstRatePercent, 18);
  assert.equal(body.logisticsDocument.sacCode, "9965");
  assert.equal(body.logisticsDocument.lines[0].awb, "123");
  assert.equal(updates[0].data.accountingInvoiceId, "acc1");
  await assert.rejects(setup({ checkout: { checkoutUrl: "https://evil.example/pay/acc1/" + "a".repeat(43) } }).api.publishAnyPay(invoice));
});
test("rejects a different seller and never marks a mismatched payment paid", async () => {
  const wrongSeller = setup({ business: { id: "other" } });
  await assert.rejects(wrongSeller.api.publishAnyPay(invoice));
  assert.equal(wrongSeller.calls.length, 1);
  const short = setup({ status: { payments: [{ amount: "117.99", reference: "UTR", method: "UPI" }] } });
  await assert.rejects(short.api.syncAnyPay("local"));
  assert.equal(short.updates.some(u => u.data.status === "PAID"), false);
  const paid = setup();
  await paid.api.syncAnyPay("local");
  assert.equal(paid.updates.at(-1).data.status, "PAID");
});
