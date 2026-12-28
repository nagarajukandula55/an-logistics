import { prisma } from "@/lib/prisma";
import { TelegramNotificationEvent } from "@prisma/client";
import { getTelegramConfig } from "@/lib/integration-settings";

/**
 * Per-Customer Telegram linking, mirroring My-Biz-Flow's TelegramSettings
 * pattern: a deep link (`t.me/<bot>?start=<customerId>_slot_personal` or
 * `_slot_group`) that Telegram turns into a `/start <payload>` command the
 * moment the user taps it — no manually-typed code needed. The webhook
 * route (src/app/api/telegram/webhook/route.ts) parses that payload and
 * calls connectTelegramChat below.
 *
 * Works the same for a BUSINESS's group and an INDIVIDUAL's personal DM —
 * both are just "slot_group" vs "slot_personal" on the same TelegramLink
 * row.
 */

type TelegramSlot = "personal" | "group";

export function escapeTelegramHtml(value: string): string {
  return value.replace(/[&<>]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character]!);
}

export async function buildTelegramConnectLink(customerId: string, slot: TelegramSlot): Promise<string> {
  const username = (await getTelegramConfig()).botUsername;
  if (!username) throw new Error("TELEGRAM_BOT_USERNAME is not set");
  const payload = `${customerId}_slot_${slot}`;
  return slot === "group"
    ? `https://t.me/${username}?startgroup=${payload}`
    : `https://t.me/${username}?start=${payload}`;
}

export function parseStartPayload(raw: string): { customerId: string; slot: TelegramSlot } | null {
  const match = raw.match(/^(.+)_slot_(personal|group)$/);
  if (!match) return null;
  return { customerId: match[1], slot: match[2] as TelegramSlot };
}

/**
 * Same deep-link mechanism as buildTelegramConnectLink, but for a CLIENT
 * tenant's own ops group rather than one Customer — distinguished by a
 * "tenant_" payload prefix so the webhook route can tell the two apart.
 * Always group-only (a business's ops channel, not a personal DM) — uses
 * Telegram's `startgroup` deep link, which prompts "choose a group to add
 * this bot to" rather than opening a DM.
 */
export async function buildTenantTelegramConnectLink(tenantId: string): Promise<string> {
  const username = (await getTelegramConfig()).botUsername;
  if (!username) throw new Error("TELEGRAM_BOT_USERNAME is not set");
  return `https://t.me/${username}?startgroup=tenant_${tenantId}`;
}

export function parseTenantStartPayload(raw: string): { tenantId: string } | null {
  const match = raw.match(/^tenant_(.+)$/);
  if (!match) return null;
  return { tenantId: match[1] };
}

export async function connectTenantTelegramGroup(tenantId: string, chatId: string, chatTitle?: string): Promise<void> {
  await prisma.tenant.update({
    where: { id: tenantId },
    data: { telegramGroupChatId: chatId, telegramGroupTitle: chatTitle, telegramEnabled: true },
  });
}

export async function findTenantIdByChatId(chatId: string): Promise<string | null> {
  const tenant = await prisma.tenant.findFirst({ where: { telegramGroupChatId: chatId }, select: { id: true } });
  return tenant?.id ?? null;
}

export async function connectTelegramChat(
  customerId: string,
  chatId: string,
  slot: TelegramSlot,
  chatTitle?: string,
): Promise<void> {
  const data =
    slot === "group" ? { groupChatId: chatId, groupChatTitle: chatTitle } : { chatId, chatTitle };

  await prisma.telegramLink.upsert({
    where: { customerId },
    create: { customerId, ...data },
    update: data,
  });
}

export async function findCustomerIdByChatId(chatId: string): Promise<string | null> {
  const link = await prisma.telegramLink.findFirst({
    where: { OR: [{ chatId }, { groupChatId: chatId }] },
  });
  return link?.customerId ?? null;
}

/**
 * Sends a text message to a Telegram chat. No-ops (logged) if
 * TELEGRAM_BOT_TOKEN isn't set, same graceful-degradation pattern as the
 * rest of this app's external integrations (accounting-sync.ts, wallet.ts).
 */
export async function sendRawTelegramMessage(chatId: string, text: string): Promise<boolean> {
  const token = (await getTelegramConfig()).botToken;
  if (!token) {
    console.error(`[telegram] TELEGRAM_BOT_TOKEN not set — skipped message to ${chatId}`);
    return false;
  }

  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML" }),
    });
    const result = await response.json().catch(() => null) as { ok?: boolean; description?: string } | null;
    if (!response.ok || !result?.ok) {
      console.error(`[telegram] sendMessage failed for chat ${chatId}: ${response.status} ${result?.description ?? "unknown Telegram API error"}`);
      return false;
    }
    return true;
  } catch (error) {
    console.error(`[telegram] sendMessage request failed for chat ${chatId}:`, error);
    return false;
  }
}

