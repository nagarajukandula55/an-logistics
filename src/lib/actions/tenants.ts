"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { TenantStatus, TenantType } from "@prisma/client";

export type ActionState = { ok: boolean; error?: string };

async function requireAdmin() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") {
    throw new Error("Only admins can manage tenants");
  }
  return session;
}

const createTenantSchema = z.object({
  slug: z
    .string()
    .min(1, "Slug is required")
    .regex(/^[a-z0-9-]+$/, "Slug may only contain lowercase letters, numbers, and hyphens"),
  name: z.string().min(1, "Name is required"),
  type: z.nativeEnum(TenantType),
  billingEmail: z.string().email().optional().or(z.literal("")),
});

export async function createTenantAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();

  const parsed = createTenantSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const data = parsed.data;

  try {
    await prisma.tenant.create({
      data: {
        slug: data.slug,
        name: data.name,
        type: data.type,
        status: TenantStatus.ONBOARDING,
        billingEmail: data.billingEmail || null,
      },
    });
  } catch {
    return { ok: false, error: "A tenant with that slug already exists" };
  }

  revalidatePath("/tenants");
  return { ok: true };
}

const updateTenantStatusSchema = z.object({
  tenantId: z.string().min(1),
  status: z.nativeEnum(TenantStatus),
});

export async function updateTenantStatusAction(formData: FormData) {
  await requireAdmin();

  const parsed = updateTenantStatusSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");

  await prisma.tenant.update({ where: { id: parsed.data.tenantId }, data: { status: parsed.data.status } });
  revalidatePath(`/tenants/${parsed.data.tenantId}`);
  revalidatePath("/tenants");
}

// TenantApiKey stores only a hash — the full key is shown once, at
// creation time, and never again. Prefix (unmasked) lets an admin
// recognize which key is which afterward without exposing the secret.
export type CreateApiKeyState = { ok: boolean; error?: string; plaintextKey?: string };

const createApiKeySchema = z.object({
  tenantId: z.string().min(1),
  label: z.string().min(1, "Label is required"),
});

export async function createTenantApiKeyAction(
  _prev: CreateApiKeyState,
  formData: FormData
): Promise<CreateApiKeyState> {
  await requireAdmin();

  const parsed = createApiKeySchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { tenantId, label } = parsed.data;

  const secret = crypto.randomBytes(24).toString("base64url");
  const keyPrefix = secret.slice(0, 8);
  const plaintextKey = `anl_${secret}`;
  const keyHash = crypto.createHash("sha256").update(plaintextKey).digest("hex");

  await prisma.tenantApiKey.create({
    data: {
      tenantId,
      label,
      keyPrefix,
      keyHash,
      scopes: ["orders:create", "orders:read", "rates:read"],
    },
  });

  revalidatePath(`/tenants/${tenantId}`);
  return { ok: true, plaintextKey };
}

// Tenant.webhookUrl / Tenant.webhookSecret drive notifyTenantOnStatusChange
// (src/lib/webhooks.ts), which pushes order status changes to the tenant's
// receiver. The secret is generated here (never entered by hand) and shown
// once, the same generate-once-show-plaintext pattern as the API key above —
// the admin must copy it into the receiving system's env immediately.
export type SaveWebhookState = { ok: boolean; error?: string; plaintextSecret?: string };

const saveWebhookSchema = z.object({
  tenantId: z.string().min(1),
  webhookUrl: z
    .string()
    .trim()
    .refine((v) => v === "" || /^https:\/\/.+/i.test(v), "Webhook URL must be a valid https:// URL")
    .optional()
    .or(z.literal("")),
  regenerateSecret: z.string().optional(),
});

export async function saveTenantWebhookAction(
  _prev: SaveWebhookState,
  formData: FormData
): Promise<SaveWebhookState> {
  await requireAdmin();

  const parsed = saveWebhookSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { tenantId, webhookUrl, regenerateSecret } = parsed.data;

  let plaintextSecret: string | undefined;
  const data: { webhookUrl?: string | null; webhookSecret?: string } = {
    webhookUrl: webhookUrl ? webhookUrl : null,
  };

  if (regenerateSecret === "true") {
    plaintextSecret = crypto.randomBytes(32).toString("base64url");
    data.webhookSecret = plaintextSecret;
  }

  await prisma.tenant.update({ where: { id: tenantId }, data });

  revalidatePath(`/tenants/${tenantId}`);
  return { ok: true, plaintextSecret };
}

// Tenant.telegramEnabled gates whether notifyTenantOnStatusChange (see
// webhooks.ts) actually sends to the connected group — toggling off here
// pauses notifications without un-linking the group, so re-enabling later
// doesn't require the admin to regenerate/re-send the connect link.
const toggleTelegramSchema = z.object({
  tenantId: z.string().min(1),
  enabled: z.string().transform((v) => v === "true"),
});

export async function toggleTenantTelegramAction(formData: FormData) {
  await requireAdmin();
  const parsed = toggleTelegramSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");

  await prisma.tenant.update({
    where: { id: parsed.data.tenantId },
    data: { telegramEnabled: parsed.data.enabled },
  });
  revalidatePath(`/tenants/${parsed.data.tenantId}`);
}

export async function unlinkTenantTelegramAction(formData: FormData) {
  await requireAdmin();
  const tenantId = String(formData.get("tenantId") ?? "");
  if (!tenantId) throw new Error("Missing tenant id");

  await prisma.tenant.update({
    where: { id: tenantId },
    data: { telegramGroupChatId: null, telegramGroupTitle: null, telegramEnabled: false },
  });
  revalidatePath(`/tenants/${tenantId}`);
}

