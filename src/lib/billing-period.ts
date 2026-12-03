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

export function isCompleteFortnight(start: string, end: string) {
  if (!parseBillingPeriod(start, end)) return false;
  if (start.slice(0, 7) !== end.slice(0, 7)) return false;
  const first = Number(start.slice(8, 10));
  const last = Number(end.slice(8, 10));
  const monthEnd = new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)), 0)).getUTCDate();
  return first === 1 && last === 15 || first === 16 && last === monthEnd;
}
