import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireManagedOperations } from "@/lib/managed-access";
import { BookingDocuments, ConfirmRequest, ReviewManagedGoods } from "@/components/ManagedForms";
import { LocationSummary } from "@/components/LocationSummary";
import { PackageSummary } from "@/components/PackageSummary";

export const dynamic = "force-dynamic";
const pageSize = 25;
export default async function BookingRequestsPage({ searchParams }: { searchParams: Promise<{ status?: string; search?: string; page?: string }> }) {
  const { session } = await requireManagedOperations();
  const params = await searchParams;
  const status = ["REQUESTED", "CONFIRMED", "ALL"].includes(params.status ?? "") ? params.status! : "REQUESTED";
  const search = (params.search ?? "").trim().slice(0, 100);
  const page = Math.max(1, Math.min(100000, Number.parseInt(params.page ?? "1", 10) || 1));
  const base: Prisma.ManagedBookingRequestWhereInput = { customer: { managedOperations: true, isActive: true },
    ...(search ? { OR: [{ customer: { name: { contains: search, mode: "insensitive" } } },
      { customer: { logisticsId: { contains: search, mode: "insensitive" } } },
      { shipment: { awb: { contains: search, mode: "insensitive" } } }] } : {}) };
  const where = { ...base, ...(status === "ALL" ? {} : { status }) };
  const [requested, confirmed, total, requests] = await Promise.all([
    prisma.managedBookingRequest.count({ where: { ...base, status: "REQUESTED" } }),
    prisma.managedBookingRequest.count({ where: { ...base, status: "CONFIRMED" } }),
    prisma.managedBookingRequest.count({ where }),
    prisma.managedBookingRequest.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize,
      include: { customer: { select: { id: true, name: true, logisticsId: true } }, location: true, deliveryLocation: true,
        bizFlowRequest: { select: { partnerRef: true, quoteApprovedAt: true } },
        shipment: { select: { awb: true, status: true, documents: { select: { id: true, name: true }, orderBy: { createdAt: "desc" } } } } } }),
  ]);
  const href = (nextStatus: string, nextPage = 1) => `/booking-requests?${new URLSearchParams({ status: nextStatus, ...(search ? { search } : {}), page: String(nextPage) })}`;
  return <div className="mx-auto max-w-6xl space-y-5">
    <header><p className="eyebrow">Operations</p><h1 className="h-page">Booking requests</h1>
      <p className="mt-2 text-sm text-ink-2">Review requests across clients. Open a client record for locations, imports, billing and full history.</p></header>
    <nav aria-label="Request status" className="flex flex-wrap gap-2">
      {[["REQUESTED", `Awaiting action (${requested})`], ["CONFIRMED", `Confirmed (${confirmed})`], ["ALL", "All requests"]].map(([key, text]) =>
        <Link key={key} href={href(key)} aria-current={status === key ? "page" : undefined} className={`rounded-control border px-3 py-2 text-sm ${status === key ? "border-accent bg-accent-soft text-accent font-semibold" : "border-border bg-surface"}`}>{text}</Link>)}
    </nav>
    <form action="/booking-requests" className="flex flex-wrap gap-2"><input type="hidden" name="status" value={status}/>
      <input name="search" className="input max-w-sm" defaultValue={search} placeholder="Client, Logistics ID or AWB" aria-label="Search requests"/>
      <button className="rounded-control border border-border bg-surface px-4 py-2 text-sm">Search</button></form>
    {!requests.length && <p className="rounded-card border border-border bg-surface p-5 text-sm">No matching booking requests.</p>}
    {requests.map(r => <article key={r.id} id={`request-${r.id}`} className="space-y-3 rounded-card border border-border bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="h-section">{r.customer.name} · {r.customer.logisticsId}</h2>
        <p className="text-sm text-ink-2">{r.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} · {r.status === "REQUESTED" ? "Awaiting action" : r.status}</p></div>
        <Link className="text-accent underline text-sm" href={`/client-operations?customer=${encodeURIComponent(r.customer.id)}`}>Client record</Link></div>
      <div className="grid gap-3 sm:grid-cols-2"><LocationSummary label="Pickup" value={r.pickupSnapshot ?? r.location}/><LocationSummary label="Delivery" value={r.deliverySnapshot ?? r.deliveryLocation}/></div>
      <PackageSummary value={r}/><p className="whitespace-pre-wrap text-sm">{r.details}</p>
      {Array.isArray(r.packedItems) && <p className="text-sm">Contents · {r.packedItems.map(item => typeof item === "object" && item && !Array.isArray(item) ? `${String(item.name ?? "")} × ${String(item.quantity ?? "")}` : "").join(", ")}</p>}
      {r.declaredValuePaisa != null && <p className="text-sm">Declared value ₹{(r.declaredValuePaisa / 100).toFixed(2)} · Insurance {r.insuranceRequired ? "requested" : "not requested"}</p>}
      {r.bookingMeta && typeof r.bookingMeta === "object" && !Array.isArray(r.bookingMeta) && <div className="text-sm text-ink-2">
        <p>Pickup contact · {String(r.bookingMeta.pickupContactName ?? "")} · {String(r.bookingMeta.pickupContactPhone ?? "")}</p>
        <p>Delivery contact · {String(r.bookingMeta.deliveryContactName ?? "")} · {String(r.bookingMeta.deliveryContactPhone ?? "")}</p>
        <p>Pickup date · {String(r.bookingMeta.pickupDate ?? "—")} · Invoice {String(r.bookingMeta.invoiceNumber || "—")} · E-way bill {String(r.bookingMeta.ewayBill || "—")}</p>
      </div>}
      {r.status === "REQUESTED" && (!r.restrictedGoodsClear ? <p className="text-danger text-sm">A new request with the prohibited-goods declaration is required.</p> :
        !r.goodsReviewedAt ? <ReviewManagedGoods requestId={r.id}/> : <><p className="text-sm text-success">Contents reviewed. Book with DTDC and import the AWB for this client, then confirm below.</p>
          <Link className="text-accent underline text-sm" href={`/client-operations?customer=${encodeURIComponent(r.customer.id)}#import-dtdc`}>Open client’s DTDC import</Link><ConfirmRequest requestId={r.id}/></>)}
      {r.shipment && <><p className="text-sm font-medium">DTDC AWB {r.shipment.awb} · Shipment {r.shipment.status.replaceAll("_", " ")}</p>
        {session.user.role === "ADMIN" && r.bizFlowRequest && <p className="text-sm"><Link className="text-accent underline" href={`/biz-flow-partners#partner-${encodeURIComponent(r.bizFlowRequest.partnerRef)}`}>
          {r.bizFlowRequest.quoteApprovedAt ? "Review approved pricing" : "Review My Biz Flow pricing"}</Link></p>}
        <BookingDocuments customerId={r.customer.id} awb={r.shipment.awb} documents={r.shipment.documents}/></>}
    </article>)}
    <div className="flex items-center gap-4 text-sm">{page > 1 && <Link className="text-accent underline" href={href(status, page - 1)}>Previous</Link>}
      <span>Page {page} · {total} requests</span>{page * pageSize < total && <Link className="text-accent underline" href={href(status, page + 1)}>Next</Link>}</div>
  </div>;
}
