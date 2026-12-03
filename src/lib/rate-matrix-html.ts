export type MatrixRate = { zone: string; minWeightKg: number; maxWeightKg: number; price: number; category?: string; schedule?: string; courierName?: string; serviceCode?: string; weightBasis?: string };

const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));
const label = (value: string) => escape(value.replaceAll("_", " "));
const unit = (basis?: string) => basis === "PER_KG" || basis === "BAND" || basis === "UP_TO_BAND" ? "per kg" : basis === "ADDITIONAL_500G" ? "per extra 500 g" : basis === "FLAT_1KG" ? "first kg" : "per shipment";
const serviceLabel = (service: string) => ({ AIR_CARGO: "Air", SURFACE_CARGO: "Surface", EXPRESS: "Express" }[service] || service.replaceAll("_", " "));

/** Keep the imported weight columns and destination-lane rows in every document. */
export function renderRateMatrixHtml(rates: MatrixRate[]) {
  const groups = new Map<string, MatrixRate[]>();
  for (const rate of rates) {
    const key = [rate.courierName || "Rates", rate.category || "", rate.schedule || "", rate.serviceCode || ""].join("\u001f");
    groups.set(key, [...(groups.get(key) || []), rate]);
  }
  return [...groups.entries()].map(([key, rows]) => {
    const [courier, category, , service] = key.split("\u001f");
    const bands = [...new Map(rows.map(row => [`${row.minWeightKg}|${row.maxWeightKg}|${row.weightBasis || ""}`, row])).values()]
      .sort((a, b) => a.minWeightKg - b.minWeightKg || a.maxWeightKg - b.maxWeightKg);
    const lanes = [...new Set(rows.map(row => row.zone))];
    const heading = [courier, service ? serviceLabel(service) : category].filter(Boolean).map(label).join(" · ");
    const minimum = category === "MLB" && ["AIR_CARGO", "SURFACE_CARGO"].includes(service) && bands[0]?.minWeightKg === 0 && [3, 5].includes(bands[0].maxWeightKg) ? bands[0].maxWeightKg : null;
    const allPerKg = bands.every(band => ["PER_KG", "BAND", "UP_TO_BAND"].includes(band.weightBasis || ""));
    const minimumNote = minimum ? `<p style="margin:2px 0 8px;font-size:12px">Minimum chargeable weight: ${minimum} kg. Rates per kg.</p>` : "";
    return `<section class="avoid" style="overflow-x:auto"><h3>${heading}</h3>${minimumNote}<table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr><th style="padding:8px;border:1px solid #d8ded2;text-align:left">Lane</th>${bands.map(b => `<th style="padding:8px;border:1px solid #d8ded2;text-align:right;white-space:nowrap">${b.maxWeightKg >= 1000 ? `Above ${b.minWeightKg} kg` : `${b.minWeightKg}-${b.maxWeightKg} kg`}${allPerKg ? "" : `<br><small>${label(unit(b.weightBasis))}</small>`}</th>`).join("")}</tr></thead><tbody>${lanes.map(lane => `<tr><th style="padding:8px;border:1px solid #d8ded2;text-align:left">${label(lane)}</th>${bands.map(b => { const rate = rows.find(r => r.zone === lane && r.minWeightKg === b.minWeightKg && r.maxWeightKg === b.maxWeightKg && (r.weightBasis || "") === (b.weightBasis || "")); return `<td style="padding:8px;border:1px solid #d8ded2;text-align:right;white-space:nowrap">${rate ? `&#8377;${rate.price.toFixed(2)}` : "-"}</td>`; }).join("")}</tr>`).join("")}</tbody></table></section>`;
  }).join("");
}
