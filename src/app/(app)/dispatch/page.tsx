import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Badge, orderStatusTone, orderStatusLabel, fleetStatusTone } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { OrderStatus, type Prisma } from "@prisma/client";
import { requireTenantSession } from "@/lib/tenant";
import { Pagination, parsePage } from "@/components/ui/Pagination";

const PAGE_SIZE = 20;
const ACTIVE_STATUSES: OrderStatus[] = [OrderStatus.ASSIGNED, OrderStatus.PICKED_UP, OrderStatus.IN_TRANSIT, OrderStatus.OUT_FOR_DELIVERY];
export default async function DispatchPage({ searchParams }: { searchParams: Promise<{ q?: string; pendingPage?: string; activePage?: string; activeStatus?: string }> }) {
  const { tenantId, isStaff } = await requireTenantSession();
  const tenantFilter = isStaff ? {} : { tenantId };
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 100);
  const activeStatus = ACTIVE_STATUSES.includes(params.activeStatus as OrderStatus) ? params.activeStatus as OrderStatus : undefined;
  const search: Prisma.OrderWhereInput = q ? { OR: [{ trackingCode: { contains: q, mode: "insensitive" } }, { customer: { name: { contains: q, mode: "insensitive" } } }] } : {};
  const pendingWhere: Prisma.OrderWhereInput = { ...tenantFilter, ...search, status: OrderStatus.CREATED };
  const activeWhere: Prisma.OrderWhereInput = { ...tenantFilter, ...search, status: activeStatus ?? { in: ACTIVE_STATUSES } };
  const [pendingTotal, activeTotal] = await Promise.all([prisma.order.count({ where: pendingWhere }), prisma.order.count({ where: activeWhere })]);
  const pendingPage = Math.min(parsePage(params.pendingPage), Math.max(1, Math.ceil(pendingTotal / PAGE_SIZE)));
  const activePage = Math.min(parsePage(params.activePage), Math.max(1, Math.ceil(activeTotal / PAGE_SIZE)));

  const [pendingOrders, activeOrders, drivers, vehicles] = await Promise.all([
    prisma.order.findMany({ where: pendingWhere, include: { customer: true, tenant: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], skip: (pendingPage - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.order.findMany({ where: activeWhere, include: { customer: true, driver: { include: { user: true } }, vehicle: true, tenant: true }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], skip: (activePage - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.driver.findMany({ where: tenantFilter, include: { user: true, vehicle: true, tenant: true }, orderBy: [{ status: "asc" }, { id: "asc" }], take: 10 }),
    prisma.vehicle.findMany({ where: tenantFilter, include: { tenant: true }, orderBy: [{ status: "asc" }, { id: "asc" }], take: 10 }),
  ]);

  return (
    <div>
      <PageHeader eyebrow="Operations" title="Dispatch" description="Assign drivers and vehicles to waiting orders." />
      <form action="/dispatch" className="mb-4 flex flex-wrap items-center gap-2 text-sm"><input name="q" aria-label="Search dispatch shipments" defaultValue={q} placeholder="Tracking code or customer" className="min-w-56 rounded-control border border-border px-3 py-2"/><select name="activeStatus" aria-label="In progress status" defaultValue={activeStatus ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All in progress</option>{ACTIVE_STATUSES.map(status => <option key={status} value={status}>{orderStatusLabel(status)}</option>)}</select><button className="rounded-control border border-border px-3 py-2 text-accent">Apply filters</button></form>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Card id="pending">
            <CardHeader><h2 className="h-section">Awaiting dispatch ({pendingTotal})</h2></CardHeader>
            <CardBody>{pendingOrders.length === 0 ? <EmptyState kind="empty" title={q ? "No matching orders" : "Nothing to dispatch"} description={q ? "Try another tracking code or customer name." : "All new orders have been assigned."} /> : <ul className="flex flex-col divide-y divide-border">{pendingOrders.map((o) => <li key={o.id} className="flex items-center justify-between gap-3 py-3"><div><Link href={`/orders/${o.id}`} className="font-medium tabular text-accent">{o.trackingCode}</Link><p className="text-sm text-ink-2">{o.customer.name}{isStaff && <span className="text-ink-3"> · {o.tenant?.name ?? "—"}</span>}</p><p className="max-w-md truncate text-xs text-ink-3">{o.pickupAddress} → {o.deliveryAddress}</p></div><Link href={`/orders/${o.id}`} className="whitespace-nowrap text-sm font-medium text-accent">Assign →</Link></li>)}</ul>}</CardBody>
          </Card>
          <Pagination basePath="/dispatch" pageParam="pendingPage" page={pendingPage} total={pendingTotal} pageSize={PAGE_SIZE} params={{ q, activeStatus, activePage: params.activePage }} anchor="pending" />
          <Card>
            <CardHeader><h2 className="h-section">In progress ({activeTotal})</h2></CardHeader>
            <CardBody>{activeOrders.length === 0 ? <EmptyState kind="empty" title={q || activeStatus ? "No matching shipments" : "No active shipments"} description={q || activeStatus ? "Try another search or status." : "Assigned or in-transit shipments will appear here."} /> : <ul className="flex flex-col divide-y divide-border">{activeOrders.map((o) => <li key={o.id} className="flex items-center justify-between gap-3 py-3"><div><Link href={`/orders/${o.id}`} className="font-medium tabular text-accent">{o.trackingCode}</Link><p className="text-sm text-ink-2">{o.driver?.user.name ?? "Unassigned"} {o.vehicle ? `· ${o.vehicle.registration}` : ""}{isStaff && <span className="text-ink-3"> · {o.tenant?.name ?? "—"}</span>}</p></div><Badge tone={orderStatusTone(o.status)}>{orderStatusLabel(o.status)}</Badge></li>)}</ul>}</CardBody>
          </Card>
          <Pagination basePath="/dispatch" pageParam="activePage" page={activePage} total={activeTotal} pageSize={PAGE_SIZE} params={{ q, activeStatus, pendingPage: params.pendingPage }} />
        </div>
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader><h2 className="h-section">Drivers</h2><Link href="/drivers" className="text-sm text-accent">View all →</Link></CardHeader>
            <CardBody>{drivers.length === 0 ? <EmptyState kind="empty" title="No drivers available" description="Add drivers from the Drivers page before assigning shipments." /> : <ul className="flex flex-col divide-y divide-border">{drivers.map((d) => <li key={d.id} className="flex items-center justify-between gap-2 py-2.5"><div><p className="text-sm text-ink">{d.user.name}</p><p className="text-xs text-ink-3">{d.vehicle?.registration ?? "No vehicle"}{isStaff && ` · ${d.tenant?.name ?? "—"}`}</p></div><Badge tone={fleetStatusTone(d.status)}>{d.status.replace("_", " ")}</Badge></li>)}</ul>}</CardBody>
          </Card>
          <Card>
            <CardHeader><h2 className="h-section">Vehicles</h2><Link href="/vehicles" className="text-sm text-accent">View all →</Link></CardHeader>
            <CardBody>{vehicles.length === 0 ? <EmptyState kind="empty" title="No vehicles available" description="Add vehicles from the Vehicles page before assigning shipments." /> : <ul className="flex flex-col divide-y divide-border">{vehicles.map((v) => <li key={v.id} className="flex items-center justify-between gap-2 py-2.5"><div><p className="text-sm text-ink">{v.registration}</p><p className="text-xs text-ink-3">{v.type}{isStaff && ` · ${v.tenant?.name ?? "—"}`}</p></div><Badge tone={fleetStatusTone(v.status)}>{v.status.replace("_", " ")}</Badge></li>)}</ul>}</CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
