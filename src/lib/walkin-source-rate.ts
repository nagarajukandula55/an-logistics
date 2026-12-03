export type SourceRateRow = {
  lane: string;
  minWeightKg: number;
  maxWeightKg: number;
  weightBasis: string;
  costPrice: number;
};

const cents = (amount: number) => Math.round(amount * 100) / 100;

/** Workbook pickup: per charged kg with a minimum per consignment. */
export function priorityPickupCost(weightKg: number, perKg: number | null, minimum: number | null): number {
  if (perKg == null) return 0;
  return cents(Math.max(minimum ?? 0, Math.ceil(weightKg - 1e-9) * perKg));
}

/** Priority Dox: up to 250 g, up to 500 g, then each additional 500 g. */
export function priorityDoxCost(rows: SourceRateRow[], lane: string, weightKg: number): number | null {
  const selected = rows.filter(row => row.lane === lane);
  const base250 = selected.find(row => row.weightBasis === "FLAT" && row.maxWeightKg === 0.25);
  const base500 = selected.find(row => row.weightBasis === "FLAT" && row.maxWeightKg === 0.5);
  const additional = selected.find(row => row.weightBasis === "ADDITIONAL_500G");
  if (weightKg <= 0.25) return base250 ? cents(base250.costPrice) : null;
  if (weightKg <= 0.5) return base500 ? cents(base500.costPrice) : null;
  if (!base500 || !additional) return null;
  return cents(base500.costPrice + Math.ceil((weightKg - 0.5 - 1e-9) / 0.5) * additional.costPrice);
}

/** Priority Non-dox workbook bands are per-kg rates, with a 3 kg minimum. */
export function priorityNonDoxCost(rows: SourceRateRow[], lane: string, weightKg: number): number | null {
  const billedKg = Math.max(3, Math.ceil(weightKg - 1e-9));
  const band = rows.find(row => row.lane === lane && ["BAND", "PER_KG"].includes(row.weightBasis) && billedKg >= row.minWeightKg && billedKg <= row.maxWeightKg);
  return band ? cents(billedKg * band.costPrice) : null;
}

export function priorityCost(rows: SourceRateRow[], shipmentType: "DOC" | "NON_DOC", lane: string, weightKg: number) {
  return shipmentType === "DOC" ? priorityDoxCost(rows, lane, weightKg) : priorityNonDoxCost(rows, lane, weightKg);
}