const savePickupDetailsSchema = z.object({
  tenantId: z.string().min(1),
  pickupAddress: z.string().trim().optional().or(z.literal("")),
  pickupPincode: z.string().trim().optional().or(z.literal("")),
  pickupContactName: z.string().trim().optional().or(z.literal("")),
  pickupContactPhone: z.string().trim().optional().or(z.literal("")),
});

export type SavePickupDetailsState = { ok: boolean; error?: string };

// Feeds GET /api/v1/tenant -- the calling app (e.g. angroup) reads this
// tenant's own pickup point from there instead of duplicating it in its own
// env vars, so it's edited in exactly one place.
export async function saveTenantPickupDetailsAction(
  _prev: SavePickupDetailsState,
  formData: FormData
): Promise<SavePickupDetailsState> {
  await requireAdmin();

  const parsed = savePickupDetailsSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { tenantId, pickupAddress, pickupPincode, pickupContactName, pickupContactPhone } = parsed.data;

  await prisma.tenant.update({
    where: { id: tenantId },
    data: {
      pickupAddress: pickupAddress || null,
      pickupPincode: pickupPincode || null,
      pickupContactName: pickupContactName || null,
      pickupContactPhone: pickupContactPhone || null,
    },
  });

  revalidatePath(`/tenants/${tenantId}`);
  return { ok: true };
}

const revokeApiKeySchema = z.object({ apiKeyId: z.string().min(1), tenantId: z.string().min(1) });

export async function revokeTenantApiKeyAction(formData: FormData) {
  await requireAdmin();

  const parsed = revokeApiKeySchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");

  await prisma.tenantApiKey.update({
    where: { id: parsed.data.apiKeyId },
    data: { revokedAt: new Date() },
  });
  revalidatePath(`/tenants/${parsed.data.tenantId}`);
}


const updateTenantDetailsSchema = z.object({
  tenantId: z.string().min(1),
  name: z.string().trim().min(1, "Name is required"),
  slug: z.string().trim().regex(/^[a-z0-9-]+$/, "Slug may only contain lowercase letters, numbers, and hyphens"),
  type: z.nativeEnum(TenantType),
  billingEmail: z.string().email().optional().or(z.literal("")),
});

export async function updateTenantDetailsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = updateTenantDetailsSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const { tenantId, name, slug, type, billingEmail } = parsed.data;
  try {
    await prisma.tenant.update({ where: { id: tenantId }, data: { name, slug, type, billingEmail: billingEmail || null } });
  } catch {
    return { ok: false, error: "Could not save tenant details. The slug may already be in use." };
  }
  revalidatePath("/tenants");
  revalidatePath(`/tenants/${tenantId}`);
  return { ok: true };
}

export async function deleteTenantAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const tenantId = String(formData.get("tenantId") ?? "");
  if (!tenantId) return { ok: false, error: "Missing tenant id" };
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    include: { courierPartner: { select: { id: true } }, _count: { select: { orders: true, users: true, apiKeys: true, vehicles: true, drivers: true, warehouses: true, customers: true, invoices: true, settlements: true, sellRateCards: true, sellPricingStrategies: true, courierNelAssignments: true, courierRevenueMonths: true } } },
  });
  if (!tenant) return { ok: false, error: "Tenant not found" };
  if (tenant.type === "INTERNAL" || tenant.type === "MARKETPLACE") return { ok: false, error: "Internal and marketplace tenants cannot be deleted; suspend them instead." };
  if (tenant.courierPartner || Object.values(tenant._count).some((count) => count > 0)) return { ok: false, error: "This tenant has linked records. Suspend it instead of deleting it." };
  try {
    await prisma.tenant.delete({ where: { id: tenantId } });
  } catch {
    return { ok: false, error: "This tenant has linked records. Suspend it instead of deleting it." };
  }
  revalidatePath("/tenants");
  return { ok: true };
}


const walletTopUpSchema = z.object({
  customerId: z.string().min(1),
  amount: z.coerce.number().positive("Top-up amount must be greater than zero").max(10000000, "Top-up amount is too large"),
  note: z.string().trim().min(3, "Add a short audit note").max(300),
});

export type WalletTopUpState = { ok: boolean; error?: string; message?: string };

export async function topUpCustomerWalletAction(_prev: WalletTopUpState, formData: FormData): Promise<WalletTopUpState> {
  await requireAdmin();
  const parsed = walletTopUpSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid top-up" };
  const { customerId, amount, note } = parsed.data;
  try {
    await prisma.$transaction(async (tx) => {
      const wallet = await tx.wallet.upsert({ where: { customerId }, create: { customerId }, update: {} });
      const balanceAfter = Math.round((wallet.balance + amount) * 100) / 100;
      await tx.wallet.update({ where: { id: wallet.id }, data: { balance: balanceAfter } });
      await tx.walletTransaction.create({ data: { walletId: wallet.id, type: "CREDIT", amount, balanceAfter, note: "Admin top-up: " + note } });
    });
  } catch {
    return { ok: false, error: "Could not top up this customer wallet" };
  }
  revalidatePath("/tenants/" + String(formData.get("tenantId") ?? ""));
  revalidatePath("/billing/invoices");
  return { ok: true, message: "Wallet credited by ₹" + amount.toFixed(2) + "." };
}
