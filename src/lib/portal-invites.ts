import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sendEmailWithResult } from "@/lib/email";
import { managedPublicUrl } from "@/lib/managed-notification-utils";

export type PortalInvite = { userId: string; email: string; login: string; password: string };
function escapeHtml(value: string) { return value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] || c); }
export async function preparePortalInvite(tx: Prisma.TransactionClient, customerId: string, email: string): Promise<PortalInvite | null> {
  const customer = await tx.customer.findUniqueOrThrow({ where: { id: customerId } });
  const primary = await tx.user.findUnique({ where: { portalLoginId: customer.logisticsId } });
  if (primary) {
    if (!primary.isActive) throw new Error("The primary portal login is inactive. Restore it before onboarding.");
    return null;
  }
  const normalized = email.trim().toLowerCase();
  const existing = await tx.user.findUnique({ where: { email: normalized } });
  if (existing) {
    if (existing.customerId !== customerId || existing.role !== "CUSTOMER" || !existing.isActive) throw new Error("Contact email belongs to another or inactive login.");
    await tx.user.update({ where: { id: existing.id }, data: { portalLoginId: customer.logisticsId } });
    return null;
  }
  if (!customer.tenantId || !customer.isActive) throw new Error("Activate the client before creating portal access.");
  const password = randomBytes(18).toString("base64url");
  const user = await tx.user.create({ data: { name: customer.name, email: normalized, passwordHash: await bcrypt.hash(password, 12),
    role: "CUSTOMER", tenantId: customer.tenantId, customerId, portalLoginId: customer.logisticsId,
    isBusinessOwner: true, mustChangePassword: true, portalInviteStatus: "PENDING" } });
  return { userId: user.id, email: normalized, login: customer.logisticsId, password };
}

export async function deliverPortalInvite(invite: PortalInvite | null) {
  if (!invite) return "EXISTING";
  const origin = managedPublicUrl();
  let status = "UNCERTAIN";
  try {
    const result = await sendEmailWithResult({ to: invite.email, subject: "Your AN Logistics portal login",
      html: `<p>Your AN Logistics portal account is ready.</p><p>Login ID <strong>${escapeHtml(invite.login)}</strong></p><p>Temporary password <strong>${escapeHtml(invite.password)}</strong></p>${origin ? `<p><a href="${origin}/login">Sign in to AN Logistics</a></p>` : ""}<p>After signing in, you must set a new password before using the portal.</p><p>If you did not expect this account, contact AN Logistics.</p>`,
      idempotencyKey: `portal-invite-${invite.userId}-${createHash("sha256").update(invite.password).digest("hex").slice(0, 16)}` });
    status = result.ok ? "SENT" : /unconfirmed|HTTP 5\d\d/i.test(result.error) ? "UNCERTAIN" : "FAILED";
  } catch { status = "UNCERTAIN"; }
  try {
    await prisma.user.updateMany({ where: { id: invite.userId, mustChangePassword: true }, data: { portalInviteStatus: status,
      ...(status === "SENT" ? { portalInviteSentAt: new Date() } : {}) } });
  } catch { return "UNCERTAIN"; }
  return status;
}
