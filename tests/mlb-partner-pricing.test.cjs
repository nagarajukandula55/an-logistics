const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
function load(name, dependencies = {}) {
  const source = fs.readFileSync(path.join(__dirname, "../src/lib", name + ".ts"), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: key => {
    if (key in dependencies) return dependencies[key];
    throw new Error("Unexpected dependency " + key);
  } });
  return mod.exports;
}
const quote = load("mlb-card-quote");
const pricing = load("biz-flow-mlb-pricing", {
  "@/lib/pincode-coverage": { getPincodeCoverage: p => ({ "560001": { state: "KARNATAKA" }, "600001": { state: "TAMIL NADU" }, "110001": { state: "DELHI" },
    "400001": { state: "MAHARASHTRA" }, "700001": { state: "WEST BENGAL" }, "781001": { state: "ASSAM" } })[p] ?? null },
  "@/lib/mlb-safe-rate": load("mlb-safe-rate"),
  "@/lib/mlb-card-quote": quote,
});
const matrices = require("../prisma/rate-data/dtdc-rates.json").matrices.map(m => ({
  ...m, rows: m.rows.map(r => ({ ...r, costPrice: Math.round(r.sourceCostPrice * (1 + m.costAdjustmentPercent / 100) * 100) / 100 })),
}));
test("South pickup locations share the MLB South sell card", () => {
  const cards = pricing.mlbPartnerCards([
    { code: "B", pincode: "560001", pickupEnabled: true },
    { code: "C", pincode: "600001", pickupEnabled: true },
    { code: "D", pincode: "110001", pickupEnabled: true },
  ], {}, matrices);
  assert.equal(cards.pickups[0].zone, "SZ");
  assert.equal(cards.pickups[1].zone, "SZ");
  assert.equal(cards.pickups[2].zone, "NZ");
  assert.equal(cards.pickups[2].suggestedZone, "NZ");
  assert.equal(cards.cards.length, 2);
  assert.equal(cards.cards[0].services.length, 3);
  assert.equal(JSON.stringify(cards).includes("sourceCostPrice"), false);
  assert.equal(pricing.mlbPickupZone("110001", { "110001": "NZ" }).zone, "NZ");
  assert.equal(pricing.mlbPickupZone("560001", { "560001": "NZ" }).zone, "SZ");
});
test("state defaults select zonal schedules while special locations require confirmation", () => {
  assert.equal(pricing.mlbPickupZone("400001", {}).zone, "WZ");
  assert.equal(pricing.mlbPickupZone("700001", {}).zone, "EZ");
  assert.equal(pricing.mlbPickupZone("781001", {}).zone, null);
  assert.equal(pricing.mlbPickupZone("781001", { "781001": "GAU" }).zone, "GAU");
  assert.equal(pricing.mlbPickupZone("999999", {}).zone, null);
  assert.equal(pricing.mlbPickupZone("999999", {}, "Maharashtra").zone, "WZ");
});
test("Express slabs and additional 500 g are quoted separately", () => {
  const card = { service: "EXPRESS", source: "test", rows: [
    { lane: "LOCAL", minWeightKg: 0, maxWeightKg: 0.1, weightBasis: "FLAT", sellRate: 10 },
    { lane: "LOCAL", minWeightKg: 0.25, maxWeightKg: 0.5, weightBasis: "FLAT", sellRate: 20 },
    { lane: "LOCAL", minWeightKg: 0.5, maxWeightKg: 1, weightBasis: "ADDITIONAL_500G", sellRate: 7 },
  ] };
  assert.equal(quote.quoteMlbCard(card, "LOCAL", 0.1).amountPaisa, 1000);
  assert.equal(quote.quoteMlbCard(card, "LOCAL", 0.5).amountPaisa, 2000);
  assert.equal(quote.quoteMlbCard(card, "LOCAL", 1.01).amountPaisa, 3400);
  assert.throws(() => quote.quoteMlbCard(card, "UNKNOWN", 1));
});
test("cargo applies minimum weight and rounds up to a kilogram", () => {
  const card = { service: "AIR_CARGO", source: "test", rows: [
    { lane: "METRO", minWeightKg: 0, maxWeightKg: 5, weightBasis: "UP_TO_BAND", sellRate: 10 },
    { lane: "METRO", minWeightKg: 5, maxWeightKg: 10, weightBasis: "UP_TO_BAND", sellRate: 8 },
  ] };
  assert.equal(quote.quoteMlbCard(card, "METRO", 1).amountPaisa, 5000);
  assert.equal(quote.quoteMlbCard(card, "METRO", 5.1).amountPaisa, 4800);
  assert.throws(() => quote.quoteMlbCard(card, "METRO", 11));
});
test("DTDC volumetric divisors follow the selected service", () => {
  const weight = load("volumetric-weight");
  assert.equal(weight.dtdcVolumetricDivisor("EXPRESS"), 5000);
  assert.equal(weight.dtdcVolumetricDivisor("AIR_CARGO"), 5000);
  assert.equal(weight.dtdcVolumetricDivisor("SURFACE_CARGO"), 4750);
  assert.equal(weight.calculateVolumetricWeight({ actualWeightKg: 1, lengthCm: 50, widthCm: 20, heightCm: 10, divisor: 4750 }).chargeableWeightKg, 2.105);
});
