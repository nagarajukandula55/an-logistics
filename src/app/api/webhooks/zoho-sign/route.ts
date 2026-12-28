import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getZohoAccessToken, markAgreementSigned } from "@/lib/agreements";
import { completeManagedAgreement } from "@/lib/managed-agreements";

/**
 * Zoho Sign completion webhook. Configure the notify URL in Zoho Sign's
 * Settings -> Integrations -> Webhooks as:
 *   https://<your-deployment>/api/webhooks/zoho-sign?secret=<ZOHO_SIGN_WEBHOOK_SECRET>
 * The configured query secret is checked here. Zoho also supports optional
 * HMAC signing in its webhook security settings.
 */
export async function POST(req: Request) {
  const expectedSecret = process.env.ZOHO_SIGN_WEBHOOK_SECRET;
  const receivedSecret = new URL(req.url).searchParams.get("secret");
  if (!expectedSecret || receivedSecret !== expectedSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const raw = await req.text();
  const payload = (() => { try { return JSON.parse(raw); } catch { return null; } })();
  const rawId = payload?.requests?.request_id;
  // Zoho may send a numeric ID larger than Number.MAX_SAFE_INTEGER.
  const requestId = typeof rawId === "string" ? rawId : typeof rawId === "number"
    ? raw.match(/"request_id"\s*:\s*(\d+)/)?.[1] : undefined;
  const status: string | undefined = payload?.requests?.request_status;
  if (!requestId || !/^\d+$/.test(requestId) || !status) {
    return NextResponse.json({ success: false, message: "Missing request_id or request_status" }, { status: 400 });
  }

  if (status !== "completed") {
    return NextResponse.json({ success: true, ignored: true });
  }

  const agreement = await prisma.agreement.findFirst({ where: { externalEnvelopeId: requestId } });
  if (!agreement) {
    const managed = await prisma.managedAgreement.findUnique({ where: { externalEnvelopeId: requestId } });
    if (!managed) return NextResponse.json({ success: true, ignored: true, message: "No matching agreement for this request" });
    try { await completeManagedAgreement(managed.id); }
    catch { return NextResponse.json({ error: "Signed agreement could not be verified or archived." }, { status: 503 }); }
    return NextResponse.json({ success: true });
  }

  if (agreement.status === "SIGNED" || agreement.status === "VOID") return NextResponse.json({ success: true, ignored: true });
  const token = await getZohoAccessToken();
  if (!token) return NextResponse.json({error:"Signing verification unavailable"},{status:503});
  const domain = process.env.ZOHO_SIGN_API_DOMAIN || "sign.zoho.in";
  const verified = await fetch(`https://${domain}/api/v1/requests/${encodeURIComponent(requestId)}`, {headers:{Authorization:`Zoho-oauthtoken ${token}`},signal:AbortSignal.timeout(20000)});
  const remote = await verified.json().catch(()=>null);
  if(!verified.ok || remote?.requests?.request_status !== "completed") return NextResponse.json({error:"Completion not verified"},{status:409});
  await markAgreementSigned(agreement.id);
  return NextResponse.json({ success: true });
}
