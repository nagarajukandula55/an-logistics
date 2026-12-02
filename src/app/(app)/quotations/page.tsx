import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { QuotationsPanel } from "./QuotationsPanel";
import { ProposalBuilder } from "./ProposalBuilder";

export default async function QuotationsPage() {
  await requireOnboardingAdmin();
  const [quotations, applications, couriers, templates, rateCards, schedules, tatMatrix] = await Promise.all([
    prisma.quotation.findMany({ include: { application: { include: { customer: { include: { agreements: { orderBy: { createdAt: "desc" }, take: 1 } } } } }, customer: true, courierPartner: true, emailEvents: { orderBy: { sentAt: "desc" }, take: 10 } }, orderBy: { createdAt: "desc" }, take: 200 }),
    prisma.partnerApplication.findMany({ where: { status: { not: "REJECTED" } }, select: { id: true, name: true, company: true, email: true, basePincode: true }, orderBy: { createdAt: "desc" }, take: 200 }),
    prisma.courierPartner.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.documentTemplate.findMany({ where: { kind: "QUOTATION", isActive: true }, select: { id: true, name: true, version: true, courierPartnerId: true }, orderBy: { updatedAt: "desc" } }),
    prisma.sellRateCard.findMany({ where: { audience: "DEFAULT", tenantId: null, customerId: null, courierPartnerId: { not: null }, isActive: true }, include: { slabs: true }, orderBy: { effectiveFrom: "desc" } }),
    prisma.courierCostRateMatrix.findMany({ where: { isActive: true, effectiveFrom: { lte: new Date() }, AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }] }, { OR: [{ matrixType: { not: "CPDP_ECOM" } }, { levelCode: "NEL0" }] }] }, select: { id: true, name: true, matrixType: true, customerSegment: true, serviceCode: true, sourceFile: true, courierPartner: { select: { name: true } } }, orderBy: [{ matrixType: "asc" }, { name: "asc" }], take: 120 }),
    prisma.tatMatrix.findFirst({ where: { isActive: true, effectiveFrom: { lte: new Date() } }, orderBy: { effectiveFrom: "desc" }, select: { name: true, effectiveFrom: true } }),
  ]);
  return <div className="flex flex-col gap-6">
    <PageHeader eyebrow="Commercial" title="Proposals and quotations" description="Create a draft from selected schedules, review rates and pincode TAT, then send the indicative proposal from the admin login." actions={<Link href="/onboarding" className="rounded-control border border-border px-3.5 py-2 text-sm font-medium text-ink">Open onboarding</Link>} />
    <Card><CardHeader><h2 className="h-section">Email templates and triggers</h2><p className="text-sm text-ink-2">Admin emails show a recipient and branded preview before sending. Signed agreement and renewal emails use their separate workflows.</p></CardHeader><CardBody className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-sm">{[
      ["Signup indicative rates", "Automatic after a valid application and available rates"],
      ["Proposal", "Admin sends a reviewed draft"],
      ["Follow-up", "Admin sends after the proposal"],
      ["Pincode TAT update", "Admin sends when TAT was selected"],
      ["Discussion reminder", "Admin sends after the proposal"],
      ["Agreement and renewal", "Agreement copy and scheduled renewal email use the agreement workflow"],
    ].map(([name, detail]) => <div key={name} className="rounded-control border border-border p-3"><p className="font-medium text-ink">{name}</p><p className="mt-1 text-xs text-ink-3">{detail}</p></div>)}</CardBody></Card>
    <Card><CardHeader><h2 className="h-section">Build a proposal from imported rates</h2><p className="text-sm text-ink-2">Full route TAT: {tatMatrix ? `${tatMatrix.name} (effective ${tatMatrix.effectiveFrom.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })})` : "not available. The existing coverage workbook contains only destination end-mile TAT; leave full route TAT unconfirmed in proposals until a route schedule is uploaded"}. <Link className="text-accent underline" href="/tat">Manage TAT schedule</Link></p></CardHeader><CardBody><ProposalBuilder applications={applications.map(a => ({ id: a.id, name: a.company || a.name, email: a.email, basePincode: a.basePincode }))} schedules={schedules.map(s => ({ ...s, courierName: s.courierPartner.name }))} /></CardBody></Card>
    <Card><CardHeader><h2 className="h-section">Proposal register and email progress</h2></CardHeader><CardBody><QuotationsPanel quotations={quotations.map(q => ({ id: q.id, quoteNumber: q.quoteNumber, title: q.title, status: q.status, sentAt: q.sentAt, validUntil: q.validUntil, customerName: q.application?.company || q.application?.name || q.customer?.name || "Customer", recipientEmail: q.emailEvents[0]?.recipient || q.application?.email || q.customer?.email || null, courierName: q.courierPartner?.name || "Selected services", applicationStatus: q.application?.status || null, agreementSentAt: q.application?.customer?.agreements[0]?.sentAt || null, renewalReminderSentAt: q.application?.customer?.agreements[0]?.renewalReminderSentAt || null, hasTat: Array.isArray((q.tatSnapshot as { rows?: unknown[] } | null)?.rows) && ((q.tatSnapshot as { rows: unknown[] }).rows.length > 0), emailEvents: q.emailEvents.map(e => ({ id: e.id, source: e.source, triggerType: e.triggerType, sentAt: e.sentAt })) }))} applications={applications} couriers={couriers} templates={templates} rateCards={rateCards.map(c => ({ id: c.id, name: c.name, courierPartnerId: c.courierPartnerId!, slabs: c.slabs }))} /></CardBody></Card>
  </div>;
}
