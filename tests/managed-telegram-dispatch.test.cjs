const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function setup({ token = "test", chat = "customer-chat", sent = true, location = false } = {}) {
  const updates = [], messages = [];
  const item = { id: "n1", customerId: "c1", channel: "TELEGRAM", audience: "CUSTOMER",
    telegramLocationId: location ? "loc1" : null, eventKey: "tracking:1",
    customer: { isActive: true, managedOperations: true, managedTelegram: { chatId: chat } } };
  const prisma = { managedNotification: {
    findMany: async () => [item], updateMany: async () => ({ count: 1 }),
    update: async q => { updates.push(q.data); },
  }, managedLocationTelegramLink: { findFirst: async q => {
    assert.equal(q.where.location.customerId, "c1"); return { chatId: "location-chat" };
  } } };
  const mocks = {
    "@/lib/prisma": { prisma },
    "@/lib/integration-settings": { getTelegramConfig: async () => ({ botToken: token }), getEmailConfig: async () => ({}) },
    "@/lib/email": {},
    "@/lib/telegram": { sendRawTelegramMessage: async (id, text) => { messages.push([id, text]); return sent; } },
    "@/lib/managed-notification-utils": { managedPublicUrl: () => "https://logistics.example" },
    "@/lib/managed-notification-content": { managedNotificationContent: async () => ({ message: "Tracking updated", url: "https://logistics.example/portal" }), escapeNotificationHtml: x => x },
    "@/lib/managed-document-storage": {}, "@/lib/google-drive": {},
  };
  const source = fs.readFileSync(path.join(__dirname, "../src/lib/managed-notifications.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, { module: mod, exports: mod.exports, require: n => mocks[n] ?? require(n), Date, Buffer });
  return { dispatch: mod.exports.dispatchManagedNotifications, updates, messages };
}
test("Telegram dispatch uses the linked customer or location chat", async () => {
  const normal = setup(); await normal.dispatch();
  assert.equal(normal.messages[0][0], "customer-chat"); assert.equal(normal.updates[0].status, "SENT");
  const scoped = setup({ location: true }); await scoped.dispatch();
  assert.equal(scoped.messages[0][0], "location-chat");
});
test("missing configuration fails safely and ambiguous delivery is not marked sent", async () => {
  const missing = setup({ token: "" }); await missing.dispatch();
  assert.equal(missing.messages.length, 0); assert.equal(missing.updates[0].status, "FAILED");
  const unconfirmed = setup({ sent: false }); await unconfirmed.dispatch();
  assert.equal(unconfirmed.updates[0].status, "UNCERTAIN");
});
