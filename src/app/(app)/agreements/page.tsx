import { prisma } from "@/lib/prisma";
import { requireOnboardingAdminPage } from "@/lib/onboarding";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { AgreementsPanel } from "./AgreementsPanel";
import { NewAgreementForm } from "./NewAgreementForm";
import { daysUntil } from "@/lib/date";
import { AgreementStatus, type Prisma } from "@prisma/client";
import { Pagination, parsePage } from "@/components/ui/Pagination";

// Agreements between us and the Customers (B2B businesses or B2C
// individuals) who book through the platform — once SIGNED, the agreed
// SellRateCard activates and that's the pricing (single-courier or
// aggregated routing is a separate, courier-side decision) they're served
// under going forward.
const PAGE_SIZE = 25;
export default async function AgreementsPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string; status?: string }> }) {
  await requireOnboardingAdminPage();
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 100);
  const status = Object.values(AgreementStatus).includes(params.status as AgreementStatus) ? params.status as AgreementStatus : undefined;
  const where: Prisma.AgreementWhereInput = { ...(status ? { status } : {}), ...(q ? { OR: [{ customer: { name: { contains: q, mode: "insensitive" } } }, { signerEmail: { contains: q, mode: "insensitive" } }, { title: { contains: q, mode: "insensitive" } }] } : {}) };
  const total = await prisma.agreement.count({ where });
  const page = Math.min(parsePage(params.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));

  const [agreementRows, customers, documentTemplates, confirmedProposals] = await Promise.all([
    prisma.agreement.findMany({
      where,
      include: { customer: true, sellRateCard: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
    }),
    prisma.customer.findMany({
      orderBy: { name: "asc" },
      include: { sellRateCards: { where: { isFinalized: true }, orderBy: { effectiveFrom: "desc" } } },
    }),
    prisma.documentTemplate.findMany({ where: { kind: "AGREEMENT", isActive: true }, select: { id: true, name: true, version: true, courierPartnerId: true }, orderBy: { updatedAt: "desc" } }),
    prisma.quotation.findMany({ where: { applicationId: null, status: "ACCEPTED", customerId: { not: null } }, select: { id: true, quoteNumber: true, customerId: true }, orderBy: { acceptedAt: "desc" }, take: 200 }),
  ]);

  const agreements = agreementRows.map((a) => ({
    ...a,
    renewalDaysLeft: a.renewalDate ? daysUntil(a.renewalDate) : null,
  }));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Customers"
        title="Agreements"
        description="Finalized customer card rates are frozen in the agreement and charged on bookings. Review the exact rate schedule against the signing PDF before sending. The current booking card resolves zone and weight; use one uniform service price per slab until service-specific booking rates are configured."
      />
      <form action="/agreements" className="flex flex-wrap items-center gap-2 text-sm"><input name="q" aria-label="Search agreements" defaultValue={q} placeholder="Customer, signer or title" className="rounded-control border border-border px-3 py-2"/><select name="status" aria-label="Agreement status" defaultValue={status ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All statuses</option>{Object.values(AgreementStatus).map(item => <option key={item} value={item}>{item}</option>)}</select><button className="rounded-control border border-border px-3 py-2 text-accent">Apply filters</button></form>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <Card>
            <CardHeader>
              <h2 className="h-section">All agreements</h2>
            </CardHeader>
            <CardBody>
              <AgreementsPanel agreements={agreements} customers={customers} />
            </CardBody>
          </Card>
          <div className="mt-4"><Pagination basePath="/agreements" page={page} total={total} pageSize={PAGE_SIZE} params={{ q, status }} /></div>
        </div>
        <div>
          <NewAgreementForm customers={customers} documentTemplates={documentTemplates} confirmedProposals={confirmedProposals} />
        </div>
      </div>
    </div>
  );
}
