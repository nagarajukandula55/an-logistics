const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const source = fs.readFileSync("src/lib/managed-courier-bill.ts", "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const mod = { exports: {} };
let rows = [];
vm.runInNewContext(js, { module: mod, exports: mod.exports, require: () => ({
  readManagedImport: () => rows, importDate: value => new Date(value),
}), Date, Buffer });
const { defaultBillMapping, readManagedCourierBill, approvedBillWeight, getManagedCourierBill } = mod.exports;
test("maps courier headers and preserves separate surcharge in paise", () => {
  rows = [{ awb_no: "abc123", chargeable_weight: "1.7", freight: "100.25", surcharge: "12.50", bill_date: "2026-12-01" }];
  const mapping = defaultBillMapping(Object.keys(rows[0]));
  const parsed = readManagedCourierBill("bill.csv", Buffer.from(""), JSON.stringify(mapping));
  assert.equal(parsed[0].awb, "ABC123");
  assert.equal(parsed[0].courierChargePaisa, 10025);
  assert.equal(parsed[0].surchargePaisa, 1250);
});
test("rejects duplicates and unapproved weight", () => {
  rows = [{ awb: "ABC123", billed_weight_kg: "1", courier_charge: "10", billed_at: "2026-12-01" }];
  const mapping = JSON.stringify(defaultBillMapping(Object.keys(rows[0])));
  rows.push(rows[0]);
  assert.throws(() => readManagedCourierBill("bill.csv", Buffer.from(""), mapping), /duplicate/);
  assert.throws(() => approvedBillWeight({ status: "PENDING", billedWeightKg: 1.7 }, 1), /Approve/);
  assert.equal(approvedBillWeight({ status: "APPROVED", billedWeightKg: 1.7 }, 1), 2);
  assert.equal(getManagedCourierBill({}), null);
});
