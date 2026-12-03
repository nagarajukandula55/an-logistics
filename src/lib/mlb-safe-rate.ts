/** Conservative per-unit selling reference for imported MLB schedules.
 * The pickup minimum belongs to a whole consignment. For per-kg bands we
 * allocate it across the lightest billable kg in that band, so lighter
 * consignments cannot consume more pickup cost than the rate allows.
 * A flat or additional-weight unit reserves the full minimum. This is a
 * deliberately conservative reference, reviewed before an agreement.
 */
export function mlbSafeSellRate(input: {
  costPrice: number; weightBasis: string; minWeightKg: number; maxWeightKg: number;
  pickupChargePerKg: number | null; pickupMinimumCharge: number | null;
  fuelSurchargePercent: number | null; includesFuelSurcharge: boolean;
  bookCost?: number | null;
}) {
  const cents = (amount: number) => Math.round((amount + Number.EPSILON) * 100) / 100;
  // Some imported bands include their lower edge (e.g. Priority 3-25 kg).
  // Round the lower edge down for a safe pickup allocation in either case.
  const billedMinKg = Math.max(1, Math.floor(input.minWeightKg));
  const pickupAtMin = input.pickupChargePerKg == null ? 0 : Math.max(input.pickupMinimumCharge ?? 0, billedMinKg * input.pickupChargePerKg);
  const perKg = ["BAND", "PER_KG", "UP_TO_BAND"].includes(input.weightBasis);
  const pickupReserve = perKg ? pickupAtMin / billedMinKg : Math.max(input.pickupMinimumCharge ?? 0, input.pickupChargePerKg == null ? 0 : Math.ceil(input.maxWeightKg) * input.pickupChargePerKg);
  const bookReserve = perKg ? (input.bookCost ?? 0) / billedMinKg : input.bookCost ?? 0;
  // The imported costPrice already includes the agreed 55% cost uplift.
  // Commercial policy treats that uplift as the FSC allowance; do not add
  // workbook FSC again. GST is separately charged on the customer invoice.
  return cents((cents(input.costPrice) + cents(pickupReserve) + cents(bookReserve)) * 2);
}
