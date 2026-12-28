import "server-only";
import { prisma } from "@/lib/prisma";
import { getZohoAccessToken } from "@/lib/agreements";
import { requireCustomerSession } from "@/lib/customer-session";
import { signingOrigin } from "@/lib/managed-signing-origin";

export async function authorizedEmbeddedAgreement(id: string) {
  const { customerId, session } = await requireCustomerSession();
  const [user, agreement] = await Promise.all([
    prisma.user.findUnique({ where: { id: session.user.id }, select: { email: true, customerId: true, isActive: true } }),
    prisma.managedAgreement.findFirst({ where: { id, customerId, embeddedClient: true } }),
  ]);
  if (!user?.isActive || user.customerId !== customerId || !agreement || user.email.trim().toLowerCase() !== agreement.signerEmail.trim().toLowerCase()) {
    throw new Error("This agreement is not available to your login.");
  }
  return agreement;
}

export async function getManagedSigningUrl(id: string) {
  const a = await authorizedEmbeddedAgreement(id);
  if (a.status !== "SENT" || !a.externalEnvelopeId) throw new Error("This agreement is not ready for signing.");
  const token = await getZohoAccessToken();
  if (!token) throw new Error("Zoho Sign is unavailable.");
  const domain = process.env.ZOHO_SIGN_API_DOMAIN || "sign.zoho.in";
  const base = `https://${domain}/api/v1/requests/${encodeURIComponent(a.externalEnvelopeId)}`;
  const headers = { Authorization: `Zoho-oauthtoken ${token}` };
  const response = await fetch(base, { headers, cache: "no-store", signal: AbortSignal.timeout(20000) });
  const body = await response.json().catch(() => null);
  const remote = body?.requests;
  if (!response.ok || remote?.request_name !== `AN Logistics managed agreement ${id}` || remote.request_status !== "inprogress") {
    throw new Error("The signing request is no longer available. Refresh its status.");
  }
  const action = Array.isArray(remote.actions) && remote.actions.find((item: { recipient_email?: string; action_type?: string; is_embedded?: boolean }) =>
    item.action_type === "SIGN" && item.is_embedded === true && item.recipient_email?.trim().toLowerCase() === a.signerEmail.trim().toLowerCase());
  if (!action?.action_id || !/^\d+$/.test(String(action.action_id))) throw new Error("The embedded signer could not be verified.");
  const host = signingOrigin();
  const linkResponse = await fetch(`${base}/actions/${action.action_id}/embedtoken?${new URLSearchParams({ host })}`, {
    method: "POST", headers, cache: "no-store", signal: AbortSignal.timeout(20000),
  });
  const link = await linkResponse.json().catch(() => null);
  if (!linkResponse.ok || link?.status !== "success" || typeof link.sign_url !== "string") throw new Error("Could not open Zoho signing. Please try again.");
  const url = new URL(link.sign_url);
  if (url.protocol !== "https:" || url.hostname !== domain || url.username || url.password) throw new Error("Unexpected signing address.");
  return url.toString();
}
