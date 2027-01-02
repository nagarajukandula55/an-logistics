import Link from "next/link";
import { AnyPayInvoiceControls } from "@/components/AnyPayInvoiceControls";
import { InvoiceParticularsControls } from "@/components/InvoiceParticularsControls";
import { prisma } from "@/lib/prisma";
import { requireManagedOperations } from "@/lib/managed-access";
import { CreateManagedClient, EditManagedClient, ManagedSetup, ManagedImportForm, ConfirmRequest, ReviewManagedGoods, ShareDocument, CorrectMeasurements, PortalInviteRetry } from "@/components/ManagedForms";
import { LocationSummary } from "@/components/LocationSummary";
import { PackageSummary } from "@/components/PackageSummary";
import { BillingSetup, InvoiceAction, NotificationControls, RejectPaymentClaim, PrepaymentDraft } from "@/components/ManagedLaunchForms";
import { syncPendingPrepayments } from "@/lib/prepayment-sync";
import { isInstantRequest } from "@/lib/managed-billing-mode";
import { ManagedAgreementControls } from "@/components/ManagedAgreementControls";
import { ManagedInvoiceView } from "@/components/ManagedInvoiceView";
import { SendInvoice } from "@/components/ManagedLaunchForms";
import { ShareInvoiceWhatsApp } from "@/components/ShareInvoiceWhatsApp";
import { GST_STATES } from "@/lib/gst-state-codes";
import { ExternalPartnerApproval } from "@/components/ExternalPartnerApproval";
import { activationSchema } from "@/lib/biz-flow-integration";
import { Pagination, parsePage } from "@/components/ui/Pagination";
import type { Prisma } from "@prisma/client";

const PAGE_SIZE = 20;
const CUSTOMER_PREVIEW_SIZE = 50;
const customerSelect = { id: true, logisticsId: true, sourceSystem: true, sourceReference: true, name: true, managedOperations: true,
  billingName: true, billingAddress: true, billingEmail: true, billingState: true, gstin: true, email: true, phone: true } satisfies Prisma.CustomerSelect;
