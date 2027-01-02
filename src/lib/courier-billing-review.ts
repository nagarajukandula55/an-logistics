import { readManagedImport, importDate } from "@/lib/managed-import";

export type CourierBillRow = { line: number; trackingCode: string; providerRef: string; billedWeightKg: number; courierCharge: number; surcharge: number; shipmentType: "DOC" | "NON_DOC" | null; billedAt: Date; note: string };
export type CourierBillingReview = { status: "PENDING" | "APPROVED"; sourceFile: string; sourceFileId: string; billedAt: string; billedWeightKg: number; courierCharge: number; surcharge: number; shipmentType: "DOC" | "NON_DOC" | null; proposedCustomerAmount: number; approvedCustomerAmount?: number; approvedAt?: string; note: string };

export function readCourierBillRows(name: string, bytes: Buffer): CourierBillRow[] {
  const rows = readManagedImport(name, bytes);
  const seen = new Set<string>();
  return rows.map((row, index) => {
    const line = index + 2;
    const trackingCode = (row.tracking_code ?? "").trim().toUpperCase();
    if (!/^AN-[A-Z0-9]{6,40}$/.test(trackingCode)) throw new Error(`Row ${line}: enter a valid tracking_code.`);
    if (seen.has(trackingCode)) throw new Error(`Row ${line}: duplicate shipment in this bill.`);
    seen.add(trackingCode);
    const billedWeightKg = Number(row.billed_weight_kg);
    const courierCharge = Number(row.courier_charge);
    const surcharge = row.surcharge ? Number(row.surcharge) : 0;
    if (!Number.isFinite(billedWeightKg) || billedWeightKg <= 0 || billedWeightKg > 1000) throw new Error(`Row ${line}: billed_weight_kg must be 0–1,000 kg.`);
    if (!row.courier_charge || ![courierCharge, surcharge].every(value => Number.isFinite(value) && value >= 0 && value <= 10_000_000)) throw new Error(`Row ${line}: courier_charge is required; charges must be nonnegative numbers.`);
    const billedAt = importDate(row.billed_at ?? "");
    if (!billedAt || billedAt.getTime() > Date.now() + 86_400_000) throw new Error(`Row ${line}: enter a valid billed_at date.`);
    const rawType = (row.shipment_type ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_");
    const shipmentType = rawType === "" ? null : rawType === "DOC" || rawType === "DOCUMENT" ? "DOC" : rawType === "NON_DOC" || rawType === "PARCEL" || rawType === "MATERIAL" ? "NON_DOC" : null;
    if (rawType && !shipmentType) throw new Error(`Row ${line}: shipment_type must be DOC or NON_DOC.`);
    const providerRef = (row.provider_ref ?? "").trim();
    const note = (row.note ?? "").trim();
    if (providerRef.length > 120 || note.length > 500) throw new Error(`Row ${line}: docket or note is too long.`);
    return { line, trackingCode, providerRef, billedWeightKg, courierCharge, surcharge, shipmentType, billedAt, note };
  });
}

export function getCourierBillingReview(details: unknown): CourierBillingReview | null {
  if (!details || typeof details !== "object" || Array.isArray(details)) return null;
  const value = (details as Record<string, unknown>).billingReview;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const review = value as CourierBillingReview;
  return (review.status === "PENDING" || review.status === "APPROVED") && Number.isFinite(review.billedWeightKg) && Number.isFinite(review.proposedCustomerAmount) && (review.status !== "APPROVED" || Number.isFinite(review.approvedCustomerAmount)) ? review : null;
}
