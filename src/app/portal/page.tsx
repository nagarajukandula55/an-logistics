import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireCustomerSession } from "@/lib/customer-session";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody } from "@/components/ui/Card";
import { Badge, orderStatusTone, enumLabel } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { format } from "date-fns";

function bookingStateLabel(state: string | null) {
  if (state === "CONFIRMED") return "Courier booking confirmed";
  if (state === "MANUAL_REVIEW") return "Booking request under review";
  if (state === "RECONCILIATION_REQUIRED") return "Operations review required — do not resubmit";
  if (state === "SUBMITTING") return "Sending to courier";
  return "Booking request received";
}

export default async function PortalOrdersPage() {
  const { customerId } = await requireCustomerSession();

  const [orders, customer] = await Promise.all([prisma.order.findMany({
    where: { customerId },
    orderBy: { createdAt: "desc" },
    take: 50,
  }), prisma.customer.findUnique({ where: { id: customerId }, select: { logisticsId: true, accountType: true, resellerMarginType: true, resellerMarginValue: true, managedOperations: true } })]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Portal"
        title={customer?.accountType === "RESELLER" ? "Reseller workspace" : "Client workspace"}
        description={customer?.managedOperations ? "Open managed shipments to view DTDC updates, documents and booking requests." : customer?.accountType === "RESELLER" ? `Your customer prices include a ${customer.resellerMarginType === "PERCENT" ? `${customer.resellerMarginValue}%` : `₹${customer.resellerMarginValue.toFixed(2)}`} agreed margin.` : "Book and track shipments using your agreed customer rate card."}
        actions={
          <Link href={customer?.managedOperations ? "/portal/managed" : "/portal/book"} className="text-sm text-accent">
            {customer?.managedOperations ? "Managed shipments →" : "Book a shipment →"}
          </Link>
        }
      />
      {customer && <p className="text-sm">Logistics ID · <strong>{customer.logisticsId}</strong></p>}

      {orders.length === 0 ? (
        <EmptyState kind="empty" title="No shipments yet" description="Book your first shipment to see it here." />
      ) : (
        <Card>
          <CardBody className="p-0">
            <ul className="divide-y divide-border">
              {orders.map((order) => (
                <li key={order.id} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <Link href={`/portal/orders/${order.id}`} className="text-ink font-medium tabular hover:text-accent">
                      {order.trackingCode}
                    </Link>
                    {order.providerRef && <p className="text-sm">Courier docket: {order.providerRef}</p>}<p className="text-xs text-ink-2">{bookingStateLabel(order.bookingState)}</p>
                    {order.providerLabelUrl && <a href={order.providerLabelUrl} target="_blank" rel="noreferrer" className="text-sm text-accent underline">Open / print courier document</a>}
                    {order.bookingState === "RECONCILIATION_REQUIRED" && <p className="text-sm text-warning">Courier confirmation under review. Do not rebook.</p>}
                    <p className="text-xs text-ink-3">
                      {order.deliveryAddress} · {format(order.createdAt, "MMM d, yyyy")}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    {order.chargedAmount != null && <span className="tabular text-sm text-ink">₹{order.chargedAmount.toFixed(2)}</span>}
                    <Badge tone={orderStatusTone(order.status)}>{enumLabel(order.status)}</Badge>
                  </div>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
