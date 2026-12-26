import Link from "next/link";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { prisma } from "@/lib/prisma";
import { BizFlowAdminForm } from "@/components/BizFlowAdminForm";
import { activationSchema } from "@/lib/biz-flow-integration";
export default async function BizFlowPartners() {
  await requireOnboardingAdmin();
  const connections = await prisma.bizFlowConnection.findMany({ orderBy: { updatedAt: "desc" } });
  return <div className="mx-auto max-w-4xl space-y-5"><header><p className="eyebrow">Operations</p><h1 className="h-page">My Biz Flow partners</h1>
    <p className="text-sm text-ink-2">Review service requests and agree pricing before activation.</p></header>
    <Link href="/client-operations" className="text-accent underline">Managed clients</Link>
    {!connections.length && <p>No partner requests yet.</p>}
    {connections.map(c => {
      const locations = activationSchema.safeParse({ ...c, gstin: c.gstin ?? "", locations: c.locations });
      return <section key={c.partnerRef} className="rounded-card border border-border bg-surface p-5">
        <h2 className="h-section">{c.businessName} · {c.status}</h2><p className="text-sm">{c.partnerRef} · {c.contactEmail} · {c.contactPhone}</p>
        <p className="text-sm">Billing address {c.billingAddress} {c.gstin && `· GSTIN ${c.gstin}`}</p>
        {locations.success && <ul className="mt-3 space-y-1 text-sm">{locations.data.locations.map(l => <li key={l.code}>{l.code} · {l.name} · {l.address}, {l.city} {l.pincode} · {l.pickupEnabled ? "Pickup " : ""}{l.deliveryEnabled ? "Delivery" : ""}</li>)}</ul>}
        {c.customerId && <Link className="text-accent underline text-sm" href={`/client-operations?customer=${c.customerId}`}>Manage bookings and documents</Link>}
        <BizFlowAdminForm partnerRef={c.partnerRef} status={c.status}/>
      </section>;
    })}
  </div>;
}
