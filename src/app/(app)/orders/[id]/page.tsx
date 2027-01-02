import { notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Badge, orderStatusTone, orderStatusLabel } from "@/components/ui/Badge";
import { format } from "date-fns";
import { OrderStatus } from "@prisma/client";
import { DispatchPanel } from "./DispatchPanel";
import { CourierAssignPanel } from "./CourierAssignPanel";
import { StatusControls } from "./StatusControls";
import { PodPanel } from "./PodPanel";
import { requireTenantSession } from "@/lib/tenant";
import { ManualBookingPanel } from "./ManualBookingPanel";
import { CourierDocumentUpload } from "./CourierDocumentUpload";

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { tenantId, isStaff } = await requireTenantSession();

  const order = await prisma.order.findFirst({
    where: isStaff ? { id } : { id, tenantId },
    include: {
      customer: true,
      driver: { include: { user: true } },
      vehicle: true,
      courierPartner: true,
      courierBranch: true,
      tenant: true,
      statusEvents: { orderBy: { createdAt: "desc" } },
      proofOfDelivery: true,
      managedFiles: { orderBy: { createdAt: "desc" } },
    },
  });

  if (!order) notFound();

  const walletDebit = await prisma.walletTransaction.findFirst({ where: { orderId: order.id, type: "DEBIT" }, select: { id: true } });
  const cancellationBlocked = Boolean(order.courierPartnerId || order.providerRef || order.bookingState || (order.walletDebitAmount ?? 0) > 0 || walletDebit);

  // Fleet offered for dispatch belongs to the order's own tenant, not
  // necessarily the acting staff user's tenant.
  const orderTenantId = order.tenantId;
  const availableDrivers = await prisma.driver.findMany({
    where: { tenantId: orderTenantId, status: "AVAILABLE", user: { isActive: true } },
    include: { user: true },
    orderBy: { createdAt: "asc" },
  });
  const availableVehicles = await prisma.vehicle.findMany({
    where: { tenantId: orderTenantId, status: "AVAILABLE" },
    orderBy: { createdAt: "asc" },
  });

  const needsDispatch = order.status === OrderStatus.CREATED && !order.driverId && !order.courierPartnerId;
  const showPod = order.status === OrderStatus.OUT_FOR_DELIVERY;

  return (
    <div>
      <PageHeader
        eyebrow="Order"
        title={order.trackingCode}
        description={isStaff ? `${order.customer.name} · ${order.tenant?.name ?? "Unknown tenant"}` : order.customer.name}
        actions={<Badge tone={orderStatusTone(order.status)}>{orderStatusLabel(order.status)}</Badge>}
      />

      {order.shipmentDetails && <section className="bg-surface border border-border rounded-xl p-5 mb-6"><h2 className="h-section">Pickup and package details</h2><p className="text-sm my-2">Courier booking: {order.bookingState} · Docket: {order.providerRef || "Not issued"}</p><dl className="grid sm:grid-cols-3 gap-3 text-sm">{Object.entries(order.shipmentDetails as Record<string,unknown>).filter(([, value]) => value != null && typeof value !== "object").map(([key,value])=><div key={key}><dt className="text-ink-2">{key.replace(/([A-Z])/g," $1")}</dt><dd>{String(value)}</dd></div>)}</dl></section>}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 flex flex-col gap-6">
          <Card>
            <CardHeader>
              <h2 className="h-section">Route</h2>
            </CardHeader>
            <CardBody className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div>
                <p className="eyebrow mb-1">Pickup</p>
                <p className="text-sm text-ink">{order.pickupAddress}</p>
                <p className="text-sm text-ink-2 mt-1">
                  {order.pickupContactName} · {order.pickupContactPhone}
                </p>
              </div>
              <div>
                <p className="eyebrow mb-1">Delivery</p>
                <p className="text-sm text-ink">{order.deliveryAddress}</p>
                <p className="text-sm text-ink-2 mt-1">
                  {order.deliveryContactName} · {order.deliveryContactPhone}
                </p>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="h-section">Package</h2>
            </CardHeader>
            <CardBody className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
              <div>
                <p className="text-ink-3">Weight</p>
                <p className="text-ink tabular">{order.weightKg ? `${order.weightKg} kg` : "—"}</p>
              </div>
              <div>
                <p className="text-ink-3">Volumetric weight</p>
                <p className="text-ink tabular">{typeof (order.shipmentDetails as Record<string, unknown> | null)?.volumetricWeightKg === "number" ? `${(order.shipmentDetails as Record<string, number>).volumetricWeightKg} kg` : "—"}</p>
              </div>
              <div>
                <p className="text-ink-3">Chargeable weight</p>
                <p className="text-ink tabular">{typeof (order.shipmentDetails as Record<string, unknown> | null)?.chargeableWeightKg === "number" ? `${(order.shipmentDetails as Record<string, number>).chargeableWeightKg} kg` : order.weightKg ? `${order.weightKg} kg` : "—"}</p>
              </div>
              <div>
                <p className="text-ink-3">COD amount</p>
                <p className="text-ink tabular">{order.codAmount ? `₹${order.codAmount.toFixed(2)}` : "—"}</p>
              </div>
              <div>
                <p className="text-ink-3">Description</p>
                <p className="text-ink">{order.packageDescription ?? "—"}</p>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="h-section">Status timeline</h2>
            </CardHeader>
            <CardBody>
              <ol className="flex flex-col gap-4">
                {order.statusEvents.map((event) => (
                  <li key={event.id} className="flex gap-3">
                    <div className="flex flex-col items-center pt-1">
                      <span className="size-2 rounded-full bg-accent" />
                      <span className="w-px flex-1 bg-border" />
                    </div>
                    <div className="pb-1">
                      <div className="flex items-center gap-2">
                        <Badge tone={orderStatusTone(event.status)}>{orderStatusLabel(event.status)}</Badge>
                        <span className="text-xs text-ink-3 tabular">{format(event.createdAt, "MMM d, yyyy HH:mm")}</span>
                      </div>
                      {event.note && <p className="text-sm text-ink-2 mt-1">{event.note}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </CardBody>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <h2 className="h-section">Assignment</h2>
            </CardHeader>
            <CardBody>
              {order.driver ? (
                <div className="flex flex-col gap-2 text-sm">
                  <div>
                    <p className="text-ink-3">Driver</p>
                    <p className="text-ink">{order.driver.user.name}</p>
                    <p className="text-ink-3">{order.driver.phone}</p>
                  </div>
                  {order.vehicle && (
                    <div>
                      <p className="text-ink-3">Vehicle</p>
                      <p className="text-ink">
                        {order.vehicle.registration} <span className="text-ink-3">({order.vehicle.type})</span>
                      </p>
                    </div>
                  )}
                </div>
              ) : order.courierPartner ? (
                <div className="flex flex-col gap-2 text-sm">
                  <div>
                    <p className="text-ink-3">Courier partner</p>
                    <p className="text-ink">{order.courierPartner.name}</p>
                    {order.courierBranch && <p className="text-ink-3">{order.courierBranch.name}</p>}
                  </div>
                  {order.platformFeeAmount != null && (
                    <div>
                      <p className="text-ink-3">Platform fee</p>
                      <p className="text-ink tabular">₹{order.platformFeeAmount.toFixed(2)}</p>
                    </div>
                  )}
                  {(order.bookingState === "MANUAL_REVIEW" || order.bookingState === "RECONCILIATION_REQUIRED" || (order.bookingState === null && order.courierPartner.integrationType === "MANUAL")) && <ManualBookingPanel orderId={order.id} currentState={order.bookingState} />}
                  {order.bookingState === "CONFIRMED" && isStaff && <CourierDocumentUpload orderId={order.id} />}
                </div>
              ) : needsDispatch ? (
                <div className="flex flex-col gap-6">
                  <div>
                    <p className="eyebrow mb-2">Self fleet</p>
                    <DispatchPanel orderId={order.id} drivers={availableDrivers} vehicles={availableVehicles} />
                  </div>
                  <div className="border-t border-border pt-4">
                    <p className="eyebrow mb-2">Courier partner</p>
                    <CourierAssignPanel orderId={order.id} deliveryPincode={order.deliveryPincode} />
                  </div>
                </div>
              ) : (
                <p className="text-sm text-ink-3">Not assigned.</p>
              )}
            </CardBody>
          </Card>

          {(order.status === OrderStatus.CREATED || order.driver || order.courierPartner) && !showPod && order.status !== OrderStatus.DELIVERED && order.status !== OrderStatus.FAILED && order.status !== OrderStatus.CANCELLED && (
            <Card>
              <CardHeader>
                <h2 className="h-section">Advance status</h2>
              </CardHeader>
              <CardBody>
                {order.courierPartnerId && order.status === OrderStatus.ASSIGNED && order.bookingState !== "CONFIRMED"
                  ? <p className="text-sm text-ink-2">Confirm the courier booking and docket before marking pickup.</p>
                  : <StatusControls orderId={order.id} currentStatus={order.status} cancellationBlocked={cancellationBlocked} />}
              </CardBody>
            </Card>
          )}

          {showPod && (
            <Card>
              <CardHeader>
                <h2 className="h-section">Proof of delivery</h2>
              </CardHeader>
              <CardBody>
                <PodPanel orderId={order.id} />
              </CardBody>
            </Card>
          )}

          {order.proofOfDelivery && (
            <Card>
              <CardHeader>
                <h2 className="h-section">Delivery confirmation</h2>
              </CardHeader>
              <CardBody className="text-sm flex flex-col gap-1">
                <p className="text-ink">
                  Signed by <span className="font-medium">{order.proofOfDelivery.signedByName}</span>
                </p>
                {order.proofOfDelivery.notes && <p className="text-ink-2">{order.proofOfDelivery.notes}</p>}
                {order.proofOfDelivery.photoUrl && <a href={order.proofOfDelivery.photoUrl} target="_blank" rel="noreferrer" className="text-accent underline">Open POD evidence</a>}
                <p className="text-ink-3 tabular text-xs">{format(order.proofOfDelivery.createdAt, "MMM d, yyyy HH:mm")}</p>
              </CardBody>
            </Card>
          )}

          <Card>
            <CardHeader><h2 className="h-section">Shipment documents</h2></CardHeader>
            <CardBody>
              {order.managedFiles.length ? <ul className="flex flex-col gap-2">{order.managedFiles.map((file) => <li key={file.id}><a href={`/api/files/${file.id}`} target="_blank" rel="noreferrer" className="text-sm text-accent underline">{file.originalName}</a><span className="ml-2 text-xs text-ink-3">{file.category.replaceAll("_", " ")}</span></li>)}</ul> : <p className="text-sm text-ink-3">No customer documents uploaded yet.</p>}
            </CardBody>
          </Card>
          <Card>
            <CardBody className="text-sm">
              <p className="text-ink-3">Public tracking link</p>
              <Link href={`/track/${order.trackingCode}`} className="text-accent break-all" target="_blank">
                /track/{order.trackingCode}
              </Link>
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
