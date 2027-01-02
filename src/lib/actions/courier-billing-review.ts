"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenantSession } from "@/lib/tenant";
import { isGoogleDriveConfigured } from "@/lib/google-drive";
import { importBytesAsManagedFile } from "@/lib/managed-files";
import { determineZone } from "@/lib/zone";
import { getSellPrice, getSignedCustomerSellPrice } from "@/lib/sell-pricing";
import { getCourierBillingReview, readCourierBillRows, type CourierBillingReview } from "@/lib/courier-billing-review";

type PreviewRow = { trackingCode: string; bookedWeightKg: number | null; billedWeightKg: number; bookedCustomerAmount: number | null; proposedCustomerAmount: number; courierCharge: number; surcharge: number; shipmentType: string; warning: string };
type Result = { ok: boolean; error?: string; rows?: PreviewRow[]; count?: number };

async function requireBillingAdmin() {
  const { session, isStaff } = await requireTenantSession();
  if (!isStaff || session.user.role !== "ADMIN") throw new Error("Only an internal administrator can reconcile courier billing.");
}

export async function analyzeCourierBillAction(form: FormData): Promise<Result> {
  await requireBillingAdmin();
  const file = form.get("file");
  if (!(file instanceof File) || !file.size || file.size > 4 * 1024 * 1024) return { ok: false, error: "Choose a CSV or XLSX courier bill up to 4 MB." };
  const commit = form.get("commit") === "yes";
  try {
    const fileBytes = await file.arrayBuffer();
    const bytes = Buffer.from(fileBytes);
    const rows = readCourierBillRows(file.name, bytes);
    const orders = await prisma.order.findMany({ where: { trackingCode: { in: rows.map(row => row.trackingCode) } }, select: { id: true, trackingCode: true, tenantId: true, customerId: true, customer: { select: { accountType: true, resellerMarginType: true, resellerMarginValue: true } }, courierPartnerId: true, providerRef: true, pickupPincode: true, deliveryPincode: true, shipmentDetails: true, weightKg: true, chargedAmount: true, invoiceLineItems: { select: { id: true }, take: 1 }, updatedAt: true } });
    const byCode = new Map(orders.map(order => [order.trackingCode, order]));
    const analyzed: { order: typeof orders[number]; review: CourierBillingReview; preview: PreviewRow }[] = [];
    for (const row of rows) {
      const order = byCode.get(row.trackingCode);
      if (!order?.courierPartnerId) throw new Error(`Row ${row.line}: courier shipment not found.`);
      if (order.invoiceLineItems.length) throw new Error(`Row ${row.line}: shipment is already invoiced. Correct the invoice first.`);
      if (row.providerRef && row.providerRef !== order.providerRef) throw new Error(`Row ${row.line}: courier docket does not match this shipment.`);
      if (!order.pickupPincode || !order.deliveryPincode) throw new Error(`Row ${row.line}: shipment needs both pincodes for rate review.`);
      const bookedType = (order.shipmentDetails as { shipmentType?: string } | null)?.shipmentType ?? null;
      const rawType = row.shipmentType ?? bookedType;
      const shipmentType = rawType === "DOC" || rawType === "NON_DOC" ? rawType : null;
      const typeMismatch = Boolean(row.shipmentType && bookedType && row.shipmentType !== bookedType);
      const zone = determineZone(order.pickupPincode, order.deliveryPincode);
      const signed = await getSignedCustomerSellPrice(order.customerId, zone, row.billedWeightKg, shipmentType);
      const rate = signed?.hasSignedAgreement ? signed.price > 0 ? signed : null : await getSellPrice(order.tenantId, zone, row.billedWeightKg, order.customerId, null, order.courierPartnerId, shipmentType);
      if (!rate || rate.price <= 0) throw new Error(`Row ${row.line}: no agreed customer rate covers ${zone}, ${row.billedWeightKg} kg. Resolve the rate card before billing.`);
      const details = order.shipmentDetails as { chargeableWeightKg?: number } | null;
      const margin = signed?.hasSignedAgreement || order.customer.accountType !== "RESELLER" ? 0 : order.customer.resellerMarginType === "PERCENT" ? rate.price * order.customer.resellerMarginValue / 100 : order.customer.resellerMarginValue;
      const proposedCustomerAmount = Math.round((rate.price + margin) * 100) / 100;
      const review: CourierBillingReview = { status: "PENDING", sourceFile: file.name, sourceFileId: "", billedAt: row.billedAt.toISOString(), billedWeightKg: row.billedWeightKg, courierCharge: row.courierCharge, surcharge: row.surcharge, shipmentType: row.shipmentType, proposedCustomerAmount, note: row.note };
      analyzed.push({ order, review, preview: { trackingCode: row.trackingCode, bookedWeightKg: details?.chargeableWeightKg ?? order.weightKg, billedWeightKg: row.billedWeightKg, bookedCustomerAmount: order.chargedAmount, proposedCustomerAmount, courierCharge: row.courierCharge, surcharge: row.surcharge, shipmentType: row.shipmentType ?? bookedType ?? "Unknown", warning: typeMismatch ? "Shipment type differs from booking" : row.billedWeightKg !== (details?.chargeableWeightKg ?? order.weightKg) ? "Weight differs from booking" : "" } });
    }
    if (!commit) return { ok: true, rows: analyzed.map(item => item.preview), count: analyzed.length };
    if (!isGoogleDriveConfigured()) return { ok: false, error: "Google Drive storage is not configured in this deployment." };
    const source = await importBytesAsManagedFile({ name: `courier-bill-${file.name}`, mimeType: file.name.toLowerCase().endsWith(".csv") ? "text/csv" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", bytes: fileBytes, category: "OTHER" });
    await prisma.$transaction(async tx => {
      for (const { order, review } of analyzed) {
        const details = order.shipmentDetails && typeof order.shipmentDetails === "object" && !Array.isArray(order.shipmentDetails) ? order.shipmentDetails as Record<string, unknown> : {};
        const changed = await tx.order.updateMany({ where: { id: order.id, updatedAt: order.updatedAt, invoiceLineItems: { none: {} } }, data: { shipmentDetails: { ...details, billingReview: { ...review, sourceFileId: source.id } } as Prisma.InputJsonObject } });
        if (!changed.count) throw new Error(`${order.trackingCode} changed during import. Review the file again.`);
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120000 });
    revalidatePath("/billing/courier-bills");
    revalidatePath("/billing/invoices");
    return { ok: true, count: analyzed.length };
  } catch (error) { return { ok: false, error: error instanceof Error ? error.message : "Could not analyze the courier bill." }; }
}

export async function approveCourierBillLineAction(form: FormData): Promise<Result> {
  await requireBillingAdmin();
  const orderId = String(form.get("orderId") ?? "");
  const approvedCustomerAmount = Number(form.get("approvedCustomerAmount"));
  if (!Number.isFinite(approvedCustomerAmount) || approvedCustomerAmount < 0 || approvedCustomerAmount > 10_000_000) return { ok: false, error: "Enter a valid customer amount." };
  try {
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true, shipmentDetails: true, updatedAt: true, invoiceLineItems: { select: { id: true }, take: 1 } } });
    const review = getCourierBillingReview(order?.shipmentDetails);
    if (!order || !review || order.invoiceLineItems.length) return { ok: false, error: "Pending, unbilled courier bill line not found." };
    const details = order.shipmentDetails as Record<string, unknown>;
    const changed = await prisma.order.updateMany({ where: { id: orderId, updatedAt: order.updatedAt, invoiceLineItems: { none: {} } }, data: { shipmentDetails: { ...details, billingReview: { ...review, status: "APPROVED", approvedCustomerAmount: Math.round(approvedCustomerAmount * 100) / 100, approvedAt: new Date().toISOString() } } as Prisma.InputJsonObject } });
    if (!changed.count) return { ok: false, error: "Shipment changed. Reload and approve again." };
    revalidatePath("/billing/courier-bills");
    revalidatePath("/billing/invoices");
    return { ok: true };
  } catch (error) { return { ok: false, error: error instanceof Error ? error.message : "Could not approve bill line." }; }
}
