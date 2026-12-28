import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireCustomerSession } from "@/lib/customer-session";
import { RequestBooking } from "@/components/ManagedForms";
import { LocationSummary } from "@/components/LocationSummary";
import { PackageSummary } from "@/components/PackageSummary";
import { TelegramConnection } from "@/components/ManagedLaunchForms";
import { formatPaisa } from "@/lib/managed-pricing";
import { syncPendingPrepayments } from "@/lib/prepayment-sync";
import { EmbeddedAgreementSigning } from "@/components/EmbeddedAgreementSigning";

export default async function ManagedPortalPage({ searchParams }: { searchParams: Promise<{ awb?: string }> }) {
  const { customerId, email } = await requireCustomerSession();
  const customer = await prisma.customer.findFirst({ where: { id: customerId, managedOperations: true, isActive: true }, include: { locations: { orderBy: { code: "asc" }, include: { managedTelegram: { select: { chatId: true } } } }, managedTelegram: true } });
  if (!customer) notFound();
  if (customer.managedBillingCycle === "PER_SHIPMENT") await syncPendingPrepayments(customerId);
  const { awb } = await searchParams;
  const [shipments, requests, invoices, agreements] = await Promise.all([
    prisma.managedShipment.findMany({ where: { customerId, ...(awb?.trim() ? { awb: awb.trim().toUpperCase() } : {}) }, include: { location: true, deliveryLocation: true, events: { orderBy: { eventAt: "desc" }, take: 100 }, documents: { select: { id: true, name: true } } }, orderBy: { bookedAt: "desc" }, take: 100 }),
    prisma.managedBookingRequest.findMany({ where: { customerId }, include: { location: true, deliveryLocation: true, prepaymentLine: { include: { invoice: true } }, shipment: { select: { awb: true } } }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.managedInvoice.findMany({ where: { customerId, status: { in: ["ISSUED", "PAID"] } }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.managedAgreement.findMany({ where: { customerId, status: { in: ["SENT", "SIGNED"] } }, orderBy: { createdAt: "desc" } }),
  ]);
  return <div className="space-y-6"><header><p className="eyebrow">Customer portal</p><h1 className="h-page">{customer.name} shipments</h1><p className="text-sm text-ink-2">View DTDC updates and documents or request a booking from your operations team.</p></header>
    <section className="rounded-card border border-border bg-surface p-5 space-y-2"><h2 className="h-section">Your Logistics account</h2>
      <p>Logistics ID · <strong>{customer.logisticsId}</strong></p><p>{customer.billingName} · {customer.billingAddress} · {customer.billingState}</p>
      <p>Billing · {customer.managedBillingCycle === "PER_SHIPMENT" ? "Instant per consignment" : customer.managedBillingCycle === "FORTNIGHTLY" ? "Fortnightly" : "Monthly"}</p>
      {customer.gstin && <p>GSTIN · {customer.gstin}</p>}<h3 className="font-medium">Saved locations</h3>
      {customer.locations.map(l => <p key={l.id} className="text-sm">{l.locationId} · {l.name} · {l.address}, {l.city} {l.pincode}</p>)}
    </section>
    {!!agreements.length && <section className="rounded-card border border-border bg-surface p-5 space-y-2"><h2 className="h-section">Agreements</h2>
      {agreements.map(a => <div key={a.id} className="space-y-2 border-t border-border pt-3"><p>{a.title} · {a.status === "SIGNED" ? "Signed" : "Awaiting signing"}</p>
        {a.signedDriveId && <a className="text-accent underline" href={`/api/managed-agreements/${a.id}`}>Download signed PDF</a>}
        {a.status === "SENT" && a.embeddedClient && a.signerEmail.trim().toLowerCase() === email.trim().toLowerCase() && <EmbeddedAgreementSigning id={a.id}/>}
        {a.status === "SENT" && !a.embeddedClient && <p className="text-sm">Use the Zoho Sign email invitation to sign.</p>}
      </div>)}
      </section>}
    <section className="rounded-card border border-border bg-surface p-5 space-y-4"><h2 className="h-section">Telegram connections</h2>
      <div><h3 className="font-semibold">Main admin chat</h3><TelegramConnection linked={!!customer.managedTelegram?.chatId}/></div>
      {customer.locations.map(l => <div key={l.id} className="border-t border-border pt-3"><h3 className="font-semibold">{l.locationId} · {l.name}</h3>
        <TelegramConnection locationId={l.id} linked={!!l.managedTelegram?.chatId}/></div>)}
      <p className="text-xs text-ink-2">Location chats can access shipments involving that location. The main chat can access the whole account.</p>
    </section>
    <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-3">Invoices</h2>{invoices.map(i => <p key={i.id} className="py-2"><a className="text-accent underline" href={`/portal/managed/invoices/${i.id}`}>{i.number}</a> · {i.status} · ₹{formatPaisa(i.totalPaisa)}</p>)}{!invoices.length && <p className="text-sm">No issued invoices.</p>}</section>
    <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Request a booking</h2>{customer.locations.length ? <RequestBooking locations={customer.locations}/> : <p className="text-sm">Contact operations to add a pickup location.</p>}</section>
    <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-3">Booking requests</h2>{requests.map(r => <div key={r.id} className="space-y-2 border-t border-border py-3 text-sm"><strong>{r.status}</strong><div className="grid gap-3 sm:grid-cols-2"><LocationSummary label="Pickup" value={r.pickupSnapshot ?? r.location}/><LocationSummary label="Delivery" value={r.deliverySnapshot ?? r.deliveryLocation}/></div><PackageSummary value={r}/><p className="whitespace-pre-wrap">{r.details}</p>{r.prepaymentLine && ["ISSUED", "PAID"].includes(r.prepaymentLine.invoice.status) && <a className="text-accent underline" href={`/portal/managed/invoices/${r.prepaymentLine.invoiceId}`}>{r.prepaymentLine.invoice.status === "PAID" ? "Payment verified · View invoice" : "View invoice and pay"}</a>} {r.shipment && <p className="text-success">DTDC AWB {r.shipment.awb}</p>}</div>)}{!requests.length && <p className="text-sm text-ink-2">No booking requests yet.</p>}</section>
    <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-3">Shipments</h2><form className="mb-4 flex gap-2" action="/portal/managed"><input name="awb" defaultValue={awb} placeholder="Search exact AWB" className="min-w-0 flex-1 rounded-control border border-border px-3 py-2 text-sm"/><button className="rounded-control border border-border px-3 text-sm">Search</button><a href="/portal/managed" className="self-center text-sm text-accent">Clear</a></form>
      {!shipments.length && <p className="text-sm text-ink-2">No matching shipments.</p>}
      {shipments.map(s => <details key={s.id} open={!!awb} className="border-t border-border py-3"><summary className="cursor-pointer text-sm font-medium">{s.awb} · {s.status} · {s.location.code}</summary><div className="mt-2 space-y-2 text-sm"><LocationSummary label="Pickup" value={s.pickupSnapshot ?? s.location}/>{(s.deliverySnapshot || s.deliveryLocation) && <LocationSummary label="Delivery" value={s.deliverySnapshot ?? s.deliveryLocation}/>}<PackageSummary value={s}/><p>{s.recipientName} · {s.destination}</p><p>Booked {s.bookedAt.toISOString().slice(0,10)}{s.reference ? ` · ${s.reference}` : ""}</p><p className="font-medium">Tracking history</p>{s.events.map(e => <p key={e.id}>{e.eventAt.toISOString()} · {e.status}{e.note ? ` · ${e.note}` : ""}</p>)}<p className="font-medium">Documents</p>{s.documents.map(d => <p key={d.id}><a href={`/api/managed-documents/${d.id}`} className="text-accent underline">{d.name}</a></p>)}</div></details>)}
    </section>
  </div>;
}
