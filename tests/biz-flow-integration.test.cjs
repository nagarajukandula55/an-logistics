const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const mod = { exports: {} };
const source = fs.readFileSync(path.join(__dirname, "../src/lib/biz-flow-integration.ts"), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const states = { exports: {} };
const stateSource = fs.readFileSync(path.join(__dirname, "../src/lib/gst-state-codes.ts"), "utf8");
vm.runInNewContext(ts.transpileModule(stateSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
  { module: states, exports: states.exports, Date, Object });
vm.runInNewContext(code, { module: mod, exports: mod.exports, require: name => name === "./gst-state-codes" ? states.exports : name.startsWith("@/lib/") ? require("./helpers/load-library.cjs").loadLibrary(name.slice(6)) : require(name), Buffer, process });
const { activationSchema, bizBookingSchema, bizFlowAuthorized, insurancePremiumPaisa } = mod.exports;
test("Logistics IDs and location IDs have distinct formats", () => {
  assert.equal(mod.exports.logisticsIdSchema.safeParse("ANL0001").success, true);
  assert.equal(mod.exports.logisticsIdSchema.safeParse("ANL0001-001").success, false);
  assert.equal(mod.exports.isLocationId("ANL0001-001"), true);
  assert.equal(mod.exports.logisticsIdSchema.safeParse("ANL10000").success, true);
  assert.equal(mod.exports.isLocationId("ANL0001-1000"), true);
  assert.equal(mod.exports.bizLocationSchema.safeParse({ code: "ANL0001-001", name: "Office", address: "Road", city: "Delhi", pincode: "110001", pickupEnabled: true, deliveryEnabled: false }).success, false);
});
test("integration key is required and compared without accepting prefixes", () => {
  const previous = process.env.MY_BIZ_FLOW_INTEGRATION_KEY;
  try {
    delete process.env.MY_BIZ_FLOW_INTEGRATION_KEY;
    assert.equal(bizFlowAuthorized("anything"), false);
    process.env.MY_BIZ_FLOW_INTEGRATION_KEY = "a".repeat(32);
    assert.equal(bizFlowAuthorized("a".repeat(32)), true);
    assert.equal(bizFlowAuthorized("a".repeat(31)), false);
    assert.equal(bizFlowAuthorized("b".repeat(32)), false);
  } finally { if (previous === undefined) delete process.env.MY_BIZ_FLOW_INTEGRATION_KEY; else process.env.MY_BIZ_FLOW_INTEGRATION_KEY = previous; }
});
const pickup = { code: "P", name: "Warehouse", address: "Main road", city: "Delhi", pincode: "110001", pickupEnabled: true, deliveryEnabled: false };
const delivery = { ...pickup, code: "D", pickupEnabled: false, deliveryEnabled: true };
test("activation needs distinct locations and both roles", () => {
  const d = { partnerRef: "VND1234", businessName: "Example", contactEmail: "test@example.com", contactPhone: "1234567890", billingAddress: "Main road", billingStateCode: "07", locations: [pickup, delivery] };
  assert.equal(activationSchema.safeParse(d).success, true);
  assert.equal(activationSchema.safeParse({ ...d, locations: [{ ...pickup, deliveryEnabled: true }] }).success, true);
  assert.equal(activationSchema.safeParse({ ...d, locations: [pickup, { ...delivery, code: "P" }] }).success, false);
  assert.equal(activationSchema.safeParse({ ...d, locations: [pickup, { ...delivery, deliveryEnabled: false }] }).success, false);
  assert.equal(activationSchema.safeParse({ ...d, gstin: "29ABCDE1234F1Z5" }).success, false);
});
test("booking requires bounded dimensions and an idempotency reference", () => {
  const d = { partnerRef: "VND1234", externalRef: "request_123", pickupCode: "P", deliveryCode: "D", details: "One parcel for delivery", weightKg: 2, lengthCm: 20, breadthCm: 10, heightCm: 5,
    packedItems: [{ name: "Books", quantity: 2 }], declaredValuePaisa: 100000, insuranceRequired: true, restrictedGoodsClear: true,
    bookingMeta: { pickupContactName: "Sender", pickupContactPhone: "9876543210", deliveryContactName: "Recipient",
      deliveryContactPhone: "9876543210", pickupDate: "2026-12-30", invoiceNumber: "", ewayBill: "" } };
  assert.equal(bizBookingSchema.safeParse(d).success, true);
  assert.equal(bizBookingSchema.safeParse({ ...d, weightKg: 0 }).success, false);
  assert.equal(bizBookingSchema.safeParse({ ...d, heightCm: 501 }).success, false);
  assert.equal(bizBookingSchema.safeParse({ ...d, externalRef: "" }).success, false);
  assert.equal(bizBookingSchema.safeParse({ ...d, insuranceRequired: undefined }).success, false);
  assert.equal(bizBookingSchema.safeParse({ ...d, packedItems: [] }).success, false);
  assert.equal(bizBookingSchema.safeParse({ ...d, declaredValuePaisa: 0 }).success, false);
  assert.equal(bizBookingSchema.safeParse({ ...d, restrictedGoodsClear: false }).success, false);
  assert.equal(bizBookingSchema.safeParse({ ...d, bookingMeta: { ...d.bookingMeta, ewayBill: "123" } }).success, false);
  assert.equal(bizBookingSchema.safeParse({ ...d, bookingMeta: undefined }).success, false);
});
test("insurance is 2.5 percent of declared value, rounded to paise", () => {
  assert.equal(insurancePremiumPaisa(100000, true), 2500);
  assert.equal(insurancePremiumPaisa(100000, false), 0);
  assert.equal(insurancePremiumPaisa(101, true), 3);
});
test("payment claims require a bounded reference and supported method", () => {
  const source = fs.readFileSync(path.join(__dirname, "../src/lib/biz-flow-payment.ts"), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const payment = { exports: {} };
  vm.runInNewContext(code, { module: payment, exports: payment.exports, require: name => name === "@/lib/integration-settings" ? { getPaymentInstructionsConfig: async () => ({}) } : require(name), process });
  const schema = payment.exports.paymentClaimSchema;
  assert.equal(schema.safeParse({ invoiceId: "inv1", reference: "utr123456", method: "UPI" }).success, true);
  assert.equal(schema.safeParse({ invoiceId: "inv1", reference: "123", method: "UPI" }).success, false);
  assert.equal(schema.safeParse({ invoiceId: "inv1", reference: "utr123456", method: "CASH" }).success, false);
});
test("machine endpoint bypasses session middleware for its own key authentication", () => {
  const source = fs.readFileSync(path.join(__dirname, "../src/auth.config.ts"), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const auth = { exports: {} };
  vm.runInNewContext(code, { module: auth, exports: auth.exports, Response, URL });
  const authorized = auth.exports.authConfig.callbacks.authorized;
  assert.equal(authorized({ auth: null, request: { nextUrl: { pathname: "/api/integrations/my-biz-flow/overview" } } }), true);
  assert.equal(authorized({ auth: null, request: { nextUrl: { pathname: "/client-operations" } } }), false);
});
test("document and invoice lookups are scoped to the linked customer", async () => {
  const source = fs.readFileSync(path.join(__dirname, "../src/app/api/integrations/my-biz-flow/[...path]/route.ts"), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  let query;
  const prisma = {
    bizFlowConnection: { findUnique: async () => ({ status: "ACTIVE", customerId: "customer-a", customer: { isActive: true } }) },
    managedShipmentDocument: { findFirst: async q => { query = q; return null; } },
    managedInvoice: { findFirst: async q => { query = q; return null; } },
  };
  const route = { exports: {} };
  const previous = process.env.MY_BIZ_FLOW_INTEGRATION_KEY;
  process.env.MY_BIZ_FLOW_INTEGRATION_KEY = "a".repeat(32);
  try {
    const mocks = {
      "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
      "@/lib/prisma": { prisma }, "@/lib/biz-flow-integration": mod.exports,
      "@/lib/biz-flow-mlb-pricing": { mlbPartnerCards: () => ({ pickups: [], cards: [] }) },
      "@/lib/biz-flow-payment": { partnerPaymentInstructions: () => null, paymentClaimSchema: {} },
      "@/lib/any-pay-accounting": { syncAnyPay: async () => {} },
      "@/lib/invoice-particulars": { invoiceDisplayDetails: () => null },
      "@/lib/gst-state-codes": states.exports,
      "@/lib/managed-notifications": { queueManagedEvent: async () => {} },
      "@/lib/managed-telegram-link": { createManagedLinkForCustomer: async () => ({ url: "https://t.me/testbot" }) },
      "@/lib/managed-document-storage": { readShipmentDocument: async doc => new Uint8Array(doc.bytes).buffer },
      "@/lib/google-drive": { downloadFileFromGoogleDrive: async () => ({ bytes: new ArrayBuffer(0) }) },
      "@/lib/shipment-boxes": { boxColumns: () => ({}) },
      "@/lib/prepayment-sync": { syncPendingPrepayments: async () => {} },
    };
    vm.runInNewContext(code, { module: route, exports: route.exports, require: name => mocks[name] ?? require(name), Response, Request, URL, Error });
    const req = new Request("https://example.com/api?partnerRef=VND1234", { headers: { "x-biz-flow-key": "a".repeat(32) } });
    assert.equal((await route.exports.GET(req, { params: Promise.resolve({ path: ["document", "doc1"] }) })).status, 404);
    assert.equal(query.where.shipment.customerId, "customer-a");
    assert.equal(query.where.shipment.customerId, "customer-a");
    assert.equal((await route.exports.GET(req, { params: Promise.resolve({ path: ["invoice", "inv1"] }) })).status, 404);
    assert.equal(query.where.customerId, "customer-a");
    assert.equal((await route.exports.GET(new Request("https://example.com/api?partnerRef=VND1234"), { params: Promise.resolve({ path: ["overview"] }) })).status, 401);
  } finally { if (previous === undefined) delete process.env.MY_BIZ_FLOW_INTEGRATION_KEY; else process.env.MY_BIZ_FLOW_INTEGRATION_KEY = previous; }
});
