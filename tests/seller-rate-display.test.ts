import { test } from "node:test";
import assert from "node:assert/strict";
import rates from "../prisma/rate-data/dtdc-rates.json";
import { quoteMlbConsignment, sellerRateDisplay } from "../src/lib/seller-rate-display";

function matrix(name: string) {
  const result = rates.matrices.find((item) => item.name === name);
  assert.ok(result);
  return result;
}

test("MLB flat and additional units add pickup once before markup", () => {
  const source = matrix("MLB Priority Dox");
  assert.equal(quoteMlbConsignment(source, "LOCAL", 0.2)?.shipping, 123.48);
  assert.equal(quoteMlbConsignment(source, "LOCAL", 0.75)?.shipping, 191.2);
  assert.equal(quoteMlbConsignment(source, "UNKNOWN", 1), null);
});

test("MLB cargo bills whole kg and adds actual pickup once", () => {
  const source = matrix("MLB Priority Non-dox");
  assert.equal(quoteMlbConsignment(source, "LOCAL", 6)?.shipping, 747.12);
  assert.equal(quoteMlbConsignment(source, "LOCAL", 0.5)?.billableKg, 3);
  assert.equal(quoteMlbConsignment(source, "LOCAL", 25.1)?.billableKg, 26);
});

test("book cost is included once and public rows omit source costs", () => {
  const source = matrix("MLB B2C E-commerce DTDC 7V");
  assert.equal(quoteMlbConsignment(source, "CITY", 0.4)?.shipping, 300.78);
  const display = sellerRateDisplay([source]);
  assert.equal(display[0].rows[0].sellRate, 300.78);
  assert.equal("sourceCostPrice" in display[0].rows[0], false);
  assert.equal("bookCost" in display[0], false);
});
