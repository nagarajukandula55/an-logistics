const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const mod = { exports: {} };
const source = fs.readFileSync(path.join(__dirname, "../src/lib/biz-flow-integration.ts"), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
vm.runInNewContext(code, { module: mod, exports: mod.exports, require, Buffer, process });
const { activationSchema, bizBookingSchema, bizFlowAuthorized } = mod.exports;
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
  const d = { partnerRef: "VND1234", businessName: "Example", contactEmail: "test@example.com", contactPhone: "1234567890", billingAddress: "Main road", locations: [pickup, delivery] };
  assert.equal(activationSchema.safeParse(d).success, true);
  assert.equal(activationSchema.safeParse({ ...d, locations: [pickup, { ...delivery, code: "P" }] }).success, false);
  assert.equal(activationSchema.safeParse({ ...d, locations: [pickup, { ...delivery, deliveryEnabled: false }] }).success, false);
});
test("booking requires bounded dimensions and an idempotency reference", () => {
  const d = { partnerRef: "VND1234", externalRef: "request_123", pickupCode: "P", deliveryCode: "D", details: "One parcel for delivery", weightKg: 2, lengthCm: 20, breadthCm: 10, heightCm: 5 };
  assert.equal(bizBookingSchema.safeParse(d).success, true);
  assert.equal(bizBookingSchema.safeParse({ ...d, weightKg: 0 }).success, false);
  assert.equal(bizBookingSchema.safeParse({ ...d, heightCm: 501 }).success, false);
  assert.equal(bizBookingSchema.safeParse({ ...d, externalRef: "" }).success, false);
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
      "@/lib/managed-notifications": { queueManagedEvent: async () => {} },
    };
    vm.runInNewContext(code, { module: route, exports: route.exports, require: name => mocks[name] ?? require(name), Response, Request, URL, Error });
    const req = new Request("https://example.com/api?partnerRef=VND1234", { headers: { "x-biz-flow-key": "a".repeat(32) } });
    assert.equal((await route.exports.GET(req, { params: Promise.resolve({ path: ["document", "doc1"] }) })).status, 404);
    assert.equal(query.where.shipment.customerId, "customer-a");
    assert.equal(query.where.shipment.requests.some.bizFlowRequest.partnerRef, "VND1234");
    assert.equal((await route.exports.GET(req, { params: Promise.resolve({ path: ["invoice", "inv1"] }) })).status, 404);
    assert.equal(query.where.customerId, "customer-a");
    assert.equal((await route.exports.GET(new Request("https://example.com/api?partnerRef=VND1234"), { params: Promise.resolve({ path: ["overview"] }) })).status, 401);
  } finally { if (previous === undefined) delete process.env.MY_BIZ_FLOW_INTEGRATION_KEY; else process.env.MY_BIZ_FLOW_INTEGRATION_KEY = previous; }
});
