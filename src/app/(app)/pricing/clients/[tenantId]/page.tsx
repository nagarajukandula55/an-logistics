import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { TenantType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenantSession } from "@/lib/tenant";
import { PageHeader } from "@/components/ui/PageHeader";
import { CardBody } from "@/components/ui/Card";
import { Pagination, parsePage } from "@/components/ui/Pagination";
import { SellRateCardsPanel } from "../../SellRateCardsPanel";

const PAGE_SIZE = 10;

export default async function ClientRateCardsPage({ params, searchParams }: {
  params: Promise<{ tenantId: string }>;
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const { session } = await requireTenantSession();
  if (session.user.role !== "ADMIN") redirect("/orders");
  const { tenantId } = await params;
  const query = await searchParams;
  const q = query.q?.trim().slice(0, 100);
  const tenant = await prisma.tenant.findFirst({
    where: { id: tenantId, type: TenantType.CLIENT },
    select: { id: true, name: true, sellRateCards: { where: { audience: "CLIENT", customerId: null }, include: { slabs: true }, orderBy: { effectiveFrom: "desc" } } },
  });
  if (!tenant) notFound();
  const where = { tenantId, ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}) };
  const total = await prisma.customer.count({ where });
  const page = Math.min(parsePage(query.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const [customers, couriers] = await Promise.all([
    prisma.customer.findMany({ where, include: { sellRateCards: { where: { audience: "CLIENT" }, include: { slabs: true }, orderBy: { effectiveFrom: "desc" } } }, orderBy: [{ name: "asc" }, { id: "asc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.courierPartner.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  return <div className="flex flex-col gap-6">
    <PageHeader eyebrow="Pricing" title={tenant.name} description="Tenant fallback rates and searchable customer agreements." actions={<Link href="/pricing#customer-rates" className="text-sm text-accent">← All pricing</Link>} />
    <section className="rounded-card border border-border bg-surface"><div className="border-b border-border px-6 py-4"><h2 className="h-section">Tenant fallback rate</h2><p className="text-sm text-ink-2">A signed customer agreement takes priority.</p></div><CardBody><SellRateCardsPanel audience="CLIENT" tenantId={tenant.id} cards={tenant.sellRateCards} couriers={couriers} showCourierSelector canEdit /></CardBody></section>
    <section className="space-y-4"><div><h2 className="h-section">Customer rate cards</h2><p className="text-sm text-ink-2">{total} matching customers</p></div><form action={`/pricing/clients/${tenant.id}`} className="flex flex-wrap gap-2"><input name="q" aria-label="Search customers" defaultValue={q} placeholder="Customer name" className="rounded-control border border-border px-3 py-2 text-sm" /><button className="rounded-control border border-border px-3 py-2 text-sm text-accent">Search</button></form>
      {customers.length === 0 ? <p className="text-sm text-ink-3">No customers match this search.</p> : customers.map((customer) => <details key={customer.id} className="rounded-card border border-border bg-surface"><summary className="cursor-pointer px-5 py-4 font-medium text-ink">{customer.name} <span className="text-sm font-normal text-ink-3">· {customer.sellRateCards.length} rate cards</span></summary><div className="border-t border-border p-5"><SellRateCardsPanel audience="CLIENT" tenantId={tenant.id} customerId={customer.id} cards={customer.sellRateCards} couriers={couriers} showCourierSelector canEdit /></div></details>)}
      <Pagination basePath={`/pricing/clients/${tenant.id}`} page={page} total={total} pageSize={PAGE_SIZE} params={{ q }} />
    </section>
  </div>;
}
