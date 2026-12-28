"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/auth";
import { sendEmailWithResult } from "@/lib/email";
import { getEmailConfig, getIntegrationStatus, getTelegramConfig, saveEmailConfig, saveTelegramConfig } from "@/lib/integration-settings";
import { sendRawTelegramMessage } from "@/lib/telegram";
import { createHash, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { downloadFileFromGoogleDrive, isGoogleDriveConfigured, uploadFileToGoogleDrive } from "@/lib/google-drive";
import { Prisma } from "@prisma/client";

async function requireAdmin() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") throw new Error("Only administrators can manage integrations");
  return session;
}

async function uploadVerified(name: string, mimeType: string, bytes: ArrayBuffer) {
  const file = await uploadFileToGoogleDrive({ name, mimeType, bytes });
  const downloaded = await downloadFileFromGoogleDrive(file.id);
  const hash = (data: ArrayBuffer) => createHash("sha256").update(new Uint8Array(data)).digest();
  if (!timingSafeEqual(hash(bytes), hash(downloaded.bytes))) throw new Error("Verification failed.");
  return file.id;
}

export async function migrateShipmentDocumentsToDriveAction() {
  await requireAdmin();
  if (!isGoogleDriveConfigured()) return { ok: false, error: "Configure Google Drive OAuth and the destination folder first." };
  const pending = await prisma.managedShipmentDocument.findMany({ where: { driveFileId: null, bytes: { not: null } },
    select: { id: true, name: true, mimeType: true, bytes: true }, take: 3, orderBy: { createdAt: "asc" } });
  let migrated = 0;
  for (const doc of pending) {
    if (!doc.bytes) continue;
    try {
      const bytes = new Uint8Array(doc.bytes).buffer;
      const driveFileId = await uploadVerified(doc.name, doc.mimeType, bytes);
      const updated = await prisma.managedShipmentDocument.updateMany({ where: { id: doc.id, driveFileId: null, bytes: { not: null } },
        data: { driveFileId, bytes: null } });
      migrated += updated.count;
    } catch { return { ok: false, error: `Migration stopped after ${migrated} files. Original database copies remain for unverified files. Check Drive access and retry.` }; }
  }
  const remaining = await prisma.managedShipmentDocument.count({ where: { driveFileId: null } });
  return { ok: true, message: `Verified and migrated ${migrated} files. ${remaining} remaining.` };
}

