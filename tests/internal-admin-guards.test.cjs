const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, isStaff) {
  const source = fs.readFileSync(`src/lib/actions/${file}.ts`, "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const mod = { exports: {} };
  const mocks = {
    "@/lib/tenant": { requireTenantSession: async () => ({ isStaff, session: { user: { role: "ADMIN" } } }) },
    "@/lib/integration-settings": { savePaymentInstructionsConfig: async () => { throw new Error("Unexpected write"); } },
  };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: name => mocks[name] ?? (name.startsWith("@/") ? {} : require(name)), FormData, File, Buffer });
  return mod.exports;
}
test("external tenant administrators cannot change global payment instructions", async () => {
  const result = await load("payment-settings", false).savePaymentInstructionsAction({}, new FormData());
  assert.equal(result.ok, false);
  assert.match(result.error, /Internal administrator/);
});
test("external tenant administrators cannot run global integration migrations", async () => {
  await assert.rejects(load("admin-integrations", false).migrateShipmentDocumentsToDriveAction(), /internal administrators/);
});
