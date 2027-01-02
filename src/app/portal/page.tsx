import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireCustomerSession } from "@/lib/customer-session";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody } from "@/components/ui/Card";
import { Badge, orderStatusTone, enumLabel } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { format } from "date-fns";
import { OrderStatus, type Prisma } from "@prisma/client";
import { Pagination, parsePage } from "@/components/ui/Pagination";

function bookingStateLabel(state: string | null) {
  if (state === "CONFIRMED") return "Courier booking confirmed";
  if (state === "MANUAL_REVIEW") return "Booking request under review";
  if (state === "RECONCILIATION_REQUIRED") return "Operations review required — do not resubmit";
  if (state === "SUBMITTING") return "Sending to courier";
  return "Booking request received";
}

const PAGE_SIZE = 20;

export default async function PortalOrdersPage({ searchParams }: { searchParams: Promise<{ page?: string; status?: string; q?: string }> }) {
  const { customerId } = await requireCustomerSession();
  const params = await searchParams;
  const status = Object.values(OrderStatus).includes(params.status as OrderStatus) ? params.status as OrderStatus : undefined;
  const q = params.q?.trim().slice(0, 100);
  const where: Prisma.OrderWhereInput = { customerId, ...(status ? { status } : {}), ...(q ? { OR: [{ trackingCode: { contains: q, mode: "insensitive" } }, { providerRef: { contains: q, mode: "insensitive" } }] } : {}) };

  const [orderCount, customer] = await Promise.all([prisma.order.count({ where }), prisma.customer.findUnique({ where: { id: customerId }, select: { logisticsId: true, accountType: true, resellerMarginType: true, resellerMarginValue: true, managedOperations: true } })]);
  const pageCount = Math.max(1, Math.ceil(orderCount / PAGE_SIZE));
  const currentPage = Math.min(parsePage(params.page), pageCount);
  const orders = await prisma.order.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (currentPage - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });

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
      <form action="/portal" className="flex flex-wrap items-center gap-2 text-sm"><input name="q" aria-label="Search shipments" defaultValue={q} placeholder="Tracking code or courier docket" className="min-w-56 rounded-control border border-border px-3 py-2"/><select name="status" aria-label="Shipment status" defaultValue={status ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All statuses</option>{Object.values(OrderStatus).map(item => <option key={item} value={item}>{enumLabel(item)}</option>)}</select><button className="rounded-control border border-border px-3 py-2 text-accent">Apply filters</button></form>

      {orderCount === 0 ? (
        <EmptyState kind="empty" title={q || status ? "No shipments match" : "No shipments yet"} description={q || status ? "Try another tracking code or status." : customer?.managedOperations ? "Open managed shipments to see your requests and courier updates." : "Book your first shipment to see it here."} />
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
      <Pagination basePath="/portal" page={currentPage} total={orderCount} pageSize={PAGE_SIZE} params={{ q, status }} />
    </div>
  );
}
