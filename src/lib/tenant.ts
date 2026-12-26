import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

// Every operational resource (orders, fleet, users, customers) belongs to a
// tenant. ADMIN/DISPATCHER/DRIVER/WAREHOUSE users are provisioned under
// exactly one tenant (see Tenant model doc comment in schema.prisma) and
// should only ever see that tenant's data — CourierPartner data is the one
// exception, since it's a shared routable-provider pool, not tenant-scoped.
//
// The one deliberate exception to strict single-tenant scoping: a user whose
// own tenant is INTERNAL (AN Group staff) is treated as staff and can see
// and manage every tenant's data from one login. A user whose tenant is
// CLIENT (or MARKETPLACE) keeps the exact single-tenant-only behavior —
// that isolation boundary must never be weakened, since it's what keeps a
// real external client's data private to them.
export async function requireTenantSession() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  // A self-service portal account (role=CUSTOMER, see
  // src/lib/customer-session.ts) is provisioned under the shared MARKETPLACE
  // tenant just like anonymous /book bookings — if it fell through to the
  // ordinary tenantId check below, it would satisfy it and see every other
  // customer's orders under that same shared tenant, not just its own. Every
  // staff/ops page (orders, dispatch, fleet, …) is gated by this function,
  // so rejecting the role here once closes that off everywhere at once.
  if (session.user.role === "CUSTOMER") redirect("/portal");
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { isActive: true, mustChangePassword: true, role: true, tenantId: true, tenant: { select: { type: true } } },
  });
  if (!user?.isActive || user.role !== session.user.role || user.tenantId !== session.user.tenantId || user.tenant?.type !== session.user.tenantType) {
    throw new Error("Your account has changed. Sign out and sign in again.");
  }
  if (user.mustChangePassword) redirect("/change-password");
  if (!session.user.tenantId) {
    throw new Error("This account is not assigned to a tenant yet — contact an administrator.");
  }
  const isStaff = session.user.tenantType === "INTERNAL";
  return { session, tenantId: session.user.tenantId, isStaff };
}
