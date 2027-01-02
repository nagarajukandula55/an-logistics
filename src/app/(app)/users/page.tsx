import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireTenantSession } from "@/lib/tenant";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { UserRow } from "./UserRow";
import { CreateUserForm } from "./CreateUserForm";
import { UserRole, type Prisma } from "@prisma/client";
import { Pagination, parsePage } from "@/components/ui/Pagination";

const PAGE_SIZE = 25;
export default async function UsersPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string; role?: string; state?: string }> }) {
  const { session, tenantId, isStaff } = await requireTenantSession();
  if (session.user.role !== "ADMIN") redirect("/orders");
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 100);
  const role = Object.values(UserRole).includes(params.role as UserRole) ? params.role as UserRole : undefined;
  const state = params.state === "active" || params.state === "inactive" ? params.state : undefined;
  const where: Prisma.UserWhereInput = { ...(isStaff ? {} : { tenantId }), ...(role ? { role } : {}), ...(state ? { isActive: state === "active" } : {}), ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { portalLoginId: { contains: q, mode: "insensitive" } }] } : {}) };
  const total = await prisma.user.count({ where });
  const page = Math.min(parsePage(params.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));

  const users = await prisma.user.findMany({
    where,
    include: { tenant: true, courierAssignments: { select: { courierPartnerId: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
  });
  const tenants = isStaff ? await prisma.tenant.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];
  const couriers = await prisma.courierPartner.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Users"
        description="Accounts that can sign in to AN Logistics. You can authorize only one additional person to view courier cost cards; all other roles use sell-rate cards."
      />

      <CreateUserForm tenants={tenants} />
      <form action="/users" className="my-4 flex flex-wrap items-center gap-2 text-sm"><input name="q" aria-label="Search team" defaultValue={q} placeholder="Name, email or login ID" className="rounded-control border border-border px-3 py-2"/><select name="role" aria-label="User role" defaultValue={role ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All roles</option>{Object.values(UserRole).map(item => <option key={item} value={item}>{item}</option>)}</select><select name="state" aria-label="Account state" defaultValue={state ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All states</option><option value="active">Active</option><option value="inactive">Inactive</option></select><button className="rounded-control border border-border px-3 py-2 text-accent">Apply filters</button></form>

      {users.length === 0 ? (
        <EmptyState kind="empty" title={q || role || state ? "No users match" : "No users yet"} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-ink-3">
                  <th className="px-4 py-3 font-medium">Name</th>
                  {isStaff && <th className="px-4 py-3 font-medium">Tenant</th>}
                  <th className="px-4 py-3 font-medium">Email</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <UserRow
                    key={u.id}
                    user={u}
                    currentUserId={session.user.id}
                    tenantName={isStaff ? u.tenant?.name ?? "—" : undefined}
                    couriers={couriers}
                    assignedCourierIds={u.courierAssignments.map((a) => a.courierPartnerId)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <div className="mt-4"><Pagination basePath="/users" page={page} total={total} pageSize={PAGE_SIZE} params={{ q, role, state }} /></div>
    </div>
  );
}
