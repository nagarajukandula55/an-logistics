import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantSession } from "@/lib/tenant";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { StrategyPanel } from "./StrategyPanel";
import { NEL_LEVELS, NEL_REVENUE_BANDS } from "@/lib/nel-pricing";
import { SellRateCardAudience, type Prisma } from "@prisma/client";
import { Pagination, parsePage } from "@/components/ui/Pagination";

const PAGE_SIZE = 25;
export default async function RateStrategyPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string; audience?: string; state?: string }> }) {
  const { session } = await requireTenantSession();
  if (session.user.role !== "ADMIN") return <p className="text-sm text-ink-2">Rate strategy planning is available to administrators.</p>;
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 100);
  const audience = Object.values(SellRateCardAudience).includes(params.audience as SellRateCardAudience) ? params.audience as SellRateCardAudience : undefined;
  const state = params.state === "active" || params.state === "inactive" ? params.state : undefined;
  const where: Prisma.SellPricingStrategyWhereInput = { ...(audience ? { audience } : {}), ...(state ? { isActive: state === "active" } : {}), ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { courierPartner: { name: { contains: q, mode: "insensitive" } } }] } : {}) };
  const total = await prisma.sellPricingStrategy.count({ where });
  const page = Math.min(parsePage(params.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const [couriers, strategies] = await Promise.all([
    prisma.courierPartner.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.sellPricingStrategy.findMany({ where, include: { courierPartner: { select: { name: true } } }, orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
  ]);
  return <div className="flex flex-col gap-6">
    <PageHeader eyebrow="Pricing strategy" title="Rate shifting and margin protection" description="Create volume-based strategies on top of courier cost matrices. NEL0 can be the low-volume cost base, while higher-volume tiers can move to better cost levels." actions={<Link href="/pricing" className="rounded-control border border-border bg-surface px-3.5 py-2 text-sm font-medium text-ink">Back to pricing</Link>} />
    <div className="grid gap-6 lg:grid-cols-2">
      <Card><CardHeader><h2 className="h-section">DTDC CPDP cost bands</h2><p className="text-xs text-ink-3">These are cost-plan bands only. Sell prices will be decided separately for each NEL level.</p></CardHeader><CardBody><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-border text-xs uppercase tracking-wide text-ink-3"><th className="px-3 py-2">Plan</th><th className="px-3 py-2">Monthly business</th><th className="px-3 py-2">Use</th></tr></thead><tbody>{NEL_LEVELS.map((level) => <tr key={level} className="border-b border-border/70"><td className="px-3 py-2 font-medium">{level}</td><td className="px-3 py-2">₹{NEL_REVENUE_BANDS[level].min.toLocaleString("en-IN")} - {NEL_REVENUE_BANDS[level].max === null ? "open" : `₹${NEL_REVENUE_BANDS[level].max.toLocaleString("en-IN")}`}</td><td className="px-3 py-2 text-ink-3">Internal DTDC cost level</td></tr>)}</tbody></table></div><p className="mt-3 text-xs text-ink-3">Initial NEL applies for the creation month plus the next two months. The fourth month can use the qualified level from the completed business period.</p></CardBody></Card>
      <Card><CardHeader><h2 className="h-section">Non-ECOM cost treatment</h2><p className="text-xs text-ink-3">Original courier source rates remain auditable; the adjusted value is used as our internal cost price.</p></CardHeader><CardBody><div className="grid gap-3 text-sm"><div className="flex items-center justify-between rounded-control bg-surface-2 px-3 py-2"><span>Domestic TS source rate</span><strong>100%</strong></div><div className="flex items-center justify-between rounded-control bg-surface-2 px-3 py-2"><span>MLB blue-table source rate</span><strong>100%</strong></div><div className="flex items-center justify-between rounded-control bg-surface-2 px-3 py-2"><span>AN Logistics adjustment</span><strong>+55%</strong></div><div className="flex items-center justify-between rounded-control bg-accent-soft px-3 py-2"><span>Our non-ECOM cost price</span><strong>155% of source rate</strong></div></div><p className="mt-3 text-xs text-ink-3">Pickup, book cost, GST, RTO, COD, insurance, and other applicable charges remain separate cost components.</p></CardBody></Card>
    </div>
    <Card><CardHeader><h2 className="h-section">Create strategy</h2><p className="text-xs text-ink-3">The strategy affects future sell cards and quotations. Existing quotation snapshots remain unchanged.</p></CardHeader><CardBody><StrategyPanel couriers={couriers} /></CardBody></Card>
    <form action="/pricing/strategy" className="flex flex-wrap items-center gap-2 text-sm"><input name="q" aria-label="Search strategies" defaultValue={q} placeholder="Strategy or courier" className="rounded-control border border-border px-3 py-2"/><select name="audience" aria-label="Strategy audience" defaultValue={audience ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All audiences</option>{Object.values(SellRateCardAudience).map(item => <option key={item} value={item}>{item}</option>)}</select><select name="state" aria-label="Strategy state" defaultValue={state ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All states</option><option value="active">Active</option><option value="inactive">Inactive</option></select><button className="rounded-control border border-border px-3 py-2 text-accent">Apply filters</button></form>
    <Card><CardHeader><h2 className="h-section">Prepared strategy rules</h2></CardHeader><CardBody>{strategies.length === 0 ? <p className="text-sm text-ink-3">No strategies created yet.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-border text-xs uppercase tracking-wide text-ink-3"><th className="px-3 py-2">Courier</th><th className="px-3 py-2">Strategy</th><th className="px-3 py-2">Audience</th><th className="px-3 py-2">Monthly volume</th><th className="px-3 py-2">Markup</th><th className="px-3 py-2">Min margin</th></tr></thead><tbody>{strategies.map(s => <tr key={s.id} className="border-b border-border/70"><td className="px-3 py-2">{s.courierPartner.name}</td><td className="px-3 py-2">{s.name}</td><td className="px-3 py-2">{s.audience}</td><td className="px-3 py-2">{s.volumeMinMonthly ?? 0} - {s.volumeMaxMonthly ?? "open"}</td><td className="px-3 py-2">{s.markupPercent}%</td><td className="px-3 py-2">{s.minimumMarginPercent ?? "-"}{s.minimumMarginPercent !== null ? "%" : ""}</td></tr>)}</tbody></table></div>}</CardBody></Card>
    <Pagination basePath="/pricing/strategy" page={page} total={total} pageSize={PAGE_SIZE} params={{ q, audience, state }} />
  </div>;
}