export default async function ClientOperationsPage({ searchParams }: { searchParams: Promise<{ customer?: string; clientQ?: string; requestsPage?: string; invoicesPage?: string; shipmentsPage?: string; notificationsPage?: string }> }) {
  const { session } = await requireManagedOperations();
  const isAdmin = session.user.role === "ADMIN";
  const params = await searchParams;
  const { customer: selected } = params;
  const clientQ = params.clientQ?.trim().slice(0, 100);
  const customerWhere: Prisma.CustomerWhereInput = { isActive: true, ...(clientQ ? { OR: [{ name: { contains: clientQ, mode: "insensitive" } }, { logisticsId: { contains: clientQ, mode: "insensitive" } }, { email: { contains: clientQ, mode: "insensitive" } }] } : {}) };
  const [customers, customerMatchTotal, customer] = await Promise.all([
    prisma.customer.findMany({ where: customerWhere, select: customerSelect, orderBy: [{ name: "asc" }, { id: "asc" }], take: CUSTOMER_PREVIEW_SIZE }),
    prisma.customer.count({ where: customerWhere }),
    selected ? prisma.customer.findFirst({ where: { id: selected, managedOperations: true, isActive: true }, select: customerSelect }) : Promise.resolve(null),
  ]);
  const managedOptions = customer && !customers.some(c => c.id === customer.id) ? [customer, ...customers.filter(c => c.managedOperations)] : customers.filter(c => c.managedOperations);
  if (isAdmin && customer) await syncPendingPrepayments(customer.id);
  const [requestTotal, invoiceTotal, shipmentTotal, notificationTotal] = customer ? await Promise.all([
    prisma.managedBookingRequest.count({ where: { customerId: customer.id } }),
    isAdmin ? prisma.managedInvoice.count({ where: { customerId: customer.id } }) : 0,
    prisma.managedShipment.count({ where: { customerId: customer.id } }),
    isAdmin ? prisma.managedNotification.count({ where: { customerId: customer.id } }) : 0,
  ]) : [0, 0, 0, 0];
  const requestPage = Math.min(parsePage(params.requestsPage), Math.max(1, Math.ceil(requestTotal / PAGE_SIZE)));
  const invoicePage = Math.min(parsePage(params.invoicesPage), Math.max(1, Math.ceil(invoiceTotal / PAGE_SIZE)));
  const shipmentPage = Math.min(parsePage(params.shipmentsPage), Math.max(1, Math.ceil(shipmentTotal / PAGE_SIZE)));
  const notificationPage = Math.min(parsePage(params.notificationsPage), Math.max(1, Math.ceil(notificationTotal / PAGE_SIZE)));
  const otherPages = { clientQ, requestsPage: params.requestsPage, invoicesPage: params.invoicesPage, shipmentsPage: params.shipmentsPage, notificationsPage: params.notificationsPage };
  const [pendingExternal, externalLinks] = await Promise.all([
    isAdmin ? prisma.externalPartnerRegistration.findMany({ where: { status: "PENDING" }, include: { customer: { select: { logisticsId: true } } }, orderBy: { createdAt: "desc" } }) : Promise.resolve([]),
    customer ? prisma.externalPartnerRegistration.findMany({ where: { customerId: customer.id, status: "ACTIVE" }, select: { sourceSystem: true, externalReference: true } }) : Promise.resolve([]),
  ]);
  const portalInvites = customer && isAdmin ? await prisma.user.findMany({ where: { customerId: customer.id, mustChangePassword: true,
    portalInviteStatus: { not: null } }, select: { id: true, email: true, portalInviteStatus: true } }) : [];
  const inviteAttention = isAdmin ? await prisma.user.findMany({ where: { customerId: { not: null }, mustChangePassword: true,
    portalInviteStatus: { in: ["PENDING", "FAILED", "UNCERTAIN"] } }, select: { id: true, customerId: true, email: true, portalInviteStatus: true }, take: 100 }) : [];
  const [locations, shipments, requests, billing, invoices, notifications, agreements] = customer ? await Promise.all([
    prisma.customerLocation.findMany({ where: { customerId: customer.id }, orderBy: { code: "asc" } }),
    prisma.managedShipment.findMany({ where: { customerId: customer.id }, select: { id: true, awb: true, status: true, bookedAt: true, location: { select: { code: true } } }, orderBy: [{ bookedAt: "desc" }, { id: "desc" }], skip: (shipmentPage - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.managedBookingRequest.findMany({ where: { customerId: customer.id }, include: { location: true, deliveryLocation: true, bizFlowRequest: true, prepaymentLine: { include: { invoice: true } }, shipment: { select: { awb: true } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (requestPage - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.customer.findUnique({ where: { id: customer.id }, include: { managedRate: true, bizFlowConnection: true } }),
    isAdmin ? prisma.managedInvoice.findMany({ where: { customerId: customer.id }, include: { lines: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (invoicePage - 1) * PAGE_SIZE, take: PAGE_SIZE }) : Promise.resolve([]),
    isAdmin ? prisma.managedNotification.findMany({ where: { customerId: customer.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (notificationPage - 1) * PAGE_SIZE, take: PAGE_SIZE }) : Promise.resolve([]),
    isAdmin ? prisma.managedAgreement.findMany({ where: { customerId: customer.id }, orderBy: { createdAt: "desc" } }) : Promise.resolve([]),
  ]) : [[], [], [], null, [], [], []];
  return <div className="mx-auto max-w-6xl space-y-6">
    <header><p className="eyebrow">Operations</p><h1 className="h-page">Managed clients</h1><p className="mt-2 text-sm text-ink-2">Manage existing clients, locations, DTDC spreadsheets and booking requests without the signed-agreement workflow.</p></header>
    {isAdmin && <Link href="/biz-flow-partners" className="text-accent underline">My Biz Flow partner approvals</Link>}
    <Link href="/booking-requests" className="text-accent underline">Open all booking requests</Link>
    <form action="/client-operations" className="flex flex-wrap items-center gap-2 text-sm">{customer && <input type="hidden" name="customer" value={customer.id}/>}<input name="clientQ" aria-label="Search clients" defaultValue={clientQ} placeholder="Client name, Logistics ID, or email" className="min-w-64 rounded-control border border-border px-3 py-2"/><button className="rounded-control border border-border px-3 py-2 text-accent">Search clients</button><span className="text-ink-2">Showing {customers.length} of {customerMatchTotal} matching active clients</span></form>
    {isAdmin && !!pendingExternal.length && <section className="rounded-card border border-border bg-surface p-5 space-y-4"><h2 className="h-section">External partner registrations</h2>
      {pendingExternal.map(r => { const data = activationSchema.safeParse(r.submittedData); return <article key={r.id} className="border-t border-border pt-3 space-y-2">
        <p><strong>{r.sourceSystem} / {r.externalReference}</strong> · {r.requestedLogisticsId || r.customer?.logisticsId || "Pending"}</p>
        {data.success && <><p>{data.data.businessName} · {data.data.billingAddress} · {data.data.gstin || "Unregistered"}</p>
          <p>{data.data.contactEmail} · {data.data.contactPhone}</p>{data.data.locations.map(l => <p key={l.code} className="text-sm">{l.code} · {l.address}, {l.city} {l.pincode}</p>)}</>}
        <ExternalPartnerApproval id={r.id}/></article>; })}</section>}
    {isAdmin && !!inviteAttention.length && <section className="rounded-card border border-border bg-surface p-5 space-y-3"><h2 className="h-section">Invitations needing attention</h2>
      {inviteAttention.map(i => i.customerId && <div key={i.id}><p>{i.email} · {i.portalInviteStatus}</p><PortalInviteRetry customerId={i.customerId} userId={i.id}/></div>)}</section>}
    {isAdmin && <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Add or enable a client</h2><CreateManagedClient existing={customers.filter(c => !c.managedOperations).map(c => ({ ...c, stateCode: c.gstin?.slice(0, 2) ?? Object.entries(GST_STATES).find(([, name]) => name === c.billingState)?.[0] ?? "" }))}/></section>}
    <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section">Select managed client</h2><form action="/client-operations" className="mt-3 flex flex-wrap gap-2">{clientQ && <input type="hidden" name="clientQ" value={clientQ}/>}<select name="customer" aria-label="Managed client" defaultValue={customer?.id ?? ""} className="min-w-60 flex-1 rounded-control border border-border bg-surface px-3 py-2 text-sm"><option value="">Select client</option>{managedOptions.map(c => <option key={c.id} value={c.id}>{c.name} · {c.logisticsId}</option>)}</select><button className="rounded-control border border-border px-4 py-2 text-sm text-accent">Open client</button></form>{customerMatchTotal > CUSTOMER_PREVIEW_SIZE && <p className="mt-2 text-xs text-ink-2">Refine the client search to find accounts beyond the first {CUSTOMER_PREVIEW_SIZE} matches.</p>}</section>
    {customer && <>
      <nav aria-label="Client sections" className="flex flex-wrap gap-3 text-sm text-accent"><a href="#requests">Requests</a><a href="#import-dtdc">DTDC import</a><a href="#shipments">Shipments</a>{isAdmin && <><a href="#invoices">Invoices</a><a href="#notifications">Notifications</a></>}</nav>
      <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">{customer.name} · Locations and access</h2>
        <p className="mb-3 text-sm">Logistics ID · <strong>{customer.logisticsId}</strong> · Source {customer.sourceSystem}{customer.sourceReference && ` / ${customer.sourceReference}`}</p>
        {externalLinks.map(l => <p key={`${l.sourceSystem}/${l.externalReference}`} className="text-sm">Linked source · {l.sourceSystem} / {l.externalReference}</p>)}
        <ul className="mb-5 space-y-1 text-sm">{locations.map(l => <li key={l.id}><strong>{l.locationId} · {l.code} · {l.name}</strong> · {l.pickupEnabled && l.deliveryEnabled ? "Pickup and delivery" : l.pickupEnabled ? "Pickup" : "Delivery"} — {l.address}, {l.city} {l.pincode}</li>)}</ul>
        {isAdmin && <ManagedSetup customerId={customer.id} locations={locations}/>}</section>
      {isAdmin && <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Edit client billing details</h2>
        <EditManagedClient key={customer.id} customer={customer} stateCode={Object.entries(GST_STATES).find(([, name]) => name === customer.billingState)?.[0] ?? ""}/></section>}
      {isAdmin && !!portalInvites.length && <section className="rounded-card border border-border bg-surface p-5 space-y-3"><h2 className="h-section">First-login invitations</h2>
        {portalInvites.map(i => <div key={i.id}><p>{i.email} · {i.portalInviteStatus}</p><PortalInviteRetry customerId={customer.id} userId={i.id}/></div>)}</section>}
      <section id="import-dtdc" className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Import DTDC data</h2><ManagedImportForm customerId={customer.id}/>
        <div className="mt-3 flex gap-4 text-sm text-accent underline"><a href="/templates/dtdc-bookings.csv" download>Booking template</a><a href="/templates/dtdc-tracking.csv" download>Tracking template</a></div></section>
      <section id="requests" className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Booking requests</h2>
        {!requests.length && <p className="text-sm text-ink-2">No requests yet.</p>}
        {requests.map(r => <article key={r.id} id={`request-${r.id}`} className="mb-4 space-y-2 border-t border-border pt-4"><p className="font-medium">{r.status} · {r.createdAt.toISOString().slice(0,10)}</p><div className="grid gap-3 sm:grid-cols-2"><LocationSummary label="Pickup" value={r.pickupSnapshot ?? r.location}/><LocationSummary label="Delivery" value={r.deliverySnapshot ?? r.deliveryLocation}/></div><PackageSummary value={r}/>
          {Array.isArray(r.packedItems) && <div className="text-sm"><strong>Packed items</strong>{r.packedItems.map((item, i) => <p key={i}>{typeof item === "object" && item && !Array.isArray(item) ? `${String(item.name ?? "")} × ${String(item.quantity ?? "")}` : ""}</p>)}</div>}
          {r.declaredValuePaisa != null && <p className="text-sm">Declared value ₹{(r.declaredValuePaisa / 100).toFixed(2)} · Insurance {r.insuranceRequired ? `₹${((r.insurancePremiumPaisa ?? 0) / 100).toFixed(2)}` : "No"}</p>}
          {r.bookingMeta && typeof r.bookingMeta === "object" && !Array.isArray(r.bookingMeta) && <div className="text-sm">
            <p>Pickup contact {String(r.bookingMeta.pickupContactName ?? "")} · {String(r.bookingMeta.pickupContactPhone ?? "")}</p>
            <p>Recipient {String(r.bookingMeta.deliveryContactName ?? "")} · {String(r.bookingMeta.deliveryContactPhone ?? "")}</p>
            <p>Pickup date {String(r.bookingMeta.pickupDate ?? "")} · Invoice {String(r.bookingMeta.invoiceNumber || "—")} · E-way bill {String(r.bookingMeta.ewayBill || "—")}</p>
          </div>}
          <p className="my-2 whitespace-pre-wrap text-sm">{r.details}</p>
          {billing && isInstantRequest(billing, r.createdAt) && !r.shipment && (r.prepaymentLine
            ? <p className="text-sm">Prepayment invoice {r.prepaymentLine.invoice.number} · {r.prepaymentLine.invoice.status}</p>
            : isAdmin && r.goodsReviewedAt && (!billing.bizFlowConnection || r.bizFlowRequest?.quoteApprovedAt)
              ? <PrepaymentDraft requestId={r.id} bizFlow={!!billing.bizFlowConnection}/>
              : <p className="text-sm">Review contents and approve the rate before creating the prepayment invoice.</p>)}
          {r.shipment ? <p className="text-sm text-success">AWB {r.shipment.awb}</p> :
            !r.restrictedGoodsClear ? <p>Obtain a new request with the prohibited-goods declaration before booking.</p> :
            !r.goodsReviewedAt ? <ReviewManagedGoods requestId={r.id}/> :
            billing && isInstantRequest(billing, r.createdAt) && r.prepaymentLine?.invoice.status !== "PAID"
              ? <p className="text-sm">Do not book DTDC until payment is verified.</p> : <ConfirmRequest requestId={r.id}/>}</article>)}
        <Pagination basePath="/client-operations" pageParam="requestsPage" page={requestPage} total={requestTotal} pageSize={PAGE_SIZE} params={{ customer: customer.id, ...otherPages }} anchor="requests" />
      </section>
      <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Share booking documents</h2><ShareDocument customerId={customer.id}/></section>
      <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Correct unbilled package measurements</h2><CorrectMeasurements customerId={customer.id}/></section>
      {isAdmin && billing && <>
        <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Online agreements</h2>
          <ManagedAgreementControls customerId={customer.id} agreements={agreements}/></section>
        <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Billing settings and invoice drafts</h2><BillingSetup customerId={customer.id} customer={billing} rate={billing.managedRate} cycle={billing.managedBillingCycle} hasCutover={!!billing.managedBillingCutoverAt} bizFlow={!!billing.bizFlowConnection}/></section>
        <section id="invoices" className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Invoices</h2>{invoices.map(i => <details key={i.id} className="border-t border-border py-3"><summary className="cursor-pointer">{i.number} · {i.status}</summary><ManagedInvoiceView invoice={i} allowPrint/>
          {["ISSUED", "PAID"].includes(i.status) && <><SendInvoice id={i.id} hasPdf={Boolean(i.invoicePdfDriveFileId)}/>
            <ShareInvoiceWhatsApp id={i.id} hasPdf={Boolean(i.invoicePdfDriveFileId)}/></>}
          {i.paymentClaimRef && <p className="text-sm">Partner payment claim {i.paymentClaimMethod} · {i.paymentClaimRef} {i.status === "ISSUED" && "· Awaiting bank verification"}</p>}
          {i.status === "ISSUED" && !i.paymentClaimRef && <AnyPayInvoiceControls invoiceId={i.id} linked={!!i.accountingInvoiceId}/>}
          {["DRAFT", "REVIEW"].includes(i.status) && <InvoiceParticularsControls id={i.id} status={i.status} defaultState={String((i.billTo as Record<string, unknown>).gstin ?? "").slice(0, 2)} defaultEmail={String((i.billTo as Record<string, unknown>).email ?? billing.billingEmail ?? "")} eInvoiceRequested={(i.taxDetails as Record<string, unknown> | null)?.eInvoice === "required"} issuePending={(i.taxDetails as Record<string, unknown> | null)?.issuePending === true} missingLines={i.lines.filter(l => !l.deliveryAddress).map(l => ({ id: l.id, awb: l.awb }))}/>}
          <div className="mt-3 flex flex-wrap gap-3">{i.status === "DRAFT" && <InvoiceAction id={i.id} operation="DELETE"/>}{i.status === "ISSUED" && <>{!i.accountingSyncStarted && <InvoiceAction id={i.id} operation="PAID" bankVerification={!!billing.bizFlowConnection || i.lines.some(l => !!l.bookingRequestId)} claimRef={i.paymentClaimRef}/ >}{i.paymentClaimRef && <RejectPaymentClaim id={i.id}/>}</>}</div></details>)}<Pagination basePath="/client-operations" pageParam="invoicesPage" page={invoicePage} total={invoiceTotal} pageSize={PAGE_SIZE} params={{ customer: customer.id, ...otherPages }} anchor="invoices" /></section>
        <section id="notifications" className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Notification queue</h2><p className="mb-3 text-sm">The send button processes pending messages across all managed clients.</p><NotificationControls items={notifications}/><Pagination basePath="/client-operations" pageParam="notificationsPage" page={notificationPage} total={notificationTotal} pageSize={PAGE_SIZE} params={{ customer: customer.id, ...otherPages }} anchor="notifications" /></section>
      </>}
      <section id="shipments" className="rounded-card border border-border bg-surface p-5"><h2 className="h-section mb-4">Imported shipments</h2><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>AWB</th><th>Location</th><th>Booked</th><th>Status</th></tr></thead><tbody>{shipments.map(s => <tr key={s.id} className="border-t border-border"><td className="py-2">{s.awb}</td><td>{s.location.code}</td><td>{s.bookedAt.toISOString().slice(0,10)}</td><td>{s.status}</td></tr>)}</tbody></table></div><Pagination basePath="/client-operations" pageParam="shipmentsPage" page={shipmentPage} total={shipmentTotal} pageSize={PAGE_SIZE} params={{ customer: customer.id, ...otherPages }} anchor="shipments" /></section>
    </>}
  </div>;
}
