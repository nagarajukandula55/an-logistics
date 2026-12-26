const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(env, fetch) {
  const mod = { exports: {} };
  const source = fs.readFileSync("src/lib/biz-flow-directory.ts", "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require, process: { env }, URL, AbortSignal, fetch });
  return mod.exports;
}
test("directory requests use the configured HTTPS origin and server-side key", async () => {
  let call;
  const api = load({ MY_BIZ_FLOW_PUBLIC_URL: "https://example.com", MY_BIZ_FLOW_INTEGRATION_KEY: "k".repeat(32) },
    async (url, options) => { call = { url, options }; return { ok: true, json: async () => ({ partner: {
      id: "VND0001", businessName: "Example", businessEmail: "owner@example.com", businessContact: "9876543210",
      addressLine: "Main Road", city: "Delhi", state: "Delhi", pincode: "110001", gstin: null,
    } }) }; });
  assert.equal((await api.getBizDirectoryPartner("VND0001")).id, "VND0001");
  assert.equal(call.url.origin, "https://example.com");
  assert.equal(call.url.searchParams.get("id"), "VND0001");
  assert.equal(call.options.headers["x-biz-flow-key"], "k".repeat(32));
  assert.equal(call.options.redirect, "error");
});
test("directory rejects insecure configuration and invalid partner IDs", async () => {
  const api = load({ MY_BIZ_FLOW_PUBLIC_URL: "http://example.com", MY_BIZ_FLOW_INTEGRATION_KEY: "k".repeat(32) },
    async () => { throw Error("Unexpected fetch"); });
  await assert.rejects(api.fetchBizDirectory({}), /HTTPS/);
  await assert.rejects(api.getBizDirectoryPartner("../other"), /Invalid partner/);
});
