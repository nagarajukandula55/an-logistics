import "server-only";
import { prisma } from "@/lib/prisma";
import { fetchAgreementPdf, getZohoAccessToken } from "@/lib/agreements";
import { downloadFileFromGoogleDrive } from "@/lib/google-drive";
import { storeShipmentDocument } from "@/lib/managed-document-storage";
import { zohoSigners, zohoSubmissionActions } from "@/lib/zoho-sign-actions";
import { sendEmailWithResult } from "@/lib/email";
import { signingOrigin } from "@/lib/managed-signing-origin";

const envelopeName = (id: string) => `AN Logistics managed agreement ${id}`;
async function zoho() {
  const token = await getZohoAccessToken();
  if (!token) throw new Error("Configure Zoho Sign credentials first.");
  return { origin: `https://${process.env.ZOHO_SIGN_API_DOMAIN || "sign.zoho.in"}/api/v1/requests`,
    headers: { Authorization: `Zoho-oauthtoken ${token}` } };
}
async function remoteEnvelope(id: string) {
  const { origin, headers } = await zoho();
  const res = await fetch(`${origin}/${encodeURIComponent(id)}`, { headers, signal: AbortSignal.timeout(20000) });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.requests) throw new Error("Could not verify the Zoho envelope.");
  return body.requests as { request_name?: string; request_status?: string; actions?: unknown };
}
export async function sendManagedAgreement(id: string) {
  const a = await prisma.managedAgreement.findUnique({ where: { id } });
  if (!a || !["DRAFT", "SENDING"].includes(a.status)) throw new Error("Agreement is not ready to send.");
  const { origin, headers } = await zoho();
  const signers = zohoSigners({ name: a.signerName, email: a.signerEmail },
    a.countersignName && a.countersignEmail ? { name: a.countersignName, email: a.countersignEmail } : null, a.embeddedClient);
  let envelope = a.externalEnvelopeId;
  if (!envelope) {
    if (a.status === "SENDING") throw new Error("Upload outcome is uncertain. Reconcile the envelope in Zoho first.");
    const file = await downloadFileFromGoogleDrive(a.sourceDriveId);
    const claim = await prisma.managedAgreement.updateMany({ where: { id, status: "DRAFT" }, data: { status: "SENDING" } });
    if (!claim.count) throw new Error("Agreement is already being sent.");
    const form = new FormData();
    form.append("file", new Blob([file.bytes], { type: "application/pdf" }), "agreement.pdf");
    form.append("data", JSON.stringify({ requests: { request_name: envelopeName(id), is_sequential: true, expiration_days: 15, actions: signers } }));
    const res = await fetch(origin, { method: "POST", headers, body: form, signal: AbortSignal.timeout(30000) });
    const body = await res.json().catch(() => null);
    if (!res.ok || body?.status !== "success" || !body?.requests?.request_id)
      throw new Error("Upload was not confirmed. Reconcile the envelope in Zoho before retrying.");
    envelope = String(body.requests.request_id);
    await prisma.managedAgreement.update({ where: { id }, data: { externalEnvelopeId: envelope } });
  }
  const remote = await remoteEnvelope(envelope);
  if (remote.request_name !== envelopeName(id)) throw new Error("Zoho envelope does not match this agreement.");
  if (remote.request_status === "draft") {
    const actions = zohoSubmissionActions(remote.actions, signers);
    const form = new FormData(); form.append("data", JSON.stringify({ requests: { actions } }));
    const res = await fetch(`${origin}/${encodeURIComponent(envelope)}/submit`, { method: "POST", headers, body: form, signal: AbortSignal.timeout(30000) });
    const body = await res.json().catch(() => null);
    if (!res.ok || body?.status !== "success") throw new Error("Submission was not confirmed. Resume the same envelope after checking Zoho.");
  } else if (!["inprogress", "completed"].includes(remote.request_status ?? "")) throw new Error("Check the Zoho envelope status.");
  await prisma.managedAgreement.update({ where: { id }, data: { status: "SENT", sentAt: new Date() } });
  if ((await remoteEnvelope(envelope)).request_status === "completed") await completeManagedAgreement(id);
  if (a.embeddedClient) {
    try {
      const result = await sendEmailWithResult({ to: a.signerEmail, subject: "AN Logistics agreement ready to sign",
        html: `<p>Your agreement is ready. Sign in to the Logistics portal to review and sign it.</p><p><a href="${signingOrigin()}/portal/managed">Open Logistics portal</a></p>`,
        idempotencyKey: `managed-agreement-invite-${id}` });
      if (!result.ok) return "Agreement is ready in the portal. The notification email could not be confirmed.";
    } catch { return "Agreement is ready in the portal. The notification email could not be confirmed."; }
  }
}
export async function reconcileManagedAgreement(id: string, envelope: string) {
  if (!/^\d{1,30}$/.test(envelope)) throw new Error("Enter the Zoho request ID.");
  const remote = await remoteEnvelope(envelope);
  if (remote.request_name !== envelopeName(id)) throw new Error("Zoho envelope does not match this agreement.");
  const changed = await prisma.managedAgreement.updateMany({ where: { id, status: "SENDING", externalEnvelopeId: null }, data: { externalEnvelopeId: envelope } });
  if (!changed.count) throw new Error("Agreement cannot be reconciled.");
}
export async function completeManagedAgreement(id: string) {
  const a = await prisma.managedAgreement.findUnique({ where: { id } });
  if (!a || a.status === "SIGNED") return;
  if (!a.externalEnvelopeId || !["SENT", "SENDING"].includes(a.status)) throw new Error("No active envelope.");
  const remote = await remoteEnvelope(a.externalEnvelopeId);
  if (remote.request_name !== envelopeName(id) || remote.request_status !== "completed") throw new Error("Signing is not complete.");
  const pdf = await fetchAgreementPdf(a.externalEnvelopeId);
  if (!pdf?.subarray(0, 5).equals(Buffer.from("%PDF-"))) throw new Error("Signed PDF is unavailable.");
  const driveId = await storeShipmentDocument(`agreement-${id}-signed.pdf`, "application/pdf", Uint8Array.from(pdf).buffer);
  await prisma.managedAgreement.updateMany({ where: { id, status: { in: ["SENT", "SENDING"] } },
    data: { status: "SIGNED", signedAt: new Date(), signedDriveId: driveId } });
}
