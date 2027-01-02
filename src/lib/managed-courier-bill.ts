import { importDate, readManagedImport } from "@/lib/managed-import";

export const billFields = ["awb", "billed_weight_kg", "courier_charge", "surcharge", "billed_at", "note"] as const;
export type BillField = typeof billFields[number];
export type ManagedCourierBill = {
  status: "PENDING" | "APPROVED"; sourceFile: string; sourceHash: string; sourceFileId: string;
  courier: string; billedWeightKg: number; courierChargePaisa: number; surchargePaisa: number;
  billedAt: string; note: string; approvedSurchargePaisa?: number; approvalNote?: string; approvedAt?: string;
  quoteApprovedAt?: string; quoteBilledWeightKg?: number;
};
const aliases: Record<BillField, string[]> = {
  awb: ["awb", "awb_no", "awb_number", "tracking_code", "tracking_number", "docket_no"],
  billed_weight_kg: ["billed_weight_kg", "billed_weight", "chargeable_weight", "chargeable_weight_kg"],
  courier_charge: ["courier_charge", "freight", "freight_charge", "basic_freight"],
  surcharge: ["surcharge", "surcharges", "fuel_surcharge"],
  billed_at: ["billed_at", "invoice_date", "bill_date"],
  note: ["note", "remarks", "description"],
};
export function defaultBillMapping(headers: string[]) {
  return Object.fromEntries(billFields.map(field => [field, aliases[field].find(h => headers.includes(h)) ?? ""])) as Record<BillField, string>;
}
export function readManagedCourierBill(name: string, bytes: Buffer, rawMapping?: string) {
  const rows = readManagedImport(name, bytes);
  const headers = Object.keys(rows[0] ?? {});
  const mapping = rawMapping ? JSON.parse(rawMapping) as Record<BillField, string> : defaultBillMapping(headers);
  const selected = billFields.map(f => mapping[f]).filter(Boolean);
  if (new Set(selected).size !== selected.length || selected.some(h => !headers.includes(h))) throw new Error("Map each file column at most once.");
  for (const f of ["awb", "billed_weight_kg", "courier_charge", "billed_at"] as const)
    if (!mapping[f]) throw new Error(`Map the ${f} column.`);
  const seen = new Set<string>();
  return rows.map((row, i) => {
    const value = (field: BillField) => row[mapping[field]]?.trim() ?? "";
    const awb = value("awb").toUpperCase();
    if (!/^[A-Z0-9_-]{3,80}$/.test(awb) || seen.has(awb)) throw new Error(`Row ${i + 2}: invalid or duplicate AWB.`);
    seen.add(awb);
    const weight = Number(value("billed_weight_kg"));
    const money = (field: BillField) => {
      const v = value(field);
      if (!v && field === "surcharge") return 0;
      if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(v)) throw new Error(`Row ${i + 2}: invalid ${field}.`);
      return Math.round(Number(v) * 100);
    };
    const date = importDate(value("billed_at"));
    if (!Number.isFinite(weight) || weight <= 0 || weight > 1000 || !date || date.getTime() > Date.now() + 86400000)
      throw new Error(`Row ${i + 2}: invalid billed weight or date.`);
    const note = value("note");
    if (note.length > 500) throw new Error(`Row ${i + 2}: note is too long.`);
    return { awb, billedWeightKg: weight, courierChargePaisa: money("courier_charge"), surchargePaisa: money("surcharge"), billedAt: date.toISOString(), note };
  });
}
export function getManagedCourierBill(review: unknown): ManagedCourierBill | null {
  if (!review || typeof review !== "object" || Array.isArray(review)) return null;
  const bill = (review as Record<string, unknown>).courierBill as ManagedCourierBill | undefined;
  return bill && (bill.status === "PENDING" || bill.status === "APPROVED") &&
    Number.isFinite(bill.billedWeightKg) && Number.isSafeInteger(bill.surchargePaisa) ? bill : null;
}
export function approvedBillWeight(bill: ManagedCourierBill, stepKg: number) {
  if (bill.status !== "APPROVED" || !Number.isFinite(stepKg) || stepKg <= 0) throw new Error("Approve the courier bill first.");
  return Math.ceil(bill.billedWeightKg / stepKg - 1e-9);
}
