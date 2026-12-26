import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireManagedOperations } from "@/lib/managed-access";
import { CreateManagedClient, ManagedSetup, ManagedImportForm, ConfirmRequest, ShareDocument, CorrectMeasurements } from "@/components/ManagedForms";
import { LocationSummary } from "@/components/LocationSummary";
import { PackageSummary } from "@/components/PackageSummary";
import { BillingSetup, InvoiceAction, NotificationControls } from "@/components/ManagedLaunchForms";
import { ManagedInvoiceView } from "@/components/ManagedInvoiceView";

export default async function ClientOperationsPage({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const { session } = await requireManagedOperations();
  const isAdmin = session.user.role === "ADMIN";
  const { customer: selected } = await searchParams;
  const customers = await prisma.customer.findMany({ where: { isActive: true }, select: { id: true, name: true, managedOperations: true }, orderBy: { name: "asc" } });
  const customer = customers.find(c => c.id === selected && c.managedOperations);
  const [locations, shipments, requests, billing, invoices, notifications] = customer ? await Promise.all([
    prisma.customerLocation.findMany({ where: { customerId: customer.id }, orderBy: { code: "asc" } }),
    prisma.managedShipment.findMany({ where: { customerId: customer.id }, select: { id: true, awb: true, status: true, bookedAt: true, location: { select: { code: true } } }, orderBy: { bookedAt: "desc" }, take: 200 }),
    prisma.managedBookingRequest.findMany({ where: { customerId: customer.id }, include: { location: true, deliveryLocation: true, shipment: { select: { awb: true } } }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.customer.findUnique({ where: { id: customer.id }, include: { managedRate: true, bizFlowConnection: true } }),
    isAdmin ? prisma.managedInvoice.findMany({ where: { customerId: customer.id }, include: { lines: true }, orderBy: { createdAt: "desc" }, take: 50 }) : Promise.resolve([]),
    isAdmin ? prisma.managedNotification.findMany({ where: { customerId: customer.id }, orderBy: { createdAt: "desc" }, take: 50 }) : Promise.resolve([]),
  ]) : [[], [], [], null, [], []];
  return <div className="mx-auto max-w-6xl space-y-6">
    <header><p className="eyebrow">Operations</p><h1 className="h-page">Managed clients</h1><p className="mt-2 text-sm text-ink-2">Manage existing clients, locations, DTDC spreadsheets and booking requests without the signed-agreement workflow.</p></header>
    {isAdmin && <Link href="/biz-flow-partners" className="text-accent underline">My Biz Flow partner approvals</Link>}
    {isAdmin && <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Add or enable a client</h2><CreateManagedClient existing={customers.filter(c => !c.managedOperations)}/></section>}
    <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section">Select managed client</h2><div className="mt-3 flex flex-wrap gap-2">{customers.filter(c => c.managedOperations).map(c => <Link key={c.id} href={`/client-operations?customer=${c.id}`} className={`rounded-control border px-3 py-2 text-sm ${c.id === customer?.id ? "border-accent text-accent" : "border-border"}`}>{c.name}</Link>)}</div></section>
    {customer && <>
      <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">{customer.name} · Locations and access</h2>
        <ul className="mb-5 space-y-1 text-sm">{locations.map(l => <li key={l.id}><strong>{l.code} · {l.name}</strong> · {l.pickupEnabled && l.deliveryEnabled ? "Pickup and delivery" : l.pickupEnabled ? "Pickup" : "Delivery"} — {l.address}, {l.city} {l.pincode}</li>)}</ul>
        {isAdmin && <ManagedSetup customerId={customer.id}/>}</section>
      <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Import DTDC data</h2><ManagedImportForm customerId={customer.id}/>
        <div className="mt-3 flex gap-4 text-sm text-accent underline"><a href="/templates/dtdc-bookings.csv" download>Booking template</a><a href="/templates/dtdc-tracking.csv" download>Tracking template</a></div></section>
      <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Booking requests</h2>
        {!requests.length && <p className="text-sm text-ink-2">No requests yet.</p>}
        {requests.map(r => <article key={r.id} className="mb-4 space-y-2 border-t border-border pt-4"><p className="font-medium">{r.status} · {r.createdAt.toISOString().slice(0,10)}</p><div className="grid gap-3 sm:grid-cols-2"><LocationSummary label="Pickup" value={r.pickupSnapshot ?? r.location}/><LocationSummary label="Delivery" value={r.deliverySnapshot ?? r.deliveryLocation}/></div><PackageSummary value={r}/><p className="my-2 whitespace-pre-wrap text-sm">{r.details}</p>{r.shipment ? <p className="text-sm text-success">AWB {r.shipment.awb}</p> : <ConfirmRequest requestId={r.id}/>}</article>)}
      </section>
      <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Share booking documents</h2><ShareDocument customerId={customer.id}/></section>
      <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Correct unbilled package measurements</h2><CorrectMeasurements customerId={customer.id}/></section>
      {isAdmin && billing && <>
        <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Billing settings and invoice drafts</h2><BillingSetup customerId={customer.id} customer={billing} rate={billing.managedRate} bizFlow={!!billing.bizFlowConnection}/></section>
        <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Invoices</h2>{invoices.map(i => <details key={i.id} className="border-t border-border py-3"><summary className="cursor-pointer">{i.number} · {i.status}</summary><ManagedInvoiceView invoice={i}/><div className="mt-3 flex flex-wrap gap-3">{i.status === "DRAFT" && <><InvoiceAction id={i.id} operation="ISSUE"/><InvoiceAction id={i.id} operation="DELETE"/></>}{i.status === "ISSUED" && <InvoiceAction id={i.id} operation="PAID"/>}</div></details>)}</section>
        <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Notification queue</h2><p className="mb-3 text-sm">The send button processes pending messages across all managed clients.</p><NotificationControls items={notifications}/></section>
      </>}
      <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Recent imported shipments</h2><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>AWB</th><th>Location</th><th>Booked</th><th>Status</th></tr></thead><tbody>{shipments.map(s => <tr key={s.id} className="border-t border-border"><td className="py-2">{s.awb}</td><td>{s.location.code}</td><td>{s.bookedAt.toISOString().slice(0,10)}</td><td>{s.status}</td></tr>)}</tbody></table></div></section>
    </>}
  </div>;
}
