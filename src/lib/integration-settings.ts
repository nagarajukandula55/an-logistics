import { prisma } from "@/lib/prisma";
import { decrypt, encrypt } from "@/lib/crypto";

export type EmailIntegrationConfig = {
  resendApiKey?: string;
  emailFrom?: string;
  emailReplyTo?: string;
};

export type TelegramIntegrationConfig = {
  botToken?: string;
  botUsername?: string;
  webhookSecret?: string;
  opsGroupChatId?: string;
};

type IntegrationKey = "EMAIL" | "TELEGRAM" | "PAYMENT";
export type PaymentInstructionsConfig = { beneficiary: string; bankName: string; accountNumber: string; ifsc: string; upiId: string };

async function readStored(key: IntegrationKey): Promise<Record<string, string>> {
  const row = await prisma.integrationConfig.findUnique({ where: { key } });
  if (!row?.encryptedJson) return {};
  try {
    const parsed = JSON.parse(decrypt(row.encryptedJson)) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed).filter(([, value]) => typeof value === "string" && value.length > 0)) as Record<string, string>;
  } catch (error) {
    console.error(`[integrations] Could not decrypt ${key} configuration:`, error);
    return {};
  }
}

async function saveStored(key: IntegrationKey, values: Record<string, string>) {
  await prisma.integrationConfig.upsert({
    where: { key },
    create: { key, encryptedJson: encrypt(JSON.stringify(values)) },
    update: { encryptedJson: encrypt(JSON.stringify(values)) },
  });
}

export async function getEmailConfig(): Promise<Required<EmailIntegrationConfig> & { source: "database" | "environment" | "mixed" | "missing" }> {
  const stored = await readStored("EMAIL");
  const config = {
    resendApiKey: stored.resendApiKey || process.env.RESEND_API_KEY || "",
    emailFrom: stored.emailFrom || process.env.EMAIL_FROM || "",
    emailReplyTo: stored.emailReplyTo || process.env.EMAIL_REPLY_TO || "",
  };
  const storedCount = Object.values(stored).filter(Boolean).length;
  const envCount = [process.env.RESEND_API_KEY, process.env.EMAIL_FROM, process.env.EMAIL_REPLY_TO].filter(Boolean).length;
  return { ...config, source: config.resendApiKey && config.emailFrom ? storedCount && envCount ? "mixed" : storedCount ? "database" : "environment" : "missing" };
}

export async function getTelegramConfig(): Promise<Required<TelegramIntegrationConfig> & { source: "database" | "environment" | "mixed" | "missing" }> {
  const stored = await readStored("TELEGRAM");
  const config = {
    botToken: stored.botToken || process.env.TELEGRAM_BOT_TOKEN || "",
    botUsername: stored.botUsername || process.env.TELEGRAM_BOT_USERNAME || "",
    webhookSecret: stored.webhookSecret || process.env.TELEGRAM_WEBHOOK_SECRET || "",
    opsGroupChatId: stored.opsGroupChatId || process.env.TELEGRAM_OPS_GROUP_CHAT_ID || "",
  };
  const storedCount = Object.values(stored).filter(Boolean).length;
  const envCount = [process.env.TELEGRAM_BOT_TOKEN, process.env.TELEGRAM_BOT_USERNAME, process.env.TELEGRAM_WEBHOOK_SECRET, process.env.TELEGRAM_OPS_GROUP_CHAT_ID].filter(Boolean).length;
  return { ...config, source: config.botToken && config.botUsername ? storedCount && envCount ? "mixed" : storedCount ? "database" : "environment" : "missing" };
}

export async function saveEmailConfig(updates: Partial<EmailIntegrationConfig>, clear: (keyof EmailIntegrationConfig)[] = []) {
  const current = await readStored("EMAIL");
  for (const key of clear) delete current[key];
  for (const [key, value] of Object.entries(updates)) {
    if (typeof value === "string" && value.trim()) current[key as keyof EmailIntegrationConfig] = value.trim();
  }
  await saveStored("EMAIL", current);
}

export async function saveTelegramConfig(updates: Partial<TelegramIntegrationConfig>, clear: (keyof TelegramIntegrationConfig)[] = []) {
  const current = await readStored("TELEGRAM");
  for (const key of clear) delete current[key];
  for (const [key, value] of Object.entries(updates)) {
    if (typeof value === "string" && value.trim()) current[key as keyof TelegramIntegrationConfig] = value.trim();
  }
  await saveStored("TELEGRAM", current);
}

export async function getIntegrationStatus() {
  const [email, telegram] = await Promise.all([getEmailConfig(), getTelegramConfig()]);
  const driveVariables = ["GOOGLE_DRIVE_CLIENT_ID", "GOOGLE_DRIVE_CLIENT_SECRET", "GOOGLE_DRIVE_REFRESH_TOKEN", "GOOGLE_DRIVE_FOLDER_ID"] as const;
  const missingDriveVariables = driveVariables.filter(name => !process.env[name]);
  return {
    drive: { configured: missingDriveVariables.length === 0, missingVariables: missingDriveVariables },
    email: { configured: Boolean(email.resendApiKey && email.emailFrom), source: email.source, sender: email.emailFrom, hasApiKey: Boolean(email.resendApiKey), hasReplyTo: Boolean(email.emailReplyTo) },
    telegram: { configured: Boolean(telegram.botToken && telegram.botUsername), source: telegram.source, botUsername: telegram.botUsername, hasToken: Boolean(telegram.botToken), hasWebhookSecret: Boolean(telegram.webhookSecret), opsGroupChatId: telegram.opsGroupChatId },
  };
}

export async function getPaymentInstructionsConfig(): Promise<PaymentInstructionsConfig & { source: "database" | "environment" | "missing" }> {
  const stored = await readStored("PAYMENT");
  const config = {
    beneficiary: stored.beneficiary || process.env.AN_PAYMENT_BENEFICIARY || "",
    bankName: stored.bankName || process.env.AN_PAYMENT_BANK_NAME || "",
    accountNumber: stored.accountNumber || process.env.AN_PAYMENT_ACCOUNT_NUMBER || "",
    ifsc: stored.ifsc || process.env.AN_PAYMENT_IFSC || "",
    upiId: stored.upiId || process.env.AN_PAYMENT_UPI_ID || "",
  };
  const ready = Boolean(config.beneficiary && config.bankName && config.accountNumber && config.ifsc);
  return { ...config, source: ready ? Object.keys(stored).length ? "database" : "environment" : "missing" };
}

export async function savePaymentInstructionsConfig(config: PaymentInstructionsConfig) {
  await saveStored("PAYMENT", config);
}
