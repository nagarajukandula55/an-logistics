"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireTenantSession } from "@/lib/tenant";
import { isGoogleDriveConfigured } from "@/lib/google-drive";
import { importBytesAsManagedFile } from "@/lib/managed-files";

export async function uploadCourierDocumentAction(form: FormData): Promise<{ ok: boolean; error?: string }> {
  const { isStaff } = await requireTenantSession();
  if (!isStaff) return { ok: false, error: "Only operations staff can upload courier documents." };
  const orderId = String(form.get("orderId") ?? "");
  const file = form.get("document");
  if (!(file instanceof File) || !file.size) return { ok: false, error: "Choose a PDF or image." };
  if (file.size > 25 * 1024 * 1024) return { ok: false, error: "The document must be 25 MB or smaller." };
  if (file.type !== "application/pdf" && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) return { ok: false, error: "Upload a PDF, JPG, PNG, or WebP file." };
  if (!isGoogleDriveConfigured()) return { ok: false, error: "Google Drive document storage is not configured in this deployment." };
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true, trackingCode: true, customerId: true, courierPartnerId: true, bookingState: true } });
  if (!order?.courierPartnerId || order.bookingState !== "CONFIRMED") return { ok: false, error: "Confirm the courier docket before uploading its document." };
  try {
    const uploaded = await importBytesAsManagedFile({ name: `${order.trackingCode}-${file.name}`, mimeType: file.type, bytes: await file.arrayBuffer(), category: "COURIER_DOCUMENT", orderId, customerId: order.customerId });
    await prisma.order.update({ where: { id: orderId }, data: { providerLabelUrl: `/api/files/${uploaded.id}` } });
  } catch (error) {
    console.error("[courier-documents] upload failed:", error);
    return { ok: false, error: error instanceof Error ? error.message : "Could not upload courier document." };
  }
  revalidatePath(`/orders/${orderId}`);
  revalidatePath(`/portal/orders/${orderId}`);
  revalidatePath("/portal");
  return { ok: true };
}
