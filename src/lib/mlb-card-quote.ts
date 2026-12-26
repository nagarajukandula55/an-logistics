export type MlbSellRow = { lane: string; minWeightKg: number; maxWeightKg: number; weightBasis: string; sellRate: number };
export type MlbSellService = { service: string; source: string; rows: MlbSellRow[] };
export function quoteMlbCard(card: MlbSellService | undefined, lane: string, chargeableKg: number) {
  if (!card || !Number.isFinite(chargeableKg) || chargeableKg <= 0 || chargeableKg > 1000) throw new Error("Invalid service or chargeable weight.");
  const rows = card.rows.filter(r => r.lane === lane);
  if (!rows.length) throw new Error("No matching MLB lane.");
  let amount: number;
  if (card.service === "EXPRESS") {
    const flat = rows.filter(r => r.weightBasis === "FLAT" && chargeableKg <= r.maxWeightKg).sort((a,b) => a.maxWeightKg - b.maxWeightKg)[0];
    if (flat) amount = flat.sellRate;
    else {
      const base = rows.find(r => r.weightBasis === "FLAT" && r.maxWeightKg === 0.5);
      const extra = rows.find(r => r.weightBasis === "ADDITIONAL_500G");
      if (!base || !extra) throw new Error("No applicable Express weight band.");
      amount = base.sellRate + Math.ceil((chargeableKg - 0.5 - 1e-9) / 0.5) * extra.sellRate;
    }
  } else {
    const first = [...rows].sort((a,b) => a.minWeightKg - b.minWeightKg || a.maxWeightKg - b.maxWeightKg)[0];
    const minimum = first.minWeightKg === 0 && [3, 5].includes(first.maxWeightKg) ? first.maxWeightKg : Math.max(1, first.minWeightKg);
    const kg = Math.max(minimum, Math.ceil(chargeableKg - 1e-9));
    const row = rows.filter(r => ["UP_TO_BAND", "BAND", "PER_KG"].includes(r.weightBasis) &&
      kg >= r.minWeightKg && kg <= r.maxWeightKg).sort((a,b) => a.maxWeightKg - b.maxWeightKg)[0];
    if (!row) throw new Error("No applicable cargo weight band.");
    amount = row.sellRate * kg;
  }
  return { amountPaisa: Math.round(amount * 100), source: card.source, service: card.service, lane };
}
