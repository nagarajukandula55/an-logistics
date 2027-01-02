import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireTenantSession } from "@/lib/tenant";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { NewVehicleForm } from "./NewVehicleForm";
import { VehicleRow } from "./VehicleRow";
import { Prisma, VehicleStatus } from "@prisma/client";
import { Pagination, parsePage } from "@/components/ui/Pagination";

const PAGE_SIZE = 25;
export default async function VehiclesPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string; status?: string }> }) {
  const { session, tenantId, isStaff } = await requireTenantSession();
  if (!["ADMIN", "DISPATCHER"].includes(session.user.role)) redirect("/orders");
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 100);
  const status = Object.values(VehicleStatus).includes(params.status as VehicleStatus) ? params.status as VehicleStatus : undefined;
  const where: Prisma.VehicleWhereInput = { ...(isStaff ? {} : { tenantId }), ...(status ? { status } : {}), ...(q ? { OR: [{ registration: { contains: q, mode: "insensitive" } }, { type: { contains: q, mode: "insensitive" } }] } : {}) };
  const total = await prisma.vehicle.count({ where });
  const page = Math.min(parsePage(params.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));

  const vehicles = await prisma.vehicle.findMany({
    where,
    include: { tenant: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
  });
  const tenants = isStaff
    ? await prisma.tenant.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })
    : [];

  return (
    <div>
      <PageHeader eyebrow="Fleet" title="Vehicles" description="Vehicles available for assignment to orders." />
      <form action="/vehicles" className="mb-4 flex flex-wrap items-center gap-2 text-sm"><input name="q" aria-label="Search vehicles" defaultValue={q} placeholder="Registration or type" className="rounded-control border border-border px-3 py-2"/><select name="status" aria-label="Vehicle status" defaultValue={status ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All statuses</option>{Object.values(VehicleStatus).map(item => <option key={item} value={item}>{item.replaceAll("_", " ")}</option>)}</select><button className="rounded-control border border-border px-3 py-2 text-accent">Apply filters</button></form>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          {vehicles.length === 0 ? (
            <EmptyState kind="empty" title={q || status ? "No vehicles match" : "No vehicles yet"} description={q || status ? "Try another search or status." : "Add a vehicle to start dispatching orders."} />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-ink-3">
                      <th className="px-4 py-3 font-medium">Registration</th>
                      {isStaff && <th className="px-4 py-3 font-medium">Tenant</th>}
                      <th className="px-4 py-3 font-medium">Type</th>
                      <th className="px-4 py-3 font-medium">Capacity</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vehicles.map((v) => (
                      <VehicleRow key={v.id} vehicle={v} tenantName={isStaff ? v.tenant?.name ?? "—" : undefined} />
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          <div className="mt-4"><Pagination basePath="/vehicles" page={page} total={total} pageSize={PAGE_SIZE} params={{ q, status }} /></div>
        </div>

        <NewVehicleForm tenants={tenants} />
      </div>
    </div>
  );
}
