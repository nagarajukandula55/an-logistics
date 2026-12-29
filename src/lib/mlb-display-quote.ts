export type DisplayRateRow = {
  lane: string;
  minWeightKg: number;
  maxWeightKg: number;
  weightBasis: string;
  sellRate: number;
};

const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/** Estimate from the displayed, conservative per-unit MLB reference rates. */
export function quoteMlbDisplay(rows: DisplayRateRow[], lane: string, weightKg: number) {
  if (!Number.isFinite(weightKg) || weightKg <= 0 || weightKg > 1000) return null;
  const laneRows = rows.filter((row) => row.lane === lane);
  const flat = laneRows.filter((row) => row.weightBasis === "FLAT")
    .sort((a, b) => a.maxWeightKg - b.maxWeightKg);
  if (flat.length) {
    const slab = flat.find((row) => weightKg > row.minWeightKg && weightKg <= row.maxWeightKg);
    if (slab) return { amount: slab.sellRate, billableKg: weightKg, detail: "Flat rate for the selected slab" };
    const base = flat.find((row) => row.maxWeightKg === 0.5);
    const extra = laneRows.find((row) => row.weightBasis === "ADDITIONAL_500G");
    if (!base || !extra || weightKg <= 0.5) return null;
    const units = Math.ceil((weightKg - 0.5 - 1e-9) / 0.5);
    return { amount: cents(base.sellRate + units * extra.sellRate), billableKg: weightKg, detail: "0.5 kg base + " + units + " additional 500 g unit(s)" };
  }
  const bands = laneRows.filter((row) => ["BAND", "PER_KG", "UP_TO_BAND"].includes(row.weightBasis))
    .sort((a, b) => a.minWeightKg - b.minWeightKg || a.maxWeightKg - b.maxWeightKg);
  if (!bands.length) return null;
  const first = bands[0];
  const minimum = first.minWeightKg === 0 && [3, 5].includes(first.maxWeightKg) ? first.maxWeightKg : Math.max(1, first.minWeightKg);
  const billableKg = Math.max(minimum, Math.ceil(weightKg - 1e-9));
  const band = bands.filter((row) => billableKg >= row.minWeightKg && billableKg <= row.maxWeightKg)
    .sort((a, b) => a.maxWeightKg - b.maxWeightKg)[0];
  return band ? { amount: cents(band.sellRate * billableKg), billableKg, detail: moneyText(band.sellRate) + " per kg × " + billableKg + " kg" } : null;
}

function moneyText(value: number) {
  return "₹" + value.toFixed(2);
}
