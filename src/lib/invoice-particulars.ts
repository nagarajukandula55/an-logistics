import { GST_STATES, validGstState } from "./gst-state-codes";
import { z } from "zod";

export const gstinPattern = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export function validGstin(value: string) {
  if (!gstinPattern.test(value) || !validGstState(value.slice(0, 2))) return false;
  let factor = 2, sum = 0;
  for (let i = 13; i >= 0; i--) {
    const product = parseInt(value[i], 36) * factor;
    sum += Math.floor(product / 36) + product % 36;
    factor = 3 - factor;
  }
  return ((36 - sum % 36) % 36).toString(36).toUpperCase() === value[14];
}
export const invoiceReviewSchema = z.object({
  billingStateCode: z.string().refine(validGstState), placeOfSupplyCode: z.string().refine(validGstState),
  sacCode: z.string().regex(/^(?:\d{4}|\d{6}|\d{8})$/),
});
export function sellerInvoiceDetails(business: { name: string; legalName: string | null; gstin: string | null; state: string;
  addressLine1: string | null; addressLine2: string | null; city: string | null; pincode: string | null }) {
  const legalName = (business.legalName || business.name).trim(), gstin = business.gstin?.trim().toUpperCase();
  const address = [business.addressLine1, business.addressLine2, business.city, business.state, business.pincode].filter(Boolean).join(", ");
  if (!legalName || !business.addressLine1?.trim() || !gstin || !validGstin(gstin))
    throw new Error("Complete the seller legal name, registered address and GSTIN in Accounting before preparing invoices.");
  if (GST_STATES[gstin.slice(0, 2)]?.toLowerCase() !== business.state.trim().toLowerCase())
    throw new Error("Accounting business state must match its GSTIN.");
  return { name: "AN Logistics", subtitle: "a unit of AN Group", legalName, address, gstin, stateCode: gstin.slice(0, 2) };
}
export function invoiceTaxBreakdown(taxPaisa: number, sellerCode: string, supplyCode: string) {
  const intra = sellerCode === supplyCode;
  const cgst = intra ? Math.ceil(taxPaisa / 2) : 0;
  return { cgst, sgst: intra ? taxPaisa - cgst : 0, igst: intra ? 0 : taxPaisa };
}
export function stateLabel(code: string) { return `${GST_STATES[code] ?? "Unknown"} (${code})`; }
export function amountInWords(paisa: number) {
  if (!Number.isSafeInteger(paisa) || paisa < 0 || paisa > 2147483647) throw new Error("Invalid invoice amount.");
  const small = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  function words(n: number): string {
    if (n < 20) return small[n];
    if (n < 100) return [tens[Math.floor(n / 10)], n % 10 ? small[n % 10] : ""].filter(Boolean).join(" ");
    for (const [value, label] of [[10000000, "Crore"], [100000, "Lakh"], [1000, "Thousand"], [100, "Hundred"]] as const) {
      if (n >= value) return `${words(Math.floor(n / value))} ${label}${n % value ? ` ${words(n % value)}` : ""}`;
    }
    return "";
  }
  const rupees = Math.floor(paisa / 100), remainder = paisa % 100;
  return `Rupees ${words(rupees)}${remainder ? ` and ${words(remainder)} Paise` : ""} Only`;
}
export function invoiceShipmentSnapshots(details: unknown) {
  const d = details && typeof details === "object" && !Array.isArray(details) ? details as Record<string, unknown> : {};
  return z.array(z.object({ awb: z.string(), bookedDate: z.string(), destination: z.string(), courierSurchargePaisa: z.number().int().nonnegative().optional() })).catch([]).parse(d.shipmentSnapshots);
}
export function invoiceDisplayDetails(details: unknown, seller: unknown, taxPaisa: number, lines: { amountPaisa: number; taxPaisa: number; taxBasisPoints: number }[] = []) {
  if (!details || typeof details !== "object" || !seller || typeof seller !== "object") return null;
  const d = details as Record<string, unknown>, s = seller as Record<string, unknown>;
  if (typeof d.placeOfSupplyCode !== "string" || typeof s.stateCode !== "string") return null;
  const groups = new Map<number, { rate: number; taxable: number; tax: number }>();
  for (const line of lines) {
    const group = groups.get(line.taxBasisPoints) ?? { rate: line.taxBasisPoints / 100, taxable: 0, tax: 0 };
    group.taxable += line.amountPaisa; group.tax += line.taxPaisa; groups.set(line.taxBasisPoints, group);
  }
  const intra = s.stateCode === d.placeOfSupplyCode;
  const taxRows = [...groups.values()].map(g => ({ ...g, cgstRate: intra ? g.rate / 2 : 0, sgstRate: intra ? g.rate / 2 : 0,
    igstRate: intra ? 0 : g.rate, ...invoiceTaxBreakdown(g.tax, s.stateCode as string, d.placeOfSupplyCode as string) }));
  const totals = taxRows.length ? taxRows.reduce((a, r) => ({ cgst: a.cgst + r.cgst, sgst: a.sgst + r.sgst, igst: a.igst + r.igst }),
    { cgst: 0, sgst: 0, igst: 0 }) : invoiceTaxBreakdown(taxPaisa, s.stateCode, d.placeOfSupplyCode);
  return { sacCode: String(d.sacCode ?? ""), placeOfSupply: stateLabel(d.placeOfSupplyCode), sellerState: stateLabel(s.stateCode),
    buyerState: stateLabel(String(d.billingStateCode ?? "")), reverseCharge: Boolean(d.reverseCharge),
    billingPeriod: typeof d.billingFrom === "string" && typeof d.billingTo === "string" ? `${d.billingFrom} to ${d.billingTo}` : null,
    shipments: invoiceShipmentSnapshots(d),
    signatory: String(s.signatory ?? ""), irn: typeof d.irn === "string" ? d.irn : null,
    signedQr: typeof d.signedQr === "string" && d.signedQr.startsWith("data:image/png;base64,") ? d.signedQr : null,
    ...totals, taxRows };
}
