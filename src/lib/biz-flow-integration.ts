import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

export function bizFlowAuthorized(header: string | null) {
  const expected = process.env.MY_BIZ_FLOW_INTEGRATION_KEY;
  if (!expected || expected.length < 32 || !header) return false;
  const a = Buffer.from(header), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
const required = (max: number) => z.string().trim().min(1).max(max);
export const partnerRefSchema = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
export const bizLocationSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{1,32}$/),
  name: required(100), address: required(500), city: required(100), pincode: z.string().regex(/^[1-9]\d{5}$/),
  pickupEnabled: z.boolean(), deliveryEnabled: z.boolean(),
  contactName: z.string().trim().max(100).optional().default(""),
  contactPhone: z.string().trim().max(30).optional().default(""),
}).refine(l => l.pickupEnabled || l.deliveryEnabled, "Select a location role.");
export const activationSchema = z.object({
  partnerRef: partnerRefSchema, businessName: required(160), contactEmail: z.string().trim().email().max(254),
  contactPhone: required(30), billingAddress: required(500),
  gstin: z.string().trim().toUpperCase().regex(/^$|^[A-Z0-9]{15}$/).optional().default(""),
  locations: z.array(bizLocationSchema).min(2).max(20),
}).refine(d => new Set(d.locations.map(l => l.code)).size === d.locations.length &&
  d.locations.some(l => l.pickupEnabled) && d.locations.some(l => l.deliveryEnabled), "Provide unique locations with pickup and delivery coverage.");
export const bizBookingSchema = z.object({
  partnerRef: partnerRefSchema, externalRef: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/),
  pickupCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{1,32}$/),
  deliveryCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{1,32}$/),
  details: z.string().trim().min(10).max(5000),
  weightKg: z.number().finite().positive().max(1000), lengthCm: z.number().finite().positive().max(500),
  breadthCm: z.number().finite().positive().max(500), heightCm: z.number().finite().positive().max(500),
});
export function bizLocationSnapshot(l: { code: string; name: string; address: string; city: string; pincode: string; contactName: string | null; contactPhone: string | null }) {
  const { code, name, address, city, pincode, contactName, contactPhone } = l;
  return { code, name, address, city, pincode, contactName, contactPhone };
}
export async function readBizBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing body.");
  const chunks: Uint8Array[] = []; let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 32768) { await reader.cancel(); throw new Error("Request too large."); }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}
