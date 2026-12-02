import { AN_LOGISTICS_DETAILS, DTDC_SERVICE_RULES } from "@/lib/dtdc-reference";

export type ProposalTatSnapshot = { originPincode?: string | null; requestedPincodes?: string[]; rows?: Array<{ destinationPincode: string; destinationCity?: string | null; serviceCode?: string | null; tatDays: number }> };

export function renderQuotationHtml(input: { quoteNumber: string; customerName: string; courierName: string; templateSource?: "AN_LOGISTICS" | "COURIER"; validUntil?: Date | null; terms: string; rates: Array<{ zone: string; minWeightKg: number; maxWeightKg: number; price: number; category?: string; schedule?: string; serviceCode?: string; weightBasis?: string }>; tat?: ProposalTatSnapshot | null; templateHtml?: string | null }) {
  const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
  const rows = input.rates.map(r => `<tr><td>${esc([r.category, r.schedule, r.serviceCode].filter(Boolean).join(" / ") || r.zone)}</td><td>${esc(r.zone)}</td><td>${r.minWeightKg}–${r.maxWeightKg} kg${r.weightBasis ? ` (${esc(r.weightBasis.replaceAll("_", " ").toLowerCase())})` : ""}</td><td>₹${r.price.toFixed(2)}</td></tr>`).join("");
  const rateTable = `<table><thead><tr><th>Category / service</th><th>Destination lane</th><th>Weight / basis</th><th>Indicative rate (INR)</th></tr></thead><tbody>${rows}</tbody></table>`;
  const tatRows = input.tat?.rows ?? [];
  const missing = (input.tat?.requestedPincodes ?? []).filter(pin => !tatRows.some(row => row.destinationPincode === pin));
  const tatTable = input.tat ? `<div class="avoid"><h2>Indicative pincode-wise TAT</h2>${tatRows.length ? `<table><thead><tr><th>Origin</th><th>Destination pincode</th><th>Service</th><th>Working days</th></tr></thead><tbody>${tatRows.map(row => `<tr><td>${esc(input.tat?.originPincode || "As per schedule")}</td><td>${esc(row.destinationPincode)}${row.destinationCity ? ` / ${esc(row.destinationCity)}` : ""}</td><td>${esc(row.serviceCode || "As per schedule")}</td><td>${row.tatDays}</td></tr>`).join("")}</tbody></table>` : "<p>No matching TAT row was found for the requested pincodes.</p>"}${missing.length ? `<p class="small">TAT needs confirmation for: ${missing.map(esc).join(", ")}.</p>` : ""}<p class="small">TAT is indicative and depends on pickup cut-off, serviceability and operating conditions.</p></div>` : "";
  const discussionNotice = `<p class="small"><strong>Indicative proposal:</strong> These rates and TAT are for discussion only. They are not final. Services, coverage, taxes, surcharges and the final commercial schedule will be confirmed after discussion.</p>`;
  const isDtdcCourier = input.templateSource === "COURIER" && input.courierName.toLowerCase().includes("dtdc");
  const pricingNotes = isDtdcCourier ? `<div class="avoid"><h3>DTDC pricing notes</h3><p class="small">GST example: ${DTDC_SERVICE_RULES.GST_RATE_PERCENT}%. Volumetric weight uses the applicable DTDC service divisor: air ${DTDC_SERVICE_RULES.AIR_VOLUMETRIC_DIVISOR}; surface ${DTDC_SERVICE_RULES.SURFACE_VOLUMETRIC_DIVISOR}. RTO is charged at forwarding rates. Fuel, COD/to-pay, insurance, packaging, ODA, risk and other applicable surcharges are charged according to the signed schedule.</p></div>` : "";
  const brandName = isDtdcCourier ? esc(input.courierName) : "AN Logistics";
  if (input.templateHtml) {
    const values: Record<string, string> = {
      BRAND_NAME: brandName,
      DOCUMENT_TITLE: "Quotation",
      QUOTE_NUMBER: esc(input.quoteNumber),
      REFERENCE_NUMBER: esc(input.quoteNumber),
      CUSTOMER_NAME: esc(input.customerName),
      COURIER_NAME: esc(input.courierName),
      VALID_UNTIL: input.validUntil ? esc(input.validUntil.toLocaleDateString("en-IN")) : "",
      RATE_TABLE: `${rateTable}${pricingNotes}`,
      TAT_TABLE: tatTable,
      TERMS: `<div class="terms">${esc(input.terms)}</div>`,
    };
    const rendered = input.templateHtml.replace(/\{\{([A-Z_]+)\}\}/g, (_match, key: string) => values[key] ?? "");
    return rendered.includes(tatTable) && tatTable ? rendered.replace("</body>", `${discussionNotice}</body>`) : rendered.replace("</body>", `${tatTable}${discussionNotice}</body>`);
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Quotation ${esc(input.quoteNumber)}</title><style>@page{size:A4;margin:18mm}body{font-family:Arial;color:#172d28;margin:0;line-height:1.45}header{display:flex;justify-content:space-between;border-bottom:3px solid #bb582f;padding-bottom:20px}h1{color:#bb582f;margin:0 0 4px}h2{margin-top:28px}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{border:1px solid #d8ded2;padding:10px;text-align:left}th{background:#e4e9db}.terms{white-space:pre-wrap;background:#f7f5ef;padding:18px;margin-top:24px}.small{font-size:12px;color:#52645f}.sign{margin-top:40px;display:flex;justify-content:space-between}.avoid{break-inside:avoid}</style></head><body><header><div><h1>${brandName}</h1><p>${esc(AN_LOGISTICS_DETAILS.brand)}</p><p>${esc(AN_LOGISTICS_DETAILS.address)}</p><p>GSTIN: ${esc(AN_LOGISTICS_DETAILS.gstin)} · ${esc(AN_LOGISTICS_DETAILS.email)}</p></div><div><strong>QUOTATION</strong><p>${esc(input.quoteNumber)}</p><p>Date: ${new Date().toLocaleDateString("en-IN")}</p></div></header><h2>${esc(input.customerName)}</h2><p>Courier service: <strong>${esc(input.courierName)}</strong></p>${input.validUntil ? `<p>Valid until: ${input.validUntil.toLocaleDateString("en-IN")}</p>` : ""}${rateTable}${pricingNotes}<div class="terms">${esc(input.terms)}</div><div class="sign"><span>For ${brandName}<br/><br/>Authorised signatory</span><span>Customer acceptance<br/><br/>Signature and date</span></div><p class="small">Rates are subject to applicable GST, surcharges and the final signed agreement.</p></body></html>`;
  return html.replace("</body>", `${tatTable}${discussionNotice}</body>`);
}

export function renderAgreementTemplateHtml(input: { templateHtml: string; title: string; customerName: string; courierName: string; referenceNumber: string; effectiveDate?: string; terms: string; rates: Array<{ zone: string; minWeightKg: number; maxWeightKg: number; price: number }> }) {
  const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
  const rateTable = `<table><thead><tr><th>Zone</th><th>Weight</th><th>Rate (INR)</th></tr></thead><tbody>${input.rates.map(r => `<tr><td>${esc(r.zone)}</td><td>${r.minWeightKg}-${r.maxWeightKg} kg</td><td>₹${r.price.toFixed(2)}</td></tr>`).join("")}</tbody></table>`;
  const values: Record<string, string> = { BRAND_NAME: "AN Logistics", DOCUMENT_TITLE: esc(input.title), AGREEMENT_TITLE: esc(input.title), CUSTOMER_NAME: esc(input.customerName), COURIER_NAME: esc(input.courierName), REFERENCE_NUMBER: esc(input.referenceNumber), EFFECTIVE_DATE: esc(input.effectiveDate ?? ""), RATE_TABLE: rateTable, TERMS: `<div class="terms">${esc(input.terms)}</div>` };
  return input.templateHtml.replace(/\{\{([A-Z_]+)\}\}/g, (_match, key: string) => values[key] ?? "");
}
