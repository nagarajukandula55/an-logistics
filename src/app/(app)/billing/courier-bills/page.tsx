import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireTenantSession } from "@/lib/tenant";
import { getCourierBillingReview } from "@/lib/courier-billing-review";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination, parsePage } from "@/components/ui/Pagination";
import { BillUploadForm } from "./BillUploadForm";
import { BillLineApproval } from "./BillLineApproval";

const PAGE_SIZE = 25;
const signed = (value: number, unit: "kg" | "₹") => `${value > 0 ? "+" : ""}${unit === "₹" ? "₹" : ""}${value.toFixed(2)}${unit === "kg" ? " kg" : ""}`;
export default async function CourierBillsPage({ searchParams }: { searchParams: Promise<{ page?: string; state?: string }> }) {
  const { session, isStaff } = await requireTenantSession();
  if (!isStaff || session.user.role !== "ADMIN") redirect("/billing/invoices");
  const params = await searchParams;
  const state = params.state === "APPROVED" ? "APPROVED" : "PENDING";
  const where = { shipmentDetails: { path: ["billingReview", "status"], equals: state }, invoiceLineItems: { none: {} } } as const;
  const total = await prisma.order.count({ where });
  const page = Math.min(parsePage(params.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const orders = await prisma.order.findMany({ where, include: { customer: { select: { name: true } } }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE });
  return <div className="space-y-6"><PageHeader eyebrow="Billing" title="Courier bill review" description="Analyze the carrier bill, approve customer amounts, then create an invoice." />
    <BillUploadForm />
    <div className="space-y-3"><div className="flex flex-wrap items-center gap-3"><h2 className="h-section">Review lines</h2><Link href="/billing/courier-bills?state=PENDING" className="text-sm text-accent underline">Pending</Link><Link href="/billing/courier-bills?state=APPROVED" className="text-sm text-accent underline">Approved</Link><Link href="/billing/invoices" className="text-sm text-accent underline">Create customer invoice</Link></div>
      <div className="overflow-x-auto rounded-card border border-border bg-surface"><table className="w-full text-sm"><thead><tr className="text-left"><th className="p-3">Shipment / customer</th><th className="p-3">Weight kg</th><th className="p-3">Courier bill</th><th className="p-3">Customer charge</th><th className="p-3">Review</th></tr></thead><tbody>{orders.map(order => { const review = getCourierBillingReview(order.shipmentDetails); if (!review) return null; const booked = (order.shipmentDetails as { chargeableWeightKg?: number } | null)?.chargeableWeightKg ?? order.weightKg; return <tr key={order.id} className="border-t border-border"><td className="p-3"><Link className="text-accent underline" href={`/orders/${order.id}`}>{order.trackingCode}</Link><br />{order.customer.name}<br /><a className="text-xs text-accent underline" href={`/api/files/${review.sourceFileId}`} target="_blank" rel="noreferrer">Source bill</a></td><td className="p-3">Booked {booked ?? "—"}<br />Billed {review.billedWeightKg}<br />{booked != null && <span className="font-medium">Difference {signed(review.billedWeightKg - booked, "kg")}</span>}</td><td className="p-3">₹{review.courierCharge.toFixed(2)} + ₹{review.surcharge.toFixed(2)} surcharge</td><td className="p-3">Proposed ₹{review.proposedCustomerAmount.toFixed(2)}<br />Booked {order.chargedAmount == null ? "—" : `₹${order.chargedAmount.toFixed(2)}`}<br />{order.chargedAmount != null && <span className="font-medium">Difference {signed(review.proposedCustomerAmount - order.chargedAmount, "₹")}</span>}</td><td className="p-3">{state === "PENDING" ? <BillLineApproval orderId={order.id} proposed={review.proposedCustomerAmount} /> : `Approved ₹${review.approvedCustomerAmount?.toFixed(2) ?? "—"}`}</td></tr>; })}</tbody></table>{!orders.length && <p className="p-4 text-sm text-ink-2">No {state.toLowerCase()} bill lines.</p>}</div>
      <Pagination basePath="/billing/courier-bills" page={page} total={total} pageSize={PAGE_SIZE} params={{ state }} />
    </div>
  </div>;
}
