import { requireTenantSession } from "@/lib/tenant";
import { canManageClientOperations } from "@/lib/managed-roles";

export async function requireManagedOperations() {
  const context = await requireTenantSession();
  if (!context.isStaff || !canManageClientOperations(context.session.user.role)) throw new Error("Internal operations access required.");
  return context;
}
