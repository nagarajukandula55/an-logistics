const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function setup(location = false) {
  const calls = [], seen = new Set();
  const tx = {
    managedTelegramMessage: {
      createMany: async ({ data }) => {
        const key = data[0].telegramMessageId;
        if (seen.has(key)) return { count: 0 };
        seen.add(key); calls.push(["message", data[0]]); return { count: 1 };
      },
      findUniqueOrThrow: async () => ({ id: "message1" }),
    },
    managedNotification: { createMany: async q => { calls.push(["notification", q.data]); } },
  };
  const prisma = {
    managedTelegramLink: { findUnique: async () => location ? null : ({ customerId: "customer-a", customer: { id: "customer-a", isActive: true, managedOperations: true } }) },
    managedLocationTelegramLink: { findUnique: async () => ({ locationId: "location-a", location: { customer: { id: "customer-a", isActive: true, managedOperations: true } } }) },
    managedShipment: { findFirst: async q => { calls.push(["shipment", q]); return null; } },
    $transaction: async fn => fn(tx),
  };
  const mocks = {
    "@/lib/prisma": { prisma },
    "@/lib/managed-notification-utils": { hashManagedToken: x => x, managedPublicUrl: () => null },
    "@/lib/telegram": { sendRawTelegramMessage: async (id, text) => { calls.push(["send", id, text]); return true; } },
    "@/lib/managed-notification-content": { escapeNotificationHtml: x => x },
    "@/lib/managed-document-storage": { readShipmentDocument: async doc => new Uint8Array(doc.bytes).buffer },
  };
  const source = fs.readFileSync(path.join(__dirname, "../src/lib/managed-telegram.ts"), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: n => mocks[n] ?? require(n), Date });
  return { handle: mod.exports.handleManagedTelegram, calls };
}

test("tracking queries are restricted to the linked customer", async () => {
  const { handle, calls } = setup();
  await handle("chat-a", "private", undefined, "/track ABC123", 1);
  assert.equal(calls[0][1].where.customerId, "customer-a");
  assert.equal(calls[0][1].where.awb, "ABC123");
  assert.match(calls[1][2], /not found/);
});

test("location chats only look up shipments involving their location", async () => {
  const { handle, calls } = setup(true);
  await handle("chat-location", "private", undefined, "/track ABC123", 1);
  const where = calls[0][1].where;
  assert.equal(where.customerId, "customer-a");
  assert.equal(where.OR[0].locationId, "location-a");
  assert.equal(where.OR[1].deliveryLocationId, "location-a");
});

test("location chats cannot retrieve account invoices", async () => {
  const { handle, calls } = setup(true);
  await handle("chat-location", "private", undefined, "/invoices", 1);
  assert.match(calls[0][2], /main account/);
});

test("duplicate inbound updates do not create duplicate inbox messages or alerts", async () => {
  const { handle, calls } = setup();
  await handle("chat-a", "private", undefined, "Please help", 12);
  await handle("chat-a", "private", undefined, "Please help", 12);
  assert.equal(calls.filter(c => c[0] === "message").length, 1);
  const alerts = calls.filter(c => c[0] === "notification");
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0][1][0].customerId, "customer-a");
  assert.equal(alerts[0][1].length, 2);
});