export async function migrateInvoiceQrToDriveAction() {
  await requireAdmin();
  if (!isGoogleDriveConfigured()) return { ok: false, error: "Configure Google Drive OAuth and the destination folder first." };
  const where = { taxDetails: { path: ["signedQr"], string_starts_with: "data:image/png;base64," } };
  const pending = await prisma.managedInvoice.findMany({ where, select: { id: true, taxDetails: true }, take: 3 });
  let migrated = 0;
  for (const invoice of pending) {
    try {
      const details = invoice.taxDetails as Record<string, unknown>;
      if (typeof details.signedQr !== "string") throw new Error("Invalid QR.");
      const bytes = Buffer.from(details.signedQr.slice("data:image/png;base64,".length), "base64");
      if (bytes.length > 150000 || !bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw new Error("Invalid QR.");
      const signedQrDriveFileId = await uploadVerified("invoice-" + invoice.id + "-signed-qr.png", "image/png", Uint8Array.from(bytes).buffer);
      const updated = await prisma.managedInvoice.updateMany({ where: { id: invoice.id, taxDetails: { equals: invoice.taxDetails as Prisma.InputJsonValue } },
        data: { taxDetails: { ...details, signedQr: null, signedQrDriveFileId } as Prisma.InputJsonValue } });
      migrated += updated.count;
    } catch { return { ok: false, error: "QR migration stopped. Unverified originals remain in the database." }; }
  }
  const remaining = await prisma.managedInvoice.count({ where });
  return { ok: true, message: `Verified and migrated ${migrated} invoice QR images. ${remaining} remaining.` };
}

const emailSchema = z.object({
  resendApiKey: z.string().trim().optional(),
  emailFrom: z.string().trim().min(3).optional(),
  emailReplyTo: z.string().trim().email().optional().or(z.literal("")),
  clearResendApiKey: z.string().optional(),
  clearEmailReplyTo: z.string().optional(),
});

export async function saveEmailIntegrationAction(formData: FormData) {
  await requireAdmin();
  const parsed = emailSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid email settings" };
  await saveEmailConfig(
    { resendApiKey: parsed.data.resendApiKey, emailFrom: parsed.data.emailFrom, emailReplyTo: parsed.data.emailReplyTo },
    [
      ...(parsed.data.clearResendApiKey === "true" ? ["resendApiKey" as const] : []),
      ...(parsed.data.clearEmailReplyTo === "true" ? ["emailReplyTo" as const] : []),
    ],
  );
  revalidatePath("/settings/integrations");
  revalidatePath("/admin-emails");
  return { ok: true };
}

const telegramSchema = z.object({
  botToken: z.string().trim().optional(),
  botUsername: z.string().trim().regex(/^[A-Za-z0-9_]{3,64}$/).optional(),
  webhookSecret: z.string().trim().optional(),
  opsGroupChatId: z.string().trim().optional(),
  clearBotToken: z.string().optional(),
  clearWebhookSecret: z.string().optional(),
  clearOpsGroupChatId: z.string().optional(),
});

export async function saveTelegramIntegrationAction(formData: FormData) {
  await requireAdmin();
  const parsed = telegramSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid Telegram settings" };
  await saveTelegramConfig(
    { botToken: parsed.data.botToken, botUsername: parsed.data.botUsername, webhookSecret: parsed.data.webhookSecret, opsGroupChatId: parsed.data.opsGroupChatId },
    [
      ...(parsed.data.clearBotToken === "true" ? ["botToken" as const] : []),
      ...(parsed.data.clearWebhookSecret === "true" ? ["webhookSecret" as const] : []),
      ...(parsed.data.clearOpsGroupChatId === "true" ? ["opsGroupChatId" as const] : []),
    ],
  );
  revalidatePath("/settings/integrations");
  revalidatePath("/settings/telegram-notifications");
  return { ok: true };
}

export async function testResendIntegrationAction(recipient: string) {
  await requireAdmin();
  const email = z.email().safeParse(recipient.trim());
  if (!email.success) return { ok: false, error: "Enter a valid test recipient email." };
  const config = await getEmailConfig();
  if (!config.resendApiKey || !config.emailFrom) return { ok: false, error: "Save a Resend API key and sender first." };
  return sendEmailWithResult({
    to: email.data,
    subject: "AN Logistics email integration test",
    html: "<p>This is a test message from the AN Logistics admin portal. Your Resend connection is working.</p>",
    idempotencyKey: `integration-test-email-${Date.now()}`,
  });
}

export async function testTelegramIntegrationAction() {
  await requireAdmin();
  const config = await getTelegramConfig();
  if (!config.botToken || !config.opsGroupChatId) return { ok: false, error: "Save the Telegram bot token and an operations group chat id first." };
  return { ok: await sendRawTelegramMessage(config.opsGroupChatId, "✅ AN Logistics Telegram integration test — the admin portal can send messages.") };
}

export async function getAdminIntegrationStatusAction() {
  await requireAdmin();
  return getIntegrationStatus();
}

export async function configureTelegramWebhookAction() {
  await requireAdmin();
  const config = await getTelegramConfig();
  if (!config.botToken || !config.webhookSecret) return { ok: false, error: "Save the Telegram bot token and webhook secret first." };
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://logistics.angroup.in").replace(/\/$/, "");
  const response = await fetch(`https://api.telegram.org/bot${config.botToken}/setWebhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: `${baseUrl}/api/telegram/webhook`, secret_token: config.webhookSecret, allowed_updates: ["message"] }),
  });
  const data = (await response.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
  if (!response.ok || !data?.ok) return { ok: false, error: data?.description ?? `Telegram returned ${response.status}` };
  return { ok: true };
}

export async function checkTelegramConnectionAction() {
  await requireAdmin();
  const config = await getTelegramConfig();
  if (!config.botToken || !config.webhookSecret) return { ok: false, error: "Save the bot token and webhook secret first." };
  try {
    const api = `https://api.telegram.org/bot${config.botToken}`;
    const responses = await Promise.all(["getMe", "getWebhookInfo"].map(method => fetch(`${api}/${method}`, { cache: "no-store", signal: AbortSignal.timeout(10000) })));
    const [me, hook] = await Promise.all(responses.map(r => r.json()));
    if (responses.some(r => !r.ok) || !me?.ok || !hook?.ok) return { ok: false, error: "Telegram rejected the bot connection. Check the token." };
    if (String(me.result?.username ?? "").toLowerCase() !== config.botUsername.replace(/^@/, "").toLowerCase())
      return { ok: false, error: "The configured username does not match the bot token." };
    const expected = (process.env.NEXT_PUBLIC_APP_URL || "https://logistics.angroup.in").replace(/\/$/, "") + "/api/telegram/webhook";
    if (hook.result?.url !== expected) return { ok: false, error: "The bot webhook points elsewhere or is unset. Verify the bot before choosing Set webhook." };
    if (hook.result?.last_error_date) return { ok: true, message: `Bot and webhook match. Pending updates: ${Number(hook.result.pending_update_count) || 0}. Telegram reported a delivery error previously. Check recent server logs and send a fresh test.` };
    return { ok: true, message: `Bot and webhook match. Pending updates: ${Number(hook.result?.pending_update_count) || 0}.` };
  } catch { return { ok: false, error: "Could not reach Telegram. Retry the connection check." }; }
}
