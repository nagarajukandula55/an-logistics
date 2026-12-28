const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
function load(name, dependencies = {}) {
  const source = fs.readFileSync(path.join(__dirname, `../src/lib/${name}.ts`), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: n => dependencies[n] ?? (n.startsWith("@/lib/") ? require("./helpers/load-library.cjs").loadLibrary(n.slice(6)) : require(n)), Date, Object, process });
  return mod.exports;
}
const states = load("gst-state-codes");
const particulars = load("invoice-particulars", { "./gst-state-codes": states });

test("GSTIN validation checks the state and checksum", () => {
  assert.equal(particulars.validGstin("37EOZPK9605G1Z5"), true);
  assert.equal(particulars.validGstin("37EOZPK9605G1Z4"), false);
  assert.equal(particulars.validGstin("99EOZPK9605G1Z5"), false);
});

test("seller details come from Accounting while the Logistics heading stays fixed", () => {
  const business = { name: "Group", legalName: "Registered Entity", gstin: "37EOZPK9605G1Z5", state: "Andhra Pradesh",
    addressLine1: "Registered address", addressLine2: null, city: "Vizianagaram", pincode: "535003" };
  const seller = particulars.sellerInvoiceDetails(business);
  assert.equal(seller.name, "AN Logistics");
  assert.equal(seller.subtitle, "a unit of AN Group");
  assert.equal(seller.legalName, business.legalName);
  assert.equal(seller.gstin, business.gstin);
  assert.throws(() => particulars.sellerInvoiceDetails({ ...business, state: "Karnataka" }));
  assert.throws(() => particulars.sellerInvoiceDetails({ ...business, addressLine1: null }));
});
test("financial year follows India time and invoice numbers fit the 16-character limit", () => {
  assert.equal(states.invoiceFinancialYear(new Date("2026-03-31T18:29:59Z")), "25-26");
  assert.equal(states.invoiceFinancialYear(new Date("2026-03-31T18:30:00Z")), "26-27");
  assert.equal(states.managedInvoiceNumber("26-27", 1), "LG/26-27/000001");
  assert.throws(() => states.managedInvoiceNumber("26-27", 1000000));
});
test("regular invoice review requires valid state and SAC", () => {
  const d = { billingStateCode: "37", placeOfSupplyCode: "29", sacCode: "996812" };
  assert.equal(particulars.invoiceReviewSchema.safeParse(d).success, true);
  assert.equal(particulars.invoiceReviewSchema.safeParse({ ...d, placeOfSupplyCode: "99" }).success, false);
  assert.equal(particulars.invoiceReviewSchema.safeParse({ ...d, sacCode: "" }).success, false);
});

test("invoice totals can be printed in Indian currency words", () => {
  assert.equal(particulars.amountInWords(59935), "Rupees Five Hundred Ninety Nine and Thirty Five Paise Only");
  assert.equal(particulars.amountInWords(10042), "Rupees One Hundred and Forty Two Paise Only");
  assert.equal(particulars.amountInWords(123456789), "Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Eighty Nine Paise Only");
  assert.throws(() => particulars.amountInWords(-1));
});
test("tax totals split intra-state and inter-state without losing paise", () => {
  const intra = particulars.invoiceTaxBreakdown(101, "37", "37");
  assert.equal(intra.cgst + intra.sgst + intra.igst, 101);
  assert.equal(intra.igst, 0);
  const inter = particulars.invoiceTaxBreakdown(101, "37", "29");
  assert.equal(inter.igst, 101);
  assert.equal(inter.cgst + inter.sgst, 0);
});
test("invoice summary groups taxable values and preserves the recorded tax", () => {
  const d = { billingStateCode: "37", placeOfSupplyCode: "37", sacCode: "9965", reverseCharge: false };
  const rows = [{ amountPaisa: 10000, taxPaisa: 1800, taxBasisPoints: 1800 },
    { amountPaisa: 5000, taxPaisa: 900, taxBasisPoints: 1800 },
    { amountPaisa: 10000, taxPaisa: 500, taxBasisPoints: 500 }];
  const result = particulars.invoiceDisplayDetails(d, { stateCode: "37", signatory: "Finance" }, 3200, rows);
  assert.equal(result.taxRows.length, 2);
  assert.equal(result.taxRows[0].taxable, 15000);
  assert.equal(result.taxRows[0].cgstRate, 9);
  assert.equal(result.cgst + result.sgst + result.igst, 3200);
});

test("invoice details preserve the billing period and shipment annexure", () => {
  const details = particulars.invoiceDisplayDetails({ billingStateCode: "37", placeOfSupplyCode: "37", sacCode: "996812",
    billingFrom: "2026-12-01", billingTo: "2026-12-15", shipmentSnapshots: [{ awb: "AWB001", bookedDate: "2026-12-02", destination: "Hyderabad" }] },
    { stateCode: "37" }, 1800, [{ amountPaisa: 10000, taxPaisa: 1800, taxBasisPoints: 1800 }]);
  assert.equal(details.billingPeriod, "2026-12-01 to 2026-12-15");
  assert.equal(details.shipments[0].destination, "Hyderabad");
});
test("freight and GST remain separate in managed billing", () => {
  const pricing = load("managed-pricing");
  const result = pricing.priceManagedShipment({ weightKg: 1.2, lengthCm: 10, breadthCm: 10, heightCm: 10 },
    { stepKg: 0.5, divisor: 5000, pricePerStepPaisa: 10000, taxBasisPoints: 1800 });
  assert.equal(result.steps, 3);
  assert.equal(result.amountPaisa, 30000);
  assert.equal(result.taxPaisa, 5400);
});
