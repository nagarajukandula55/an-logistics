import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireTenantSession } from "@/lib/tenant";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { NewDriverForm } from "./NewDriverForm";
import { DriverRow } from "./DriverRow";
import { DriverStatus, Prisma } from "@prisma/client";
import { Pagination, parsePage } from "@/components/ui/Pagination";

const PAGE_SIZE = 25;
export default async function DriversPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string; status?: string }> }) {
  const { session, tenantId, isStaff } = await requireTenantSession();
  if (!["ADMIN", "DISPATCHER"].includes(session.user.role)) redirect("/orders");
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 100);
  const status = Object.values(DriverStatus).includes(params.status as DriverStatus) ? params.status as DriverStatus : undefined;
  const where: Prisma.DriverWhereInput = { ...(isStaff ? {} : { tenantId }), ...(status ? { status } : {}), ...(q ? { OR: [{ user: { name: { contains: q, mode: "insensitive" } } }, { phone: { contains: q } }, { licenseNo: { contains: q, mode: "insensitive" } }] } : {}) };
  const total = await prisma.driver.count({ where });
  const page = Math.min(parsePage(params.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));

  const drivers = await prisma.driver.findMany({
    where,
    include: { user: true, vehicle: true, tenant: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
  });
  const tenants = isStaff
    ? await prisma.tenant.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })
    : [];

  return (
    <div>
      <PageHeader eyebrow="Fleet" title="Drivers" description="Driver accounts used for dispatch and login." />
      <form action="/drivers" className="mb-4 flex flex-wrap items-center gap-2 text-sm"><input name="q" aria-label="Search drivers" defaultValue={q} placeholder="Name, phone or license" className="rounded-control border border-border px-3 py-2"/><select name="status" aria-label="Driver status" defaultValue={status ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All statuses</option>{Object.values(DriverStatus).map(item => <option key={item} value={item}>{item.replaceAll("_", " ")}</option>)}</select><button className="rounded-control border border-border px-3 py-2 text-accent">Apply filters</button></form>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          {drivers.length === 0 ? (
            <EmptyState kind="empty" title={q || status ? "No drivers match" : "No drivers yet"} description={q || status ? "Try another search or status." : "Add a driver to start dispatching orders."} />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-ink-3">
                      <th className="px-4 py-3 font-medium">Name</th>
                      {isStaff && <th className="px-4 py-3 font-medium">Tenant</th>}
                      <th className="px-4 py-3 font-medium">Phone</th>
                      <th className="px-4 py-3 font-medium">License</th>
                      <th className="px-4 py-3 font-medium">Vehicle</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {drivers.map((d) => (
                      <DriverRow key={d.id} driver={d} tenantName={isStaff ? d.tenant?.name ?? "—" : undefined} />
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          <div className="mt-4"><Pagination basePath="/drivers" page={page} total={total} pageSize={PAGE_SIZE} params={{ q, status }} /></div>
        </div>

        <NewDriverForm tenants={tenants} />
      </div>
    </div>
  );
}
