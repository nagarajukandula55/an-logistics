/** Convert date input values into the inclusive UTC range for Indian business dates. */
export function parseBillingPeriod(start: string, end: string): { from: Date; to: Date } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return null;
  const startUtc = new Date(`${start}T00:00:00Z`);
  const endUtc = new Date(`${end}T00:00:00Z`);
  if (Number.isNaN(startUtc.getTime()) || Number.isNaN(endUtc.getTime()) || startUtc.toISOString().slice(0, 10) !== start || endUtc.toISOString().slice(0, 10) !== end || start > end) return null;
  return {
    from: new Date(`${start}T00:00:00+05:30`),
    to: new Date(`${end}T23:59:59.999+05:30`),
  };
}
