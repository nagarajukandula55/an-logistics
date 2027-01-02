type AgreedRate = { zone: string; shipmentType?: string | null; minWeightKg: number; maxWeightKg: number; price: number };

/** A signed agreement is authoritative; any card drift stops booking. */
export function matchesSignedRateSnapshot(snapshot: unknown, activeSlabs: AgreedRate[]) {
  if (!Array.isArray(snapshot) || snapshot.length !== activeSlabs.length || !snapshot.length) return false;
  const valid = snapshot.every((rate: unknown): rate is AgreedRate => typeof rate === "object" && rate !== null &&
    typeof (rate as AgreedRate).zone === "string" && typeof (rate as AgreedRate).minWeightKg === "number" &&
    typeof (rate as AgreedRate).maxWeightKg === "number" && typeof (rate as AgreedRate).price === "number");
  if (!valid) return false;
  const key = (rate: AgreedRate) => `${rate.zone}|${rate.shipmentType ?? "ANY"}|${rate.minWeightKg}|${rate.maxWeightKg}|${rate.price}`;
  const cardKeys = activeSlabs.map(key).sort();
  return snapshot.map(key).sort().every((value: string, index: number) => value === cardKeys[index]);
}
