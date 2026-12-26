import { timingSafeEqual } from "node:crypto";
import { activationSchema } from "./biz-flow-integration";
import { validGstin } from "./invoice-particulars";

export function externalSourceAllowed(source: string, supplied: string | null) {
  if (!/^[A-Z0-9_-]{1,40}$/.test(source) || ["DIRECT", "MY_BIZ_FLOW"].includes(source) || !supplied) return false;
  let keys: Record<string, unknown>;
  try { keys = JSON.parse(process.env.LOGISTICS_PARTNER_KEYS || "{}"); } catch { return false; }
  const expected = keys && Object.hasOwn(keys, source) ? keys[source] : null;
  if (typeof expected !== "string" || expected.length < 32) return false;
  const a = Buffer.from(expected), b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function parseExternalPartner(body: unknown) {
  const data = activationSchema.parse(body);
  if (data.gstin && !validGstin(data.gstin)) throw new Error("Invalid GSTIN.");
  return data;
}
