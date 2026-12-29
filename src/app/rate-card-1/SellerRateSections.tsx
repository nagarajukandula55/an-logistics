"use client";

import { useMemo, useState } from "react";

type SourceRow = {
  lane: string;
  minWeightKg: number;
  maxWeightKg: number;
  sellRate: number;
  weightBasis: string;
};
type SourceMatrix = {
  idKey: string;
  name: string;
  matrixType: string;
  serviceCode: string;
  levelCode: string | null;
  customerSegment: string;
  rows: SourceRow[];
};

const categories = {
  ECOM_B2B: "E-commerce B2B",
  ECOM_B2C: "E-commerce B2C",
  BRANCH: "Branch",
  MLB: "MLB B2B / Non-e-commerce",
};
type Category = keyof typeof categories;
const segments: Record<string, string> = {
  ECOM: "DTDC Direct", B2C_ECOM_DTDC: "DTDC Direct",
  B2C_ECOM_INDIA_POST: "India Post", BRANCH: "DTDC Direct",
  DTDC: "DTDC Direct", INDIA_POST: "India Post", DOX: "Dox",
  NON_DOX: "Non-Dox", NON_ECOM: "Blue CP",
};
const services: Record<string, string> = {
  EXPRESS: "Express", AIR_CARGO: "Air Cargo", SURFACE_CARGO: "Surface Cargo",
  PRIORITY: "Priority", PEP_BLUE: "Blue PEP", PEC_BLUE: "Blue PEC",
};
const lanes: Record<string, string> = {
  CITY: "City", LOCAL: "Local", METRO: "Metro", REGION: "Region", ZONE: "Zone",
  ROI: "Rest of India (ROI)", ROI_A: "Rest of India A (ROI A)",
  ROI_B: "Rest of India B (ROI B)", SPECIAL_DESTINATION: "Special destination",
  SPL_DEST: "Special destination",
};
function readable(value: string) {
  return value.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
function belongsTo(matrix: SourceMatrix, category: Category) {
  if (category === "ECOM_B2B") return matrix.matrixType === "CPDP_ECOM" && matrix.levelCode === "NEL0";
  if (category === "ECOM_B2C") return matrix.matrixType === "MLB_REVERSE" && matrix.customerSegment.startsWith("B2C_ECOM");
  if (category === "BRANCH") return matrix.matrixType === "DOMESTIC_TS_BASE"
    && ["EXPRESS", "AIR_CARGO", "SURFACE_CARGO"].includes(matrix.serviceCode)
    && ["BRANCH", "INDIA_POST"].includes(matrix.customerSegment);
  return matrix.matrixType === "MLB_REVERSE" && !matrix.customerSegment.startsWith("B2C_ECOM");
}
function weightText(row: SourceRow) {
  if (row.weightBasis === "ADDITIONAL_500G") return "Each additional 500 g";
  const format = (value: number) => String(value);
  const range = row.maxWeightKg >= 1000
    ? format(row.minWeightKg) + " kg and above"
    : format(row.minWeightKg) + "–" + format(row.maxWeightKg) + " kg";
  return ["PER_KG", "BAND", "UP_TO_BAND"].includes(row.weightBasis) ? range + " · per kg" : range;
}
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });
const selectStyle = "mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm font-normal text-ink";
const pageSize = 25;

