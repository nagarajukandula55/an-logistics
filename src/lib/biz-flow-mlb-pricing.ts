import type { Prisma, PrismaClient } from "@prisma/client";
import { getPincodeCoverage } from "@/lib/pincode-coverage";
import { mlbSafeSellRate } from "@/lib/mlb-safe-rate";
import { quoteMlbCard } from "@/lib/mlb-card-quote";

export const MLB_ZONES = ["SZ", "NZ", "WZ", "EZ", "SR", "GAU"] as const;
export type MlbZone = typeof MLB_ZONES[number];
const southStates = new Set(["ANDHRA PRADESH", "TELANGANA", "KARNATAKA", "KERALA", "TAMIL NADU", "PUDUCHERRY", "PONDICHERRY", "PONDICHERY"]);
const suggestedStates: Record<string, MlbZone> = {
  DELHI: "NZ", CHANDIGARH: "NZ", HARYANA: "NZ", PUNJAB: "NZ", "HIMACHAL PRADESH": "NZ",
  "UTTAR PRADESH": "NZ", UTTARAKHAND: "NZ", RAJASTHAN: "NZ", "JAMMU AND KASHMIR": "SR",
  MAHARASHTRA: "WZ", GUJARAT: "WZ", GOA: "WZ", "MADHYA PRADESH": "WZ",
  "WEST BENGAL": "EZ", ODISHA: "EZ", ORISSA: "EZ", BIHAR: "EZ", JHARKHAND: "EZ", ASSAM: "GAU",
};
// These are state-level defaults for the named zonal schedules. Special
// Srinagar/Guwahati schedules require location confirmation.
const specialStates = new Set(["JAMMU AND KASHMIR", "ASSAM"]);
const sheets: Record<MlbZone, string> = { SZ: "SZ Zonal Reverse TS", NZ: "NZ (except SN) Zonal Reverse TS", WZ: "WZ Zonal Reverse TS", EZ: "EZ Zonal Reverse TS", SR: "Srinagar Zonal Reverse TS", GAU: "GAU Reverse TS" };
type Source = {
  matrixType: string; customerSegment: string; serviceCode: string; sourceSheet: string | null;
  pickupChargePerKg?: number | null; pickupMinimumCharge?: number | null; bookCost?: number | null;
  fuelSurchargePercent?: number | null; includesFuelSurcharge?: boolean;
  rows: { lane: string; minWeightKg: number; maxWeightKg: number; weightBasis: string; costPrice: number }[];
};
export async function loadMlbMatrices(db: PrismaClient | Prisma.TransactionClient): Promise<Source[]> {
  const now = new Date();
  const rows = await db.courierCostRateMatrix.findMany({
    where: { matrixType: "MLB_REVERSE", customerSegment: "DTDC", isActive: true,
      serviceCode: { in: ["EXPRESS", "AIR_CARGO", "SURFACE_CARGO"] }, sourceSheet: { in: Object.values(sheets) },
      courierPartner: { OR: [{ name: { contains: "DTDC", mode: "insensitive" } }, { legalName: { contains: "DTDC", mode: "insensitive" } }] },
      effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
    include: { rows: { where: { isActive: true } } }, orderBy: { effectiveFrom: "desc" },
  });
  const seen = new Set<string>();
  return rows.filter(m => { const key = m.sourceSheet + "|" + m.serviceCode; if (seen.has(key)) return false; seen.add(key); return true; });
}
export function mlbPickupZone(pincode: string, overrides: unknown, stateHint?: string | null): { state: string | null; zone: MlbZone | null } {
  const state = getPincodeCoverage(pincode)?.state ?? stateHint ?? null;
  if (state && southStates.has(state.trim().toUpperCase())) return { state, zone: "SZ" };
  const value = overrides && typeof overrides === "object" ? (overrides as Record<string, unknown>)[pincode] : null;
  const key = state?.trim().toUpperCase() ?? "";
  const zone = typeof value === "string" && MLB_ZONES.includes(value as MlbZone) ? value as MlbZone
    : specialStates.has(key) ? null : suggestedStates[key] ?? null;
  return { state, zone };
}
export function mlbSellCard(zone: MlbZone, matrices: Source[]) {
  return matrices.filter(m => m.matrixType === "MLB_REVERSE" && m.customerSegment === "DTDC" &&
    m.sourceSheet === sheets[zone] && ["EXPRESS", "AIR_CARGO", "SURFACE_CARGO"].includes(m.serviceCode))
    .map(m => ({ service: m.serviceCode, source: sheets[zone], rows: m.rows.map(r => ({
      lane: r.lane, minWeightKg: r.minWeightKg, maxWeightKg: r.maxWeightKg, weightBasis: r.weightBasis,
      sellRate: mlbSafeSellRate({ costPrice: r.costPrice,
        weightBasis: r.weightBasis, minWeightKg: r.minWeightKg, maxWeightKg: r.maxWeightKg,
        pickupChargePerKg: m.pickupChargePerKg ?? null, pickupMinimumCharge: m.pickupMinimumCharge ?? null,
        bookCost: m.bookCost ?? null, fuelSurchargePercent: m.fuelSurchargePercent ?? null, includesFuelSurcharge: m.includesFuelSurcharge ?? false }),
    })) }));
}
export function mlbPartnerCards(locations: { code: string; pincode: string; state?: string | null; pickupEnabled: boolean }[], overrides: unknown, matrices: Source[]) {
  const pickups = locations.filter(l => l.pickupEnabled).map(l => {
    const resolved = mlbPickupZone(l.pincode, overrides, l.state);
    return { code: l.code, pincode: l.pincode, ...resolved,
      automaticSouth: !!resolved.state && southStates.has(resolved.state.trim().toUpperCase()),
      suggestedZone: resolved.state ? suggestedStates[resolved.state.trim().toUpperCase()] ?? null : null };
  });
  const zones = [...new Set(pickups.flatMap(p => p.zone ? [p.zone] : []))];
  return { pickups, cards: zones.map(zone => ({ zone, services: mlbSellCard(zone, matrices) })) };
}

export function mlbQuote(zone: MlbZone, service: string, lane: string, chargeableKg: number, matrices: Source[]) {
  return quoteMlbCard(mlbSellCard(zone, matrices).find(c => c.service === service), lane, chargeableKg);
}
