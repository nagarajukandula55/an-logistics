import { mlbSafeSellRate } from "./mlb-safe-rate";
import { quoteMlbDisplay } from "./mlb-display-quote";
import { priorityPickupCost } from "./walkin-source-rate";

type SourceRow = {
  lane: string;
  minWeightKg: number;
  maxWeightKg: number;
  weightBasis: string;
  sourceCostPrice: number;
};

export type SourceMatrix = {
  idKey: string;
  name: string;
  matrixType: string;
  serviceCode: string;
  levelCode: string | null;
  customerSegment: string;
  costAdjustmentPercent: number;
  pickupChargePerKg?: number | null;
  pickupMinimumCharge?: number | null;
  bookCost?: number | null;
  fuelSurchargePercent?: number | null;
  includesFuelSurcharge?: boolean;
  rows: SourceRow[];
};

const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/** Calculate a whole consignment, reserving pickup and book cost once. */
export function quoteMlbConsignment(matrix: SourceMatrix, lane: string, weightKg: number) {
  if (matrix.matrixType !== "MLB_REVERSE") return null;
  const adjustedRows = matrix.rows.map((row) => ({
    lane: row.lane, minWeightKg: row.minWeightKg, maxWeightKg: row.maxWeightKg,
    weightBasis: row.weightBasis, sellRate: cents(row.sourceCostPrice * (1 + matrix.costAdjustmentPercent / 100)),
  }));
  const base = quoteMlbDisplay(adjustedRows, lane, weightKg);
  if (!base) return null;
  const pickup = priorityPickupCost(weightKg, matrix.pickupChargePerKg ?? null, matrix.pickupMinimumCharge ?? null);
  const shipping = cents((base.amount + pickup + (matrix.bookCost ?? 0)) * 2);
  // Avoid returning source costs or the internal cost breakdown to the public page.
  return { shipping, billableKg: base.billableKg, detail: base.detail.startsWith("₹") ? "Per-kg rate × " + base.billableKg + " billable kg" : base.detail };
}

/** Send only customer-facing prices to the public page. Source costs stay on the server. */
export function sellerRateDisplay(matrices: SourceMatrix[]) {
  return matrices.map((matrix) => ({
    idKey: matrix.idKey,
    name: matrix.name,
    matrixType: matrix.matrixType,
    serviceCode: matrix.serviceCode,
    levelCode: matrix.levelCode,
    customerSegment: matrix.customerSegment,
    rows: matrix.rows.map((row) => {
      const adjustedCost = cents(row.sourceCostPrice * (1 + matrix.costAdjustmentPercent / 100));
      const sellRate = matrix.matrixType === "MLB_REVERSE"
        ? mlbSafeSellRate({
          costPrice: adjustedCost, weightBasis: row.weightBasis,
          minWeightKg: row.minWeightKg, maxWeightKg: row.maxWeightKg,
          pickupChargePerKg: matrix.pickupChargePerKg ?? null,
          pickupMinimumCharge: matrix.pickupMinimumCharge ?? null,
          bookCost: matrix.bookCost ?? null,
          fuelSurchargePercent: matrix.fuelSurchargePercent ?? null,
          includesFuelSurcharge: matrix.includesFuelSurcharge ?? false,
        })
        : cents(adjustedCost * 2);
      return { lane: row.lane, minWeightKg: row.minWeightKg, maxWeightKg: row.maxWeightKg, weightBasis: row.weightBasis, sellRate };
    }),
  }));
}
