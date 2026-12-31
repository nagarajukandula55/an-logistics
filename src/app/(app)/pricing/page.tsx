import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { SellRateCardAudience, TenantType } from "@prisma/client";
import { SellRateCardsPanel } from "./SellRateCardsPanel";
import { RateScheduleViewer } from "./RateScheduleViewer";
import { RoutePricingCalculator } from "./RoutePricingCalculator";
import { requireTenantSession } from "@/lib/tenant";
import { Pagination, parsePage } from "@/components/ui/Pagination";

const PAGE_SIZE = 10;

// What we charge (SellRateCard), as distinct from /couriers' RateCard (what
// a courier charges us). One default price list applies to ordinary/
// normal-user bookings (the public marketplace flow); each commercial
// CLIENT tenant can optionally have its own negotiated one, which takes
// priority for that tenant's orders (see src/lib/sell-pricing.ts).
export default async function PricingPage({ searchParams }: { searchParams: Promise<{ q?: string; courierPage?: string; clientPage?: string }> }) {
  const { session } = await requireTenantSession();
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 100);
  const canViewPricing = session.user.role === "ADMIN" || session.user.role === "STAFF" || session.user.role === "COLLABORATOR";
  if (!canViewPricing) return <p className="text-sm text-ink-2">Pricing is available to administrators, staff, and collaborators.</p>;
  const assignedCourierIds = session.user.role === "STAFF" || session.user.role === "COLLABORATOR"
    ? (await prisma.userCourierAssignment.findMany({ where: { userId: session.user.id }, select: { courierPartnerId: true } })).map((a) => a.courierPartnerId)
    : [];
  const visibleSellAudiences: SellRateCardAudience[] = session.user.role === "ADMIN"
    ? [SellRateCardAudience.DEFAULT, SellRateCardAudience.STAFF, SellRateCardAudience.COLLABORATOR]
    : [session.user.role as SellRateCardAudience];
  const courierWhere = { ...(session.user.role === "ADMIN" ? {} : { id: { in: assignedCourierIds } }), ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}) };
  const clientWhere = { type: TenantType.CLIENT, ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}) };
  const [courierTotal, clientTotal] = await Promise.all([prisma.courierPartner.count({ where: courierWhere }), session.user.role === "ADMIN" ? prisma.tenant.count({ where: clientWhere }) : 0]);
  const courierPage = Math.min(parsePage(params.courierPage), Math.max(1, Math.ceil(courierTotal / PAGE_SIZE)));
  const clientPage = Math.min(parsePage(params.clientPage), Math.max(1, Math.ceil(clientTotal / PAGE_SIZE)));
  const [defaultCards, staffCards, collaboratorCards, clientTenants, couriers] = await Promise.all([
    prisma.sellRateCard.findMany({
      where: { audience: "DEFAULT", tenantId: null, customerId: null, courierPartnerId: null },
      include: { slabs: true },
      orderBy: { effectiveFrom: "desc" },
    }),
    prisma.sellRateCard.findMany({ where: { audience: "STAFF", tenantId: null, customerId: null, courierPartnerId: null }, include: { slabs: true }, orderBy: { effectiveFrom: "desc" } }),
    prisma.sellRateCard.findMany({ where: { audience: "COLLABORATOR", tenantId: null, customerId: null, courierPartnerId: null }, include: { slabs: true }, orderBy: { effectiveFrom: "desc" } }),
    prisma.tenant.findMany({
      where: clientWhere,
      include: { sellRateCards: { where: { audience: "CLIENT", customerId: null }, include: { slabs: true }, orderBy: { effectiveFrom: "desc" } }, customers: { include: { sellRateCards: { where: { audience: "CLIENT" }, include: { slabs: true }, orderBy: { effectiveFrom: "desc" } } }, orderBy: { name: "asc" } } },
      orderBy: { name: "asc" },
      skip: (clientPage - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.courierPartner.findMany({
      where: courierWhere,
      include: {
        sellRateCards: {
          where: { tenantId: null, customerId: null, audience: { in: visibleSellAudiences } },
          include: { slabs: true },
          orderBy: { effectiveFrom: "desc" },
        },
        costRateMatrices: session.user.role === "ADMIN"
          ? { where: { isActive: true }, include: { rows: { where: { isActive: true } } }, orderBy: { effectiveFrom: "desc" } }
          : { where: { id: "__none__" }, include: { rows: true } },
      },
      orderBy: { name: "asc" },
      skip: (courierPage - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Pricing"
        title="Pricing"
        description="Quote an individual walk-in by route and parcel weight, then manage the sell rate cards used for bookings and agreements."
        actions={<div className="flex flex-wrap gap-2"><Link href="/pricing/strategy" className="rounded-control border border-border bg-surface px-3.5 py-2 text-sm font-medium text-ink hover:bg-surface-2">Rate strategy</Link><Link href="/couriers" className="rounded-control border border-border bg-surface px-3.5 py-2 text-sm font-medium text-ink hover:bg-surface-2">Courier cost cards</Link><Link href="/onboarding" className="rounded-control bg-accent px-3.5 py-2 text-sm font-medium text-white hover:bg-accent-hover">Customer onboarding</Link></div>}
      />
      <form action="/pricing" className="flex flex-wrap gap-2"><input name="q" aria-label="Search pricing lists" defaultValue={q} placeholder="Courier or client tenant" className="rounded-control border border-border px-3 py-2 text-sm"/><button className="rounded-control border border-border px-3 py-2 text-sm text-accent">Search</button></form>

      <nav aria-label="Pricing sections" className="flex flex-wrap gap-2 text-sm"><a href="#route-pricing" className="rounded-control border border-border bg-surface px-3 py-2 text-accent">Walk-in quote</a><a href="#courier-sell-rates" className="rounded-control border border-border bg-surface px-3 py-2 text-accent">Courier sell rates</a>{session.user.role === "ADMIN" && <a href="#customer-rates" className="rounded-control border border-border bg-surface px-3 py-2 text-accent">Customer agreements</a>}</nav>

      <Card id="route-pricing"><CardHeader><h2 className="h-section">1. Walk-in individual quote</h2><p className="text-sm text-ink-2">Uses the imported DTDC Priority Dox or Non-dox workbook rows. Discount approval is available to administrators.</p></CardHeader><CardBody><RoutePricingCalculator canDiscount={session.user.role === "ADMIN"} /></CardBody></Card>

      <div className="rounded-card border border-accent/20 bg-accent-soft px-5 py-4 text-sm text-ink-2"><strong className="text-ink">Rate priority:</strong> A signed customer agreement sets the booking price. Otherwise, a customer or tenant card takes priority over the general sell card. Courier cost schedules are internal references and do not set the booking price.</div>

      {session.user.role === "ADMIN" && <details className="rounded-card border border-border bg-surface"><summary className="cursor-pointer px-5 py-4 font-semibold text-ink">Advanced: manage the general fallback rate card</summary><Card>
        <CardHeader>
          <h2 className="h-section">General sell rate</h2>
          <p className="text-xs text-ink-3">Fallback for bookings without a more specific customer or courier card.</p>
        </CardHeader>
        <CardBody>
          <SellRateCardsPanel audience="DEFAULT" cards={defaultCards} canEdit={session.user.role === "ADMIN"} />
        </CardBody>
      </Card></details>}

      <Card id="courier-sell-rates">
        <CardHeader>
          <h2 className="h-section">2. Courier sell rates</h2>
          <p className="text-xs text-ink-3">The published cards determine selling prices. Open a courier to view its cards.</p>
        </CardHeader>
        <CardBody>
          {couriers.length === 0 ? <p className="text-sm text-ink-3">No courier assignments are available for this login.</p> : (
            <div className="flex flex-col gap-6">
              {couriers.map((courier) => {
                const cardsFor = (audience: "DEFAULT" | "STAFF" | "COLLABORATOR") => courier.sellRateCards.filter((card) => card.audience === audience);
                return <details key={courier.id} className="rounded-card border border-border p-4">
                  <summary className="cursor-pointer font-semibold text-ink">{courier.name} <span className="ml-2 text-xs font-normal text-ink-3">· {courier.sellRateCards.length} sell cards</span></summary>
                  <div className="mt-5 space-y-5 border-t border-border pt-4">
                    {session.user.role === "ADMIN" && <div><h3 className="mb-2 text-sm font-semibold text-ink">Default customer price</h3><SellRateCardsPanel audience="DEFAULT" courierPartnerId={courier.id} cards={cardsFor("DEFAULT")} canEdit /></div>}
                    {(session.user.role === "ADMIN" || session.user.role === "STAFF") && <div><h3 className="mb-2 text-sm font-semibold text-ink">Staff sell price</h3><SellRateCardsPanel audience="STAFF" courierPartnerId={courier.id} cards={cardsFor("STAFF")} canEdit={session.user.role === "ADMIN"} /></div>}
                    {(session.user.role === "ADMIN" || session.user.role === "COLLABORATOR") && <div><h3 className="mb-2 text-sm font-semibold text-ink">Collaborator sell price</h3><SellRateCardsPanel audience="COLLABORATOR" courierPartnerId={courier.id} cards={cardsFor("COLLABORATOR")} canEdit={session.user.role === "ADMIN"} /></div>}
                    {session.user.role === "ADMIN" && courier.costRateMatrices.length > 0 && <details className="rounded-control border border-border p-3"><summary className="cursor-pointer text-sm font-semibold text-ink">Cost-based reference schedules</summary><div className="mt-3"><RateScheduleViewer matrices={courier.costRateMatrices} /></div></details>}
                  </div>
                </details>;
              })}
            </div>
          )}
        </CardBody>
      </Card>
      <Pagination basePath="/pricing" page={courierPage} total={courierTotal} pageSize={PAGE_SIZE} pageParam="courierPage" params={{ q, clientPage: String(clientPage) }}/>

      {session.user.role === "ADMIN" && <details className="rounded-card border border-border bg-surface"><summary className="cursor-pointer px-5 py-4 font-semibold text-ink">Advanced: staff and collaborator price lists</summary><div className="grid gap-6 p-4 lg:grid-cols-2">
        <Card><CardHeader><h2 className="h-section">Staff price list</h2><p className="text-xs text-ink-3">Applied when a staff login books without a client-specific rate.</p></CardHeader><CardBody><SellRateCardsPanel audience="STAFF" cards={staffCards} canEdit /></CardBody></Card>
        <Card><CardHeader><h2 className="h-section">Collaborator price list</h2><p className="text-xs text-ink-3">Applied when a collaborator login books without a client-specific rate.</p></CardHeader><CardBody><SellRateCardsPanel audience="COLLABORATOR" cards={collaboratorCards} canEdit /></CardBody></Card>
      </div></details>}

      {session.user.role === "ADMIN" && <h2 id="customer-rates" className="h-section">3. Customer and tenant agreements</h2>}
      {session.user.role === "ADMIN" && clientTenants.map((tenant) => (
        <details key={tenant.id} className="rounded-card border border-border bg-surface shadow-card">
          <summary className="cursor-pointer px-6 py-5 font-semibold text-ink">{tenant.name} <span className="ml-2 text-xs font-normal text-ink-3">· {tenant.customers.length} customers</span></summary>
          <div className="border-t border-border px-6 pt-4 text-xs text-ink-3">Tenant fallback rate. A signed customer agreement takes priority.</div>
          <CardBody>
            <SellRateCardsPanel audience="CLIENT" tenantId={tenant.id} cards={tenant.sellRateCards} couriers={couriers} showCourierSelector canEdit />
            {tenant.customers.map((customer) => <details key={customer.id} className="mt-5 rounded-control border border-border p-4"><summary className="cursor-pointer text-sm font-medium text-ink">{customer.name} · {customer.sellRateCards.length} rate cards</summary><div className="mt-4"><SellRateCardsPanel audience="CLIENT" tenantId={tenant.id} customerId={customer.id} cards={customer.sellRateCards} couriers={couriers} showCourierSelector canEdit /></div></details>)}
          </CardBody>
        </details>
      ))}
      {session.user.role === "ADMIN" && <Pagination basePath="/pricing" page={clientPage} total={clientTotal} pageSize={PAGE_SIZE} pageParam="clientPage" params={{ q, courierPage: String(courierPage) }}/>}

      {clientTenants.length === 0 && (
        <p className="text-sm text-ink-3">
          No commercial (CLIENT) tenants yet — onboard one from{" "}
          <Link href="/tenants" className="text-accent">
            Tenants
          </Link>{" "}
          to give them their own negotiated rates.
        </p>
      )}
    </div>
  );
}
