import { requireTenantSession } from "@/lib/tenant";

export function isAccountingReviewer(userId: string, internal: boolean) {
  const ids = (process.env.AN_ACCOUNTING_REVIEWER_IDS ?? "").split(",").map(id => id.trim()).filter(Boolean);
  return internal && ids.includes(userId);
}

export async function requireAccountingReviewer() {
  const context = await requireTenantSession();
  if (!isAccountingReviewer(context.session.user.id, context.isStaff)) throw new Error("Only a designated accounting reviewer can change e-invoice requirements.");
  return context;
}
