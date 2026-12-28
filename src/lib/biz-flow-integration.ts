import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { boxesSchema } from "@/lib/shipment-boxes";
import { validGstState } from "./gst-state-codes";

export function bizFlowAuthorized(header: string | null) {
  const expected = process.env.MY_BIZ_FLOW_INTEGRATION_KEY;
  if (!expected || expected.length < 32 || !header) return false;
  const a = Buffer.from(header), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
const required = (max: number) => z.string().trim().min(1).max(max);
export const partnerRefSchema = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
export const logisticsIdSchema = z.string().regex(/^ANL\d{4,8}$/);
export function isLocationId(value: string) { return /^ANL\d{4,8}-\d{3,6}$/.test(value); }
export const bizLocationSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{1,32}$/),
  name: required(100), address: required(500), city: required(100), pincode: z.string().regex(/^[1-9]\d{5}$/),
  state: z.string().trim().max(100).optional(),
  pickupEnabled: z.boolean(), deliveryEnabled: z.boolean(),
  contactName: z.string().trim().max(100).optional().default(""),
  contactPhone: z.string().trim().max(30).optional().default(""),
}).refine(l => (l.pickupEnabled || l.deliveryEnabled) && !isLocationId(l.code), "Select a location role and a code that is not a generated location ID.");
export const activationSchema = z.object({
  logisticsId: z.union([logisticsIdSchema, z.literal("")]).optional().default(""),
  billingEmail: z.string().trim().email().max(254).nullish(),
  partnerRef: partnerRefSchema, businessName: required(160), contactEmail: z.string().trim().email().max(254),
  contactPhone: required(30), billingAddress: required(500),
  billingStateCode: z.string().refine(validGstState, "Select a valid GST state code."),
  gstin: z.string().trim().toUpperCase().regex(/^$|^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/).optional().default(""),
  locations: z.array(bizLocationSchema).min(1).max(20),
}).refine(d => (!d.gstin || d.gstin.slice(0, 2) === d.billingStateCode) && new Set(d.locations.map(l => l.code)).size === d.locations.length &&
  d.locations.some(l => l.pickupEnabled) && d.locations.some(l => l.deliveryEnabled), "Provide unique locations with pickup and delivery coverage.");
export const shipmentContentsSchema = z.object({
  packedItems: z.array(z.object({ name: required(160), quantity: z.number().int().min(1).max(100000) })).min(1).max(50),
  declaredValuePaisa: z.number().int().min(1).max(1000000000),
  insuranceRequired: z.boolean(),
});
export const bookingMetaSchema = z.object({
  pickupContactName: required(100), pickupContactPhone: z.string().regex(/^(?:\+91)?[6-9]\d{9}$/),
  deliveryContactName: required(100), deliveryContactPhone: z.string().regex(/^(?:\+91)?[6-9]\d{9}$/),
  pickupDate: z.iso.date(), invoiceNumber: z.string().trim().max(100), ewayBill: z.string().regex(/^$|^\d{12}$/),
});
export function parseBookingMetaForm(form: FormData) {
  return bookingMetaSchema.parse(Object.fromEntries(["pickupContactName", "pickupContactPhone", "deliveryContactName",
    "deliveryContactPhone", "pickupDate", "invoiceNumber", "ewayBill"].map(key => [key, String(form.get(key) ?? "").trim()])));
}
export function insurancePremiumPaisa(valuePaisa: number, required: boolean) {
  return required ? Math.round(valuePaisa / 40) : 0;
}
export function parseShipmentContentsForm(form: FormData) {
  const lines = String(form.get("packedItems") ?? "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const packedItems = lines.map(line => {
    const separator = line.lastIndexOf("|");
    if (separator < 1) throw new Error("Enter each item as name | quantity.");
    return { name: line.slice(0, separator).trim(), quantity: Number(line.slice(separator + 1).trim()) };
  });
  const value = String(form.get("declaredValue") ?? "").trim();
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) throw new Error("Enter a valid shipment value in rupees.");
  const insurance = form.get("insuranceRequired");
  if (insurance !== "yes" && insurance !== "no") throw new Error("Confirm whether insurance is required.");
  return shipmentContentsSchema.parse({ packedItems, declaredValuePaisa: Math.round(Number(value) * 100), insuranceRequired: insurance === "yes" });
}
export const bizBookingSchema = z.object({
  boxes: boxesSchema.optional(),
  restrictedGoodsClear: z.literal(true),
  bookingMeta: bookingMetaSchema,
  partnerRef: partnerRefSchema, externalRef: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/),
  pickupCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{1,32}$/),
  deliveryCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{1,32}$/),
  details: z.string().trim().min(10).max(5000),
  weightKg: z.number().finite().positive().max(1000), lengthCm: z.number().finite().positive().max(500),
  breadthCm: z.number().finite().positive().max(500), heightCm: z.number().finite().positive().max(500),
}).merge(shipmentContentsSchema);
export function bizLocationSnapshot(l: { locationId?: string; code: string; name: string; address: string; city: string; pincode: string; state?: string | null; contactName: string | null; contactPhone: string | null }) {
  const { locationId, code, name, address, city, pincode, state, contactName, contactPhone } = l;
  return { ...(locationId ? { locationId } : {}), code, name, address, city, pincode, state: state ?? null, contactName, contactPhone };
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