export function SellerRateSections({ matrices }: { matrices: SourceMatrix[] }) {
  const available = (Object.keys(categories) as Category[]).filter((key) => matrices.some((matrix) => belongsTo(matrix, key)));
  const [category, setCategory] = useState<Category>(available[0] ?? "ECOM_B2B");
  const [segment, setSegment] = useState("");
  const [service, setService] = useState("");
  const [schedule, setSchedule] = useState("");
  const [destination, setDestination] = useState("ALL");
  const [weight, setWeight] = useState("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [quoteLane, setQuoteLane] = useState("");
  const [quoteWeight, setQuoteWeight] = useState("");
  const [gst, setGst] = useState("18");
  const [estimate, setEstimate] = useState<{ key: string; shipping?: number; detail?: string; error?: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const categoryMatrices = useMemo(() => matrices.filter((matrix) => belongsTo(matrix, category)), [matrices, category]);
  const providers = [...new Set(categoryMatrices.map((matrix) => matrix.customerSegment))];
  const activeSegment = providers.includes(segment) ? segment : providers[0] ?? "";
  const providerMatrices = categoryMatrices.filter((matrix) => matrix.customerSegment === activeSegment);
  const serviceCodes = [...new Set(providerMatrices.map((matrix) => matrix.serviceCode))];
  const activeService = serviceCodes.includes(service) ? service : serviceCodes[0] ?? "";
  const choices = providerMatrices.filter((matrix) => matrix.serviceCode === activeService);
  const matrix = choices.find((item) => item.idKey === schedule) ?? choices[0];
  const rows = matrix?.rows ?? [];
  const laneName = (lane: string) => lanes[lane] ?? readable(lane);
  const destinations = [...new Set(rows.map((row) => row.lane))].sort((a, b) => laneName(a).localeCompare(laneName(b)));
  const weights = [...new Map(rows.map((row) => [row.minWeightKg + "|" + row.maxWeightKg + "|" + (row.weightBasis ?? ""), row])).entries()]
    .sort((a, b) => a[1].minWeightKg - b[1].minWeightKg || a[1].maxWeightKg - b[1].maxWeightKg);
  const filtered = rows.filter((row) =>
    (destination === "ALL" || row.lane === destination)
    && (weight === "ALL" || row.minWeightKg + "|" + row.maxWeightKg + "|" + (row.weightBasis ?? "") === weight)
    && (laneName(row.lane) + " " + row.lane + " " + weightText(row)).toLowerCase().includes(search.trim().toLowerCase())
  ).sort((a, b) => laneName(a.lane).localeCompare(laneName(b.lane)) || a.minWeightKg - b.minWeightKg || a.maxWeightKg - b.maxWeightKg);
  const lastPage = Math.max(0, Math.ceil(filtered.length / pageSize) - 1);
  const currentPage = Math.min(page, lastPage);
  const activeQuoteLane = destinations.includes(quoteLane) ? quoteLane : "";
  const quoteKey = [matrix?.idKey, activeQuoteLane, quoteWeight].join("|");
  const quote = estimate?.key === quoteKey ? estimate : null;
  const taxRate = Number(gst);
  const validTax = gst !== "" && Number.isFinite(taxRate) && taxRate >= 0 && taxRate <= 100;
  const tax = quote?.shipping != null && validTax ? Math.round(quote.shipping * taxRate) / 100 : null;
  async function calculateEstimate() {
    if (!matrix || !activeQuoteLane) return;
    setLoading(true);
    setEstimate(null);
    try {
      const response = await fetch("/api/seller-rate-estimate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matrixId: matrix.idKey, lane: activeQuoteLane, weightKg: Number(quoteWeight) }),
      });
      const data = await response.json();
      setEstimate(response.ok ? { key: quoteKey, shipping: data.shipping, detail: data.detail } : { key: quoteKey, error: data.error ?? "Estimate unavailable." });
    } catch {
      setEstimate({ key: quoteKey, error: "Could not calculate the estimate. Please try again." });
    } finally {
      setLoading(false);
    }
  }
  function resetRows() { setDestination("ALL"); setWeight("ALL"); setSearch(""); setPage(0); setQuoteLane(""); setQuoteWeight(""); }
  function resetSchedule() { setSchedule(""); resetRows(); }
  function resetService() { setService(""); resetSchedule(); }
  function clearFilters() { setSegment(""); resetService(); }

  return <div className="mt-5 rounded-2xl border border-border bg-canvas p-4">
    <p className="text-sm font-semibold text-ink">1. Choose a shipment category</p>
    <div className="mt-2 flex flex-wrap gap-2">
      {available.map((key) => <button key={key} type="button" aria-pressed={category === key}
        onClick={() => { setCategory(key); clearFilters(); }}
        className={`rounded-xl border px-3 py-2 text-sm font-semibold ${category === key ? "border-accent bg-accent text-white" : "border-border bg-surface text-ink-2"}`}>
        {categories[key]}
      </button>)}
    </div>
    <p className="mt-5 text-sm font-semibold text-ink">2. Choose a service</p>
    <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {providers.length > 1 && <label className="text-xs font-semibold text-ink-2">Provider / type
        <select value={activeSegment} onChange={(event) => { setSegment(event.target.value); resetService(); }} className={selectStyle}>
          {providers.map((item) => <option key={item} value={item}>{segments[item] ?? readable(item)}</option>)}
        </select>
      </label>}
      <label className="text-xs font-semibold text-ink-2">Service
        <select value={activeService} onChange={(event) => { setService(event.target.value); resetSchedule(); }} className={selectStyle}>
          {serviceCodes.map((item) => <option key={item} value={item}>{services[item] ?? item}</option>)}
        </select>
      </label>
      {choices.length > 1 && <label className="text-xs font-semibold text-ink-2">Rate schedule
        <select value={matrix?.idKey ?? ""} onChange={(event) => { setSchedule(event.target.value); resetRows(); }} className={selectStyle}>
          {choices.map((item) => <option key={item.idKey} value={item.idKey}>{item.name}</option>)}
        </select>
      </label>}
    </div>
    <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
      <div><p className="text-sm font-semibold text-ink">3. Find a rate</p>
        <p className="text-xs text-ink-3">{matrix ? (segments[matrix.customerSegment] ?? readable(matrix.customerSegment)) + " · " + (services[matrix.serviceCode] ?? matrix.serviceCode) : "No schedule available"}</p>
      </div>
      <button type="button" onClick={clearFilters} className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink-2">Reset filters</button>
    </div>
    <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label className="text-xs font-semibold text-ink-2">Search destination or weight
        <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="e.g. Metro or 0.5 kg" className={selectStyle} />
      </label>
      <label className="text-xs font-semibold text-ink-2">Destination / zone
        <select value={destination} onChange={(event) => { setDestination(event.target.value); setPage(0); }} className={selectStyle}>
          <option value="ALL">All destinations</option>
          {destinations.map((item) => <option key={item} value={item}>{laneName(item)}</option>)}
        </select>
      </label>
      <label className="text-xs font-semibold text-ink-2">Weight range
        <select value={weight} onChange={(event) => { setWeight(event.target.value); setPage(0); }} className={selectStyle}>
          <option value="ALL">All weights</option>
          {weights.map(([key, row]) => <option key={key} value={key}>{weightText(row)}</option>)}
        </select>
      </label>
    </div>
    {matrix?.matrixType === "MLB_REVERSE" && <section className="mt-5 rounded-xl border border-border bg-surface p-4">
      <h3 className="font-semibold text-ink">Estimate an MLB consignment</h3>
      <p className="mt-1 text-xs text-ink-3">Calculates the shipment using its chargeable weight. Applicable pickup and book charges are included once before markup. GST is extra.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="text-xs font-semibold text-ink-2">Destination lane
          <select value={activeQuoteLane} onChange={(event) => setQuoteLane(event.target.value)} className={selectStyle}>
            <option value="">Choose a lane</option>
            {destinations.map((lane) => <option key={lane} value={lane}>{laneName(lane)}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-ink-2">Chargeable weight (kg)
          <input type="number" min="0.001" max="1000" step="0.001" value={quoteWeight} onChange={(event) => setQuoteWeight(event.target.value)} placeholder="e.g. 6" className={selectStyle} />
        </label>
        <label className="text-xs font-semibold text-ink-2">GST (%)
          <input type="number" min="0" max="100" step="0.01" value={gst} onChange={(event) => setGst(event.target.value)} className={selectStyle} />
        </label>
      </div>
      <button type="button" disabled={loading || !activeQuoteLane || !quoteWeight || Number(quoteWeight) <= 0 || Number(quoteWeight) > 1000 || !validTax} onClick={calculateEstimate} className="mt-3 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{loading ? "Calculating…" : "Calculate estimate"}</button>
      {quote?.shipping != null && tax != null ? <div className="mt-4 rounded-lg bg-surface-2 p-3 text-sm text-ink-2" aria-live="polite">
        <p>{quote.detail}</p>
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
          <span>Shipping <strong className="text-ink">{money.format(quote.shipping)}</strong></span>
          <span>GST <strong className="text-ink">{money.format(tax)}</strong></span>
          <span>Total <strong className="text-ink">{money.format(quote.shipping + tax)}</strong></span>
        </div>
      </div> : quote?.error ? <p className="mt-3 text-sm text-ink-2" role="alert">{quote.error}</p> : null}
    </section>}
    <p className="mt-4 text-xs text-ink-3">Indicative seller rates. MLB table rates include conservative pickup and book allowances per unit. The consignment estimate applies these charges once, so it may differ from adding table units. Final rates require service and commercial confirmation.</p>
    <div className="mt-3 overflow-hidden rounded-xl border border-border bg-surface">
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead className="bg-surface-2 text-xs text-ink-2"><tr>
          <th scope="col" className="px-4 py-3">Destination / zone</th>
          <th scope="col" className="px-4 py-3">Weight range</th>
          <th scope="col" className="px-4 py-3 text-right">Seller rate / unit</th>
        </tr></thead>
        <tbody className="divide-y divide-border">
          {filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map((row, index) => {
            return <tr key={row.lane + "|" + row.minWeightKg + "|" + row.maxWeightKg + "|" + index}>
              <td className="px-4 py-3 font-medium text-ink">{laneName(row.lane)}</td>
              <td className="px-4 py-3 text-ink-2">{weightText(row)}</td>
              <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-ink tabular-nums">{money.format(row.sellRate)}</td>
            </tr>;
          })}
          {!filtered.length && <tr><td colSpan={3} className="px-4 py-6 text-center text-ink-2">No matching rates. Change or reset the filters.</td></tr>}
        </tbody>
      </table></div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-xs text-ink-2">
        <span>{filtered.length ? (currentPage * pageSize + 1) + "–" + Math.min((currentPage + 1) * pageSize, filtered.length) : "0"} of {filtered.length} rates</span>
        <div className="flex gap-2">
          <button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)} className="rounded border border-border px-3 py-1 disabled:opacity-40">Previous</button>
          <button type="button" disabled={currentPage >= lastPage} onClick={() => setPage(currentPage + 1)} className="rounded border border-border px-3 py-1 disabled:opacity-40">Next</button>
        </div>
      </div>
    </div>
  </div>;
}
