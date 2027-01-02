import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireCustomerSession } from "@/lib/customer-session";
import { PageHeader } from "@/components/ui/PageHeader";
import { Badge, orderStatusLabel, orderStatusTone } from "@/components/ui/Badge";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { CustomerOrderDocumentsPanel } from "./CustomerOrderDocumentsPanel";
import { getCourierBillingReview } from "@/lib/courier-billing-review";

function bookingLabel(state: string | null) {
  if (state === "CONFIRMED") return "Courier booking confirmed";
  if (state === "MANUAL_REVIEW") return "Booking request received — operations will confirm the docket";
  if (state === "RECONCILIATION_REQUIRED") return "Courier confirmation needs operations review — do not submit again";
  if (state === "SUBMITTING") return "Sending booking request to courier";
  return "Booking request received";
}

export default async function PortalOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { customerId } = await requireCustomerSession();
  const { id } = await params;
  const order = await prisma.order.findFirst({
    where: { id, customerId },
    include: { managedFiles: { orderBy: { createdAt: "desc" } }, statusEvents: { orderBy: { createdAt: "desc" } }, courierPartner: true, invoiceLineItems: { take: 1 } },
  });
  if (!order) notFound();
  const approvedBill = order.invoiceLineItems.length ? getCourierBillingReview(order.shipmentDetails) : null;

  return <div className="flex flex-col gap-6">
    <PageHeader eyebrow="Shipment" title={order.trackingCode} description={order.courierPartner?.name ? `Courier: ${order.courierPartner.name}` : "AN Logistics shipment"} actions={<Badge tone={orderStatusTone(order.status)}>{orderStatusLabel(order.status)}</Badge>} />
    <div className="rounded-card border border-accent/20 bg-accent-soft px-5 py-4 text-sm text-ink-2"><strong className="text-ink">Booking status:</strong> {bookingLabel(order.bookingState)}</div>
    <Card><CardHeader><h2 className="h-section">Rate and route</h2></CardHeader><CardBody className="grid gap-4 text-sm sm:grid-cols-2"><div><p className="text-ink-3">Pickup</p><p>{order.pickupAddress}</p><p className="text-ink-2">{order.pickupPincode ?? "—"}</p></div><div><p className="text-ink-3">Delivery</p><p>{order.deliveryAddress}</p><p className="text-ink-2">{order.deliveryPincode ?? "—"}</p></div><div><p className="text-ink-3">Booked shipping rate</p><p className="tabular">₹{(order.agreedPriceAmount ?? order.chargedAmount ?? 0).toFixed(2)}</p></div><div><p className="text-ink-3">Booked total including GST</p><p className="tabular">₹{(order.totalChargedAmount ?? order.chargedAmount ?? 0).toFixed(2)}</p></div>{approvedBill?.status === "APPROVED" && <div><p className="text-ink-3">Courier billed weight and reviewed customer rate</p><p className="tabular">{approvedBill.billedWeightKg} kg · ₹{approvedBill.approvedCustomerAmount?.toFixed(2)}</p></div>}</CardBody></Card>
    <Card><CardHeader><h2 className="h-section">Documents</h2></CardHeader><CardBody><div className="flex flex-col gap-3">{order.providerLabelUrl && !order.managedFiles.some(file => order.providerLabelUrl === `/api/files/${file.id}`) && <a href={order.providerLabelUrl} target="_blank" rel="noreferrer" className="text-accent underline">Open courier document / label</a>}{order.managedFiles.map((file) => <a key={file.id} href={`/api/files/${file.id}`} target="_blank" rel="noreferrer" className="flex items-center justify-between rounded-control border border-border px-3 py-2 text-sm hover:bg-surface-2"><span>{file.originalName}</span><span className="text-accent">Open</span></a>)}{!order.providerLabelUrl && !order.managedFiles.length && <p className="text-sm text-ink-3">No documents attached yet.</p>}</div></CardBody></Card>
    <Card><CardHeader><h2 className="h-section">Upload a document</h2></CardHeader><CardBody><CustomerOrderDocumentsPanel orderId={order.id} /></CardBody></Card>
    <Card><CardHeader><h2 className="h-section">Status timeline</h2></CardHeader><CardBody><ol className="flex flex-col gap-3">{order.statusEvents.map((event) => <li key={event.id} className="flex items-center gap-2 text-sm"><Badge tone={orderStatusTone(event.status)}>{orderStatusLabel(event.status)}</Badge><span className="text-ink-3">{event.note || "Status updated"} · {event.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</span></li>)}</ol></CardBody></Card>
    <Link href="/portal" className="text-sm text-accent">← Back to my orders</Link>
  </div>;
}
