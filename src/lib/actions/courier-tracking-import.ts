"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenantSession } from "@/lib/tenant";
import { readCourierTrackingRows, validateTrackingStep } from "@/lib/courier-tracking-import";

type Result = { ok: boolean; error?: string; count?: number; skipped?: number; samples?: string[] };

export async function importCourierTrackingAction(form: FormData): Promise<Result> {
  const { isStaff } = await requireTenantSession();
  if (!isStaff) return { ok: false, error: "Only operations staff can import courier tracking." };
  const file = form.get("file");
  if (!(file instanceof File) || !file.size || file.size > 4 * 1024 * 1024) return { ok: false, error: "Choose a CSV or XLSX file up to 4 MB." };
  const commit = form.get("commit") === "yes";
  try {
    const rows = readCourierTrackingRows(file.name, Buffer.from(await file.arrayBuffer()));
    const codes = [...new Set(rows.map(row => row.trackingCode))];
    const orders = await prisma.order.findMany({ where: { trackingCode: { in: codes } }, select: { id: true, trackingCode: true, status: true, createdAt: true, bookingState: true, courierPartnerId: true, statusEvents: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true, status: true } } } });
    const byCode = new Map(orders.map(order => [order.trackingCode, order]));
    const existingEvents = await prisma.orderStatusEvent.findMany({ where: { orderId: { in: orders.map(order => order.id) }, createdAt: { in: rows.map(row => row.eventAt) } }, select: { orderId: true, status: true, createdAt: true } });
    const existingKeys = new Set(existingEvents.map(event => `${event.orderId}|${event.status}|${event.createdAt.toISOString()}`));
    const state = new Map(orders.map(order => [order.trackingCode, { status: order.status, eventAt: order.statusEvents[0]?.createdAt ?? order.createdAt }]));
    const accepted: typeof rows = [];
    let skipped = 0;
    for (const row of [...rows].sort((a, b) => a.eventAt.getTime() - b.eventAt.getTime())) {
      const order = byCode.get(row.trackingCode);
      if (!order) throw new Error(`Row ${row.line}: tracking code not found.`);
      if (!order.courierPartnerId || order.bookingState !== "CONFIRMED") throw new Error(`Row ${row.line}: confirm this courier booking before importing tracking.`);
      if (existingKeys.has(`${order.id}|${row.status}|${row.eventAt.toISOString()}`)) { skipped++; continue; }
      const previous = state.get(row.trackingCode)!;
      if (previous.status === row.status && previous.eventAt.getTime() === row.eventAt.getTime()) { skipped++; continue; }
      const issue = validateTrackingStep(previous.status, row.status);
      if (issue) throw new Error(`Row ${row.line}: ${issue}`);
      if (row.eventAt < order.createdAt || row.eventAt < previous.eventAt) throw new Error(`Row ${row.line}: event_at precedes the shipment's latest event.`);
      accepted.push(row);
      state.set(row.trackingCode, { status: row.status, eventAt: row.eventAt });
    }
    if (!commit) return { ok: true, count: accepted.length, skipped, samples: accepted.slice(0, 8).map(row => `${row.trackingCode} → ${row.status.replaceAll("_", " ")} · ${row.eventAt.toISOString()}`) };
    await prisma.$transaction(async tx => {
      for (const row of accepted) {
        const order = byCode.get(row.trackingCode)!;
        const changed = await tx.order.updateMany({ where: { id: order.id, status: order.status, bookingState: "CONFIRMED" }, data: { status: row.status } });
        if (!changed.count) throw new Error(`Row ${row.line}: shipment changed after preview. Preview the file again.`);
        await tx.orderStatusEvent.create({ data: { orderId: order.id, status: row.status, createdAt: row.eventAt, note: row.note ?? (row.status === "DELIVERED" ? "Courier reported delivery; proof of delivery pending" : "Courier tracking import") } });
        order.status = row.status;
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120000 });
    revalidatePath("/orders");
    revalidatePath("/portal");
    for (const order of orders) if (accepted.some(row => row.trackingCode === order.trackingCode)) {
      revalidatePath(`/orders/${order.id}`);
      revalidatePath(`/portal/orders/${order.id}`);
      revalidatePath(`/track/${order.trackingCode}`);
    }
    return { ok: true, count: accepted.length, skipped };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not import tracking." };
  }
}
