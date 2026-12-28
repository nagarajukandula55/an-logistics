import { downloadFileFromGoogleDrive, uploadFileToGoogleDrive } from "@/lib/google-drive";

export async function storeShipmentDocument(name: string, mimeType: string, bytes: ArrayBuffer) {
  const file = await uploadFileToGoogleDrive({ name, mimeType, bytes });
  return file.id;
}

// Legacy database bytes remain readable until an administrator verifies their migration.
export async function readShipmentDocument(doc: { driveFileId: string | null; bytes: Uint8Array | null }) {
  if (doc.driveFileId) return (await downloadFileFromGoogleDrive(doc.driveFileId)).bytes;
  if (doc.bytes) return new Uint8Array(doc.bytes).buffer;
  throw new Error("Document storage is unavailable.");
}

export async function hydrateInvoiceDriveAssets(details: unknown) {
  if (!details || typeof details !== "object" || Array.isArray(details)) return details;
  const data = details as Record<string, unknown>;
  if (typeof data.signedQrDriveFileId !== "string" || !data.signedQrDriveFileId) return details;
  const file = await downloadFileFromGoogleDrive(data.signedQrDriveFileId);
  return { ...data, signedQr: `data:image/png;base64,${Buffer.from(file.bytes).toString("base64")}` };
}
