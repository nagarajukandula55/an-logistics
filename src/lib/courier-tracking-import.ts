import { OrderStatus } from "@prisma/client";
import { importDate, readManagedImport } from "@/lib/managed-import";

const rank: Partial<Record<OrderStatus, number>> = { CREATED: 0, ASSIGNED: 1, PICKED_UP: 2, IN_TRANSIT: 3, OUT_FOR_DELIVERY: 4, DELIVERED: 5, FAILED: 5 };
const aliases: Record<string, OrderStatus> = {
  BOOKED: OrderStatus.ASSIGNED,
  PICKUP: OrderStatus.PICKED_UP,
  SHIPPED: OrderStatus.IN_TRANSIT,
  DISPATCHED: OrderStatus.IN_TRANSIT,
  OUT_FOR_DELIVERY: OrderStatus.OUT_FOR_DELIVERY,
  DELIVERY_FAILED: OrderStatus.FAILED,
};

export type TrackingRow = { line: number; trackingCode: string; status: OrderStatus; eventAt: Date; note: string | null };
export function readCourierTrackingRows(name: string, bytes: Buffer): TrackingRow[] {
  const rows = readManagedImport(name, bytes);
  const seen = new Set<string>();
  return rows.map((row, index) => {
    const line = index + 2;
    const trackingCode = (row.tracking_code ?? "").trim().toUpperCase();
    if (!/^AN-[A-Z0-9]{6,40}$/.test(trackingCode)) throw new Error(`Row ${line}: enter a valid AN Logistics tracking_code.`);
    const raw = (row.status ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_");
    const status = aliases[raw] ?? (Object.values(OrderStatus).includes(raw as OrderStatus) ? raw as OrderStatus : null);
    if (!status || !new Set<OrderStatus>([OrderStatus.PICKED_UP, OrderStatus.IN_TRANSIT, OrderStatus.OUT_FOR_DELIVERY, OrderStatus.DELIVERED, OrderStatus.FAILED]).has(status)) {
      throw new Error(`Row ${line}: status must be PICKED_UP, IN_TRANSIT, OUT_FOR_DELIVERY, DELIVERED, or FAILED. Cancellation and returns need operations review.`);
    }
    const eventAt = importDate(row.event_at ?? "");
    if (!eventAt || eventAt.getTime() > Date.now() + 5 * 60_000) throw new Error(`Row ${line}: enter a valid past event_at (ISO date or timestamp).`);
    const note = (row.note ?? "").trim();
    if (note.length > 500) throw new Error(`Row ${line}: note must be 500 characters or fewer.`);
    const key = `${trackingCode}|${status}|${eventAt.toISOString()}`;
    if (seen.has(key)) throw new Error(`Row ${line}: duplicate tracking event in file.`);
    seen.add(key);
    return { line, trackingCode, status, eventAt, note: note || null };
  });
}

export function validateTrackingStep(current: OrderStatus, next: OrderStatus) {
  if (current === OrderStatus.CANCELLED || current === OrderStatus.DELIVERED || current === OrderStatus.FAILED) return "Shipment is already closed.";
  if (current === next) return "Already at this status.";
  if ((rank[next] ?? 0) <= (rank[current] ?? 0)) return "Status would move backwards.";
  return null;
}
