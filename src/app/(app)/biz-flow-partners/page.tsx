import Link from "next/link";
import { getManagedCourierBill } from "@/lib/managed-courier-bill";
import { requireOnboardingAdminPage } from "@/lib/onboarding";
import { prisma } from "@/lib/prisma";
import { BizFlowAdminForm } from "@/components/BizFlowAdminForm";
import { activationSchema } from "@/lib/biz-flow-integration";
import { loadMlbMatrices, mlbPartnerCards, mlbPickupZone } from "@/lib/biz-flow-mlb-pricing";
import { BizFlowPricingControls } from "@/components/BizFlowPricingControls";
import { BizFlowPartnerDirectory } from "@/components/BizFlowPartnerDirectory";
import { storedBoxes } from "@/lib/shipment-boxes";
import { isInstantRequest } from "@/lib/managed-billing-mode";
import { Pagination, parsePage } from "@/components/ui/Pagination";
import type { Prisma } from "@prisma/client";

const PAGE_SIZE = 10;
export default async function BizFlowPartners({ searchParams }: { searchParams: Promise<{ search?: string; cursor?: string; partner?: string; q?: string; status?: string; page?: string }> }) {
  await requireOnboardingAdminPage();
  const query = await searchParams;
  const q = query.q?.trim().slice(0, 100);
  const status = ["PENDING", "ACTIVE", "DISABLED"].includes(query.status ?? "") ? query.status : undefined;
  const where: Prisma.BizFlowConnectionWhereInput = {
    ...(status ? { status: status as "PENDING" | "ACTIVE" | "DISABLED" } : {}),
    ...(q ? { OR: [{ businessName: { contains: q, mode: "insensitive" } }, { partnerRef: { contains: q, mode: "insensitive" } }, { contactEmail: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const total = await prisma.bizFlowConnection.count({ where });
  const page = Math.min(parsePage(query.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const [connections, matrices] = await Promise.all([prisma.bizFlowConnection.findMany({ where, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, orderBy: [{ updatedAt: "desc" }, { partnerRef: "asc" }], include: {
    customer: { include: { locations: true } },
    requests: { include: { request: { include: { location: true, prepaymentLine: true, shipment: { include: { invoiceLine: true } } } } } },
  } }), loadMlbMatrices(prisma)]);
  return <div className="mx-auto max-w-4xl space-y-5"><header><p className="eyebrow">Operations</p><h1 className="h-page">My Biz Flow partners</h1>
    <p className="text-sm text-ink-2">Review service requests and agree pricing before activation.</p></header>
    <Link href="/client-operations" className="text-accent underline">Managed clients</Link>
    <BizFlowPartnerDirectory {...query}/>
    <form action="/biz-flow-partners" className="flex flex-wrap gap-2"><input name="q" aria-label="Search partner" defaultValue={q} placeholder="Business, partner ID, or email" className="rounded-control border border-border px-3 py-2 text-sm"/><select name="status" aria-label="Partner status" defaultValue={status ?? ""} className="rounded-control border border-border px-3 py-2 text-sm"><option value="">All statuses</option><option value="PENDING">Pending</option><option value="ACTIVE">Active</option><option value="DISABLED">Disabled</option></select><button className="rounded-control border border-border px-3 py-2 text-sm text-accent">Filter</button></form>
    {!connections.length && <p>No partner requests yet.</p>}
    {connections.map(c => {
      const locations = activationSchema.safeParse({ ...c, gstin: c.gstin ?? "", locations: c.status === "ACTIVE" || c.status === "DISABLED" ? c.customer?.locations ?? c.locations : c.locations });
      const pricing = mlbPartnerCards(c.customer?.locations ?? [], c.mlbZoneOverrides, matrices);
      const legacyRequests = c.requests.filter(r => !r.request.restrictedGoodsClear && !r.request.shipment?.invoiceLine).map(r => r.requestId);
      const quotes = c.requests.flatMap(r => {
        const prepaid = !!c.customer && isInstantRequest(c.customer, r.request.createdAt) && r.request.status === "REQUESTED";
        if (prepaid && r.request.prepaymentLine) return [];
        const s = prepaid ? r.request : r.request.shipment;
        if (!s || (!prepaid && r.request.shipment?.invoiceLine)) return [];
        let boxes;
        try { boxes = storedBoxes(s); } catch { return []; }
        const snapshot = s.pickupSnapshot as { pincode?: string; state?: string | null } | null;
        const zone = mlbPickupZone(snapshot?.pincode ?? r.request.location.pincode, c.mlbZoneOverrides, snapshot?.state ?? r.request.location.state).zone;
        const bill = !prepaid && r.request.shipment ? getManagedCourierBill(r.request.shipment.billingReview) : null;
        return [{ id: r.requestId, awb: prepaid ? `REQ-${r.requestId}` : r.request.shipment!.awb, zone, boxes,
          billedWeight: bill?.status === "APPROVED" ? bill.billedWeightKg : undefined,
          rto: !prepaid && s.status === "RTO", approved: !!r.quoteApprovedAt && r.approvedInsurancePaisa != null && r.approvedDivisor != null &&
            (s.status === "RTO" ? !!r.approvedRtoPaisa : !r.approvedRtoPaisa),
          insurancePaisa: r.request.restrictedGoodsClear ? r.request.insurancePremiumPaisa : null, insuranceRequired: r.request.insuranceRequired }];
      });
      return <section key={c.partnerRef} id={`partner-${c.partnerRef}`} className="rounded-card border border-border bg-surface p-5">
        <h2 className="h-section">{c.businessName} · {c.status}</h2><p className="text-sm">{c.partnerRef} · {c.contactEmail} · {c.contactPhone}</p>
        <p className="text-sm">Logistics ID · {c.customer?.logisticsId ?? c.requestedLogisticsId ?? "Pending"}{c.requestedLogisticsId && c.status === "PENDING" && " (requested link, awaiting verification)"}</p>
        <p className="text-sm">Billing address {c.billingAddress} {c.gstin && `· GSTIN ${c.gstin}`}</p>
        {locations.success && <ul className="mt-3 space-y-1 text-sm">{locations.data.locations.map(l => <li key={l.code}>{c.customer?.locations.find(x => x.code === l.code)?.locationId && `${c.customer.locations.find(x => x.code === l.code)?.locationId} · `}{l.code} · {l.name} · {l.address}, {l.city} {l.pincode} · {l.pickupEnabled ? "Pickup " : ""}{l.deliveryEnabled ? "Delivery" : ""}</li>)}</ul>}
        {c.customerId && <Link className="text-accent underline text-sm" href={`/client-operations?customer=${c.customerId}`}>Manage bookings and documents</Link>}
        <BizFlowAdminForm partnerRef={c.partnerRef} status={c.status}/>
        {c.status === "ACTIVE" && <BizFlowPricingControls partnerRef={c.partnerRef} locations={pricing.pickups} cards={pricing.cards} requests={quotes} legacyRequests={legacyRequests} tax={c.taxBasisPoints} days={c.paymentDays}/>}
      </section>;
    })}
    <Pagination basePath="/biz-flow-partners" page={page} total={total} pageSize={PAGE_SIZE} params={{ q, status }}/>
  </div>;
}
