const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../src/lib/operation-guide.ts"), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const mod = { exports: {} };
vm.runInNewContext(js, { module: mod, exports: mod.exports });
const sections = mod.exports.operationGuide;
test("guide sections have unique anchors and actionable instructions", () => {
  assert.equal(new Set(sections.map(s => s.id)).size, sections.length);
  for (const section of sections) {
    assert.ok(section.title && section.group && section.steps.length >= 2);
    assert.ok(["ALL_STAFF", "ADMIN", "OPERATIONS", "CUSTOMER"].includes(section.audience));
    assert.ok(section.href == null || section.href.startsWith("/"));
  }
});
test("customer help excludes internal billing and provider configuration", () => {
  const customer = sections.filter(s => s.audience === "CUSTOMER");
  assert.ok(customer.some(s => s.id === "portal-invoices"));
  assert.ok(customer.every(s => !s.href || (!s.href.startsWith("/settings") && !s.href.startsWith("/billing"))));
  assert.ok(sections.some(s => s.id === "charge-sources" && s.steps.some(step => step.includes("2.5%"))));
});
