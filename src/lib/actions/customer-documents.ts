"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireCustomerSession } from "@/lib/customer-session";
import { isGoogleDriveConfigured } from "@/lib/google-drive";
import { importBytesAsManagedFile } from "@/lib/managed-files";

const schema = z.object({ orderId: z.string().min(1) });

export async function uploadCustomerOrderDocumentAction(formData: FormData): Promise<{ ok: boolean; error?: string; fileName?: string }> {
  const { customerId } = await requireCustomerSession();
  const parsed = schema.safeParse({ orderId: formData.get("orderId") });
  if (!parsed.success) return { ok: false, error: "Shipment not found." };

  const file = formData.get("document");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a document first." };
  if (file.size > 25 * 1024 * 1024) return { ok: false, error: "Documents must be 25 MB or smaller." };
  if (!file.type || (!file.type.startsWith("image/") && !["application/pdf", "text/plain", "text/csv", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"].includes(file.type))) {
    return { ok: false, error: "Upload a PDF, image, Word, Excel, CSV, or text document." };
  }
  if (!isGoogleDriveConfigured()) return { ok: false, error: "Document storage is not configured yet. Please contact AN Logistics operations." };

  const order = await prisma.order.findFirst({ where: { id: parsed.data.orderId, customerId }, select: { id: true, trackingCode: true } });
  if (!order) return { ok: false, error: "Shipment not found." };

  try {
    await importBytesAsManagedFile({
      name: `${order.trackingCode}-${file.name}`,
      mimeType: file.type,
      bytes: await file.arrayBuffer(),
      category: "OTHER",
      orderId: order.id,
      customerId,
    });
  } catch (error) {
    console.error("[customer-documents] upload failed:", error);
    return { ok: false, error: error instanceof Error ? error.message : "The document could not be uploaded." };
  }

  revalidatePath(`/portal/orders/${order.id}`);
  revalidatePath("/portal");
  return { ok: true, fileName: file.name };
}
