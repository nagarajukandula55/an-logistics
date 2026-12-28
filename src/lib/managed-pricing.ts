import { boxWeights, storedBoxes } from "@/lib/shipment-boxes";
export type ManagedRateValues = { stepKg: number; divisor: number; pricePerStepPaisa: number; taxBasisPoints: number };
export type MeasuredPackage = { weightKg: number | null; lengthCm: number | null; breadthCm: number | null; heightCm: number | null; boxes?: unknown };
export function priceManagedShipment(p: MeasuredPackage, rate: ManagedRateValues) {
  if (!Number.isFinite(rate.stepKg) || rate.stepKg <= 0 || !Number.isInteger(rate.divisor) || rate.divisor <= 0 || !Number.isInteger(rate.pricePerStepPaisa) || rate.pricePerStepPaisa < 0 || !Number.isInteger(rate.taxBasisPoints) || rate.taxBasisPoints < 0 || rate.taxBasisPoints > 10000) throw new Error("Invalid package measurements or rate.");
  const weight = boxWeights(storedBoxes(p), rate.divisor).chargeableKg;
  const steps = Math.ceil(weight / rate.stepKg - 1e-9);
  const amountPaisa = steps * rate.pricePerStepPaisa;
  const taxPaisa = Math.round(amountPaisa * rate.taxBasisPoints / 10000);
  if (![steps, amountPaisa, taxPaisa, amountPaisa + taxPaisa].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647)) throw new Error("Invoice amount exceeds the supported limit.");
  return { chargeableKg: Number((steps * rate.stepKg).toFixed(6)), steps, amountPaisa, taxPaisa };
}
export function billingPeriod(from: string, to: string) {
  const parse = (s: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error("Enter valid billing dates.");
    const day = new Date(s + "T00:00:00Z");
    if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== s) throw new Error("Enter valid billing dates.");
    return new Date(s + "T00:00:00+05:30");
  };
  const start = parse(from), end = new Date(parse(to).getTime() + 86400000);
  if (start >= end) throw new Error("End date must be on or after start date.");
  return { start, end };
}
export function validateManagedPeriod(cycle: "PER_SHIPMENT" | "FORTNIGHTLY" | "MONTHLY", from: string, to: string) {
  billingPeriod(from, to);
  if (cycle === "PER_SHIPMENT") throw new Error("Use per-consignment invoicing.");
  const [year, month, day] = from.split("-").map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const end = String(last).padStart(2, "0");
  const prefix = from.slice(0, 7);
  const valid = cycle === "MONTHLY" ? day === 1 && to === `${prefix}-${end}`
    : (day === 1 && to === `${prefix}-15`) || (day === 16 && to === `${prefix}-${end}`);
  if (!valid) throw new Error(cycle === "MONTHLY" ? "Select a complete calendar month." : "Select days 1–15 or 16–month end.");
}
export function formatPaisa(paisa: number) { return (paisa / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
