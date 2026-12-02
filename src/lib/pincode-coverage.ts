import coverage from "../../prisma/rate-data/pincode-coverage.json";

type CoverageRecord = { pincode: string; district: string; state: string; pickupStatus: string; deliveryStatus: string; endMileTatDays: number | null };
const records = new Map((coverage.records as CoverageRecord[]).map(record => [record.pincode, record]));

export function getPincodeCoverage(pincode: string): CoverageRecord | null {
  return records.get(pincode) ?? null;
}

export function hasDeliveryCoverage(record: CoverageRecord | null): boolean {
  return Boolean(record && /^delivery$/i.test(record.deliveryStatus));
}
