export function rupeesToPaise(value: string) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return NaN;
  const [whole, fraction = ""] = value.split(".");
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(amount) ? amount : NaN;
}

export function validCheckoutUrl(raw: string, origin: string, invoiceId: string) {
  try {
    const url = new URL(raw);
    const parts = url.pathname.split("/");
    return url.protocol === "https:" && !url.username && !url.password && url.origin === origin &&
      parts.length === 4 && parts[1] === "pay" && parts[2] === invoiceId &&
      /^[A-Za-z0-9_-]{40,50}$/.test(parts[3]) && !url.search && !url.hash;
  } catch { return false; }
}
