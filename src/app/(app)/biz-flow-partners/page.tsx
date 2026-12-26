import Link from "next/link";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { prisma } from "@/lib/prisma";
import { BizFlowAdminForm } from "@/components/BizFlowAdminForm";
import { activationSchema } from "@/lib/biz-flow-integration";
import { loadMlbMatrices, mlbPartnerCards, mlbPickupZone } from "@/lib/biz-flow-mlb-pricing";
import { calculateVolumetricWeight } from "@/lib/volumetric-weight";
import { BizFlowPricingControls } from "@/components/BizFlowPricingControls";
export default async function BizFlowPartners() {
  await requireOnboardingAdmin();
  const [connections, matrices] = await Promise.all([prisma.bizFlowConnection.findMany({ orderBy: { updatedAt: "desc" }, include: {
    customer: { include: { locations: true } },
    requests: { include: { request: { include: { location: true, shipment: { include: { invoiceLine: true } } } } } },
  } }), loadMlbMatrices(prisma)]);
  return <div className="mx-auto max-w-4xl space-y-5"><header><p className="eyebrow">Operations</p><h1 className="h-page">My Biz Flow partners</h1>
    <p className="text-sm text-ink-2">Review service requests and agree pricing before activation.</p></header>
    <Link href="/client-operations" className="text-accent underline">Managed clients</Link>
    {!connections.length && <p>No partner requests yet.</p>}
    {connections.map(c => {
      const locations = activationSchema.safeParse({ ...c, gstin: c.gstin ?? "", locations: c.locations });
      const pricing = mlbPartnerCards(c.customer?.locations ?? [], c.mlbZoneOverrides, matrices);
      const quotes = c.requests.flatMap(r => {
        const s = r.request.shipment;
        if (!s || s.invoiceLine || !s.weightKg || !s.lengthCm || !s.breadthCm || !s.heightCm) return [];
        const snapshot = s.pickupSnapshot as { pincode?: string } | null;
        const zone = mlbPickupZone(snapshot?.pincode ?? r.request.location.pincode, c.mlbZoneOverrides).zone;
        const kg = calculateVolumetricWeight({ actualWeightKg: s.weightKg, lengthCm: s.lengthCm, widthCm: s.breadthCm, heightCm: s.heightCm }).chargeableWeightKg;
        return [{ id: r.requestId, awb: s.awb, zone, kg, approved: !!r.quoteApprovedAt }];
      });
      return <section key={c.partnerRef} className="rounded-card border border-border bg-surface p-5">
        <h2 className="h-section">{c.businessName} · {c.status}</h2><p className="text-sm">{c.partnerRef} · {c.contactEmail} · {c.contactPhone}</p>
        <p className="text-sm">Billing address {c.billingAddress} {c.gstin && `· GSTIN ${c.gstin}`}</p>
        {locations.success && <ul className="mt-3 space-y-1 text-sm">{locations.data.locations.map(l => <li key={l.code}>{l.code} · {l.name} · {l.address}, {l.city} {l.pincode} · {l.pickupEnabled ? "Pickup " : ""}{l.deliveryEnabled ? "Delivery" : ""}</li>)}</ul>}
        {c.customerId && <Link className="text-accent underline text-sm" href={`/client-operations?customer=${c.customerId}`}>Manage bookings and documents</Link>}
        <BizFlowAdminForm partnerRef={c.partnerRef} status={c.status}/>
        {c.status === "ACTIVE" && <BizFlowPricingControls partnerRef={c.partnerRef} locations={pricing.pickups} cards={pricing.cards} requests={quotes} tax={c.taxBasisPoints} days={c.paymentDays}/>}
      </section>;
    })}
  </div>;
}