export async function sendTelegramDocument(chatId: string, documentUrl: string, caption?: string): Promise<boolean> {
  const token = (await getTelegramConfig()).botToken;
  if (!token) return false;
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, document: documentUrl, caption, parse_mode: "HTML" }),
    });
    const result = await response.json().catch(() => null) as { ok?: boolean; description?: string } | null;
    if (!response.ok || !result?.ok) {
      console.error(`[telegram] sendDocument failed for chat ${chatId}: ${response.status} ${result?.description ?? "unknown Telegram API error"}`);
      return false;
    }
    return true;
  } catch (error) {
    console.error(`[telegram] sendDocument request failed for chat ${chatId}:`, error);
    return false;
  }
}

export async function sendTelegramDocumentBytes(chatId: string, bytes: ArrayBuffer, filename: string, mimeType: string, caption?: string): Promise<boolean> {
  const token = (await getTelegramConfig()).botToken;
  if (!token) return false;
  try {
    const form = new FormData();
    form.append("chat_id", chatId);
    form.append("document", new Blob([bytes], { type: mimeType }), filename);
    if (caption) { form.append("caption", caption); form.append("parse_mode", "HTML"); }
    const response = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, { method: "POST", body: form, signal: AbortSignal.timeout(15000) });
    const result = await response.json().catch(() => null) as { ok?: boolean; description?: string } | null;
    if (!response.ok || !result?.ok) {
      console.error(`[telegram] sendDocument upload failed for chat ${chatId}: ${response.status} ${result?.description ?? "unknown Telegram API error"}`);
      return false;
    }
    return true;
  } catch (error) {
    console.error(`[telegram] sendDocument upload request failed for chat ${chatId}:`, error);
    return false;
  }
}

/**
 * Notifies a Customer's linked chat(s) — personal DM and/or group, both if
 * both are linked — of a shipment update. Called from wherever OrderStatus
 * changes (see OrderStatusEvent creation sites); a Customer with no
 * TelegramLink is silently skipped, not an error.
 */
export async function notifyCustomerTelegram(customerId: string, text: string): Promise<void> {
  const link = await prisma.telegramLink.findUnique({ where: { customerId } });
  if (!link) return;
  const chatIds = [...new Set([link.chatId, link.groupChatId].filter((id): id is string => Boolean(id)))];
  if (!chatIds.length) return;
  const results = await Promise.all(chatIds.map((chatId) => sendRawTelegramMessage(chatId, text)));
  if (!results.some(Boolean)) throw new Error(`Telegram delivery failed for customer ${customerId}`);
}

/**
 * Notifies a CLIENT tenant's own ops group, if they've connected one and
 * left it enabled (Tenant.telegramEnabled) — the Telegram-side counterpart
 * to Tenant.webhookUrl, for tenants who'd rather watch a Telegram group
 * than run their own webhook receiver.
 */
export async function notifyTenantTelegram(tenantId: string, text: string): Promise<void> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { telegramGroupChatId: true, telegramEnabled: true },
  });
  if (!tenant?.telegramEnabled || !tenant.telegramGroupChatId) return;
  if (!(await sendRawTelegramMessage(tenant.telegramGroupChatId, text))) {
    throw new Error(`Telegram delivery failed for tenant ${tenantId}`);
  }
}

/**
 * Internal ops notification — sends to whichever group chat staff
 * configured for this event type (Settings -> Telegram notifications, see
 * TelegramNotificationChannel). Unlike notifyCustomerTelegram, this isn't
 * about a specific Customer's own shipment — it's "tell the ops group an
 * agreement got signed" etc. No-ops silently if nothing's configured for
 * the event, or it's been toggled off.
 */
export async function notifyOpsTelegram(event: TelegramNotificationEvent, text: string): Promise<void> {
  const channels = await prisma.telegramNotificationChannel.findMany({
    where: { isActive: true },
    select: { event: true, groupChatId: true },
  });
  const eventChannel = channels.find((channel) => channel.event === event);
  const configuredOpsChat = (await getTelegramConfig()).opsGroupChatId?.trim();
  const chatIds = [...new Set([eventChannel?.groupChatId, configuredOpsChat].filter((id): id is string => Boolean(id)))];
  if (!chatIds.length) throw new Error(`No Telegram destination configured for ${event}`);
  const results = await Promise.all(chatIds.map((chatId) => sendRawTelegramMessage(chatId, text)));
  if (!results.some(Boolean)) throw new Error(`Telegram rejected notification for ${event}`);
}
