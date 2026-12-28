const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function load(drive) {
  const source = fs.readFileSync(path.join(__dirname, "../src/lib/managed-document-storage.ts"), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: () => drive, Uint8Array, Buffer });
  return mod.exports;
}
test("new uploads use Drive and return only its file id", async () => {
  let input;
  const api = load({ uploadFileToGoogleDrive: async value => { input = value; return { id: "drive-id" }; } });
  const bytes = Uint8Array.from([1, 2, 3]).buffer;
  assert.equal(await api.storeShipmentDocument("label.pdf", "application/pdf", bytes), "drive-id");
  assert.equal(input.bytes, bytes);
});
test("Drive errors do not silently fall back to database bytes", async () => {
  const api = load({ downloadFileFromGoogleDrive: async () => { throw Error("unavailable"); } });
  await assert.rejects(api.readShipmentDocument({ driveFileId: "drive-id", bytes: Uint8Array.from([1]) }));
});
test("legacy documents remain readable before migration", async () => {
  const api = load({});
  assert.deepEqual([...new Uint8Array(await api.readShipmentDocument({ driveFileId: null, bytes: Uint8Array.from([1, 2]) }))], [1, 2]);
});
