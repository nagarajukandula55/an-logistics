import { requireTenantSession } from "@/lib/tenant";
import { redirect } from "next/navigation";

export async function requireOnboardingAdmin() {
  const context = await requireTenantSession();
  if (!context.isStaff || context.session.user.role !== "ADMIN") throw new Error("Only an internal administrator can manage onboarding.");
  return context;
}

export async function requireOnboardingAdminPage() {
  const context = await requireTenantSession();
  if (!context.isStaff || context.session.user.role !== "ADMIN") redirect("/orders");
  return context;
}

