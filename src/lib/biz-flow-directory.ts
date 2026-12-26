import { z } from "zod";

export const bizDirectoryPartnerSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
  businessName: z.string().min(1).max(160),
  businessEmail: z.string().email().max(254),
  businessContact: z.string().max(30),
  addressLine: z.string().max(500),
  city: z.string().max(100),
  state: z.string().max(100),
  pincode: z.string(),
  gstin: z.string().nullable(),
});
export type BizDirectoryPartner = z.infer<typeof bizDirectoryPartnerSchema>;

export async function fetchBizDirectory(params: { id?: string; search?: string; cursor?: string }) {
  const key = process.env.MY_BIZ_FLOW_INTEGRATION_KEY;
  let origin: string;
  try {
    const url = new URL(process.env.MY_BIZ_FLOW_PUBLIC_URL || "");
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error();
    origin = url.origin;
  } catch { throw new Error("Configure the My Biz Flow HTTPS URL in Logistics."); }
  if (!key || key.length < 32) throw new Error("Configure the My Biz Flow integration key in Logistics.");
  const url = new URL("/api/integrations/an-logistics/partners", origin);
  for (const [name, value] of Object.entries(params)) if (value) url.searchParams.set(name, value);
  const response = await fetch(url, { headers: { "x-biz-flow-key": key }, cache: "no-store",
    redirect: "error", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("My Biz Flow partner directory is unavailable. Check the integration configuration.");
  return response.json() as Promise<unknown>;
}

export async function getBizDirectoryPartner(id: string) {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new Error("Invalid partner ID.");
  const data = z.object({ partner: bizDirectoryPartnerSchema }).parse(await fetchBizDirectory({ id }));
  if (data.partner.id !== id) throw new Error("Partner ID mismatch.");
  return data.partner;
}
