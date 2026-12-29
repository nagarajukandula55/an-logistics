"use client";

import { useMemo, useState } from "react";
import { mlbSafeSellRate } from "@/lib/mlb-safe-rate";

type RateRow = { lane: string; minWeightKg: number; maxWeightKg: number; costPrice: number; weightBasis: string };
type RateMatrix = { id: string; name: string; matrixType: string; serviceCode: string; levelCode: string | null; customerSegment: string; sourceSheet: string | null; effectiveFrom: Date | string; pickupChargePerKg: number | null; pickupMinimumCharge: number | null; bookCost: number | null; fuelSurchargePercent: number | null; includesFuelSurcharge: boolean; rows: RateRow[] };
type CategoryId = "B2B_ECOM" | "B2C_ECOM" | "BRANCH" | "MLB";

const categoryInfo: Record<CategoryId, { label: string; description: string }> = {
  B2B_ECOM: { label: "E-commerce B2B", description: "CPDP online-shipping rates for business shipments." },
  B2C_ECOM: { label: "E-commerce B2C", description: "MLB e-commerce schedules for B2C shipments, separated by DTDC and India Post." },
  BRANCH: { label: "Branch", description: "Branch schedules split between DTDC direct and India Post services." },
  MLB: { label: "MLB B2B / Non-e-commerce", description: "MLB non-e-commerce schedules separated by DTDC direct, India Post, Dox, Non-Dox and Blue services." },
};

const serviceLabels: Record<string, string> = {
  "7V": "7V - E-commerce Priority",
  "7X": "7X - E-commerce Priority",
  "7D": "7D - E-commerce",
  "7G": "7G - E-commerce",
  EXPRESS: "Express",
  AIR_CARGO: "Air Cargo",
  SURFACE_CARGO: "Surface Cargo",
  PEP_BLUE: "PEP",
  PEC_BLUE: "PEC",
  PRIORITY: "Priority",
};

const segmentLabels: Record<string, string> = {
  B2C_ECOM_DTDC: "DTDC direct",
  B2C_ECOM_INDIA_POST: "India Post",
  BRANCH: "DTDC direct",
  DTDC: "DTDC direct",
  INDIA_POST: "India Post",
  DOX: "Dox",
  NON_DOX: "Non-Dox",
  NON_ECOM: "Blue services",
};

function label(value: string) { return laneLabels[value] ?? value.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, (char) => char.toUpperCase()); }
const laneLabels: Record<string, string> = { CITY: "City", LOCAL: "Local", METRO: "Metro", REGION: "Region", ZONE: "Zone", ROI: "ROI", ROI_A: "ROI A", ROI_B: "ROI B", SPECIAL_DESTINATION: "Special Destination", SPL_DEST: "Special Destination" };
function laneLabel(value: string) { return laneLabels[value] ?? label(value); }
function serviceLabel(value: string) { return serviceLabels[value] ?? label(value); }
function segmentLabel(value: string) { return segmentLabels[value] ?? label(value); }
function scheduleLabel(matrix: RateMatrix) {
  return matrix.name
    .replace(/^MLB\s+/i, "")
    .replace(/^DTDC\s+/i, "")
    .replace(/^India Post\s+/i, "")
    .replace(/\s+Blue CP$/i, "")
    .replace(/^B2C E-commerce\s+/i, "")
    .replace(/\s+(Express|Air Cargo|Surface Cargo)$/i, "")
    .replace(/\s+-\s+2x.*$/i, "")
    .trim();
}
function weightLabel(min: number, max: number) { const format = (value: number) => Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0+$/, "").replace(/\.$/, ""); return max >= 1000 ? `${format(min)} kg+` : `${format(min)}-${format(max)} kg`; }
function isCategory(matrix: RateMatrix, category: CategoryId) {
  if (category === "B2B_ECOM") return matrix.matrixType === "CPDP_ECOM" && matrix.levelCode === "NEL0";
  if (category === "B2C_ECOM") return matrix.matrixType === "MLB_REVERSE" && matrix.customerSegment.startsWith("B2C_ECOM");
  if (category === "BRANCH") return matrix.matrixType === "DOMESTIC_TS_BASE" && ["BRANCH", "INDIA_POST"].includes(matrix.customerSegment) && ["EXPRESS", "AIR_CARGO", "SURFACE_CARGO"].includes(matrix.serviceCode) && !/Express [ABC]|Freedom/i.test(matrix.name);
  return matrix.matrixType === "MLB_REVERSE" && !matrix.customerSegment.startsWith("B2C_ECOM");
}

export function RateScheduleViewer({ matrices }: { matrices: RateMatrix[] }) {
  const visibleMatrices = matrices.filter((matrix) => isCategory(matrix, "B2B_ECOM") || isCategory(matrix, "B2C_ECOM") || isCategory(matrix, "BRANCH") || isCategory(matrix, "MLB"));
  const categories = (Object.keys(categoryInfo) as CategoryId[]).filter((category) => visibleMatrices.some((matrix) => isCategory(matrix, category)));
  const [category, setCategory] = useState<CategoryId>(categories[0] ?? "B2B_ECOM");
  const categoryMatrices = visibleMatrices.filter((matrix) => isCategory(matrix, category));
  const segments = useMemo(() => [...new Set(categoryMatrices.map((matrix) => matrix.customerSegment))], [categoryMatrices]);
  const [segment, setSegment] = useState("");
  const preferredSegment = ["DTDC", "B2C_ECOM_DTDC", "BRANCH"].find((item) => segments.includes(item)) ?? segments[0] ?? "";
  const activeSegment = segments.includes(segment) ? segment : preferredSegment;
  const segmentMatrices = category === "B2B_ECOM" ? categoryMatrices : categoryMatrices.filter((matrix) => matrix.customerSegment === activeSegment);
  const services = [...new Set(segmentMatrices.map((matrix) => matrix.serviceCode))];
  const [service, setService] = useState("");
  const activeService = services.includes(service) ? service : services[0] ?? "";
  const serviceMatrices = segmentMatrices.filter((matrix) => matrix.serviceCode === activeService);
  const levels = [...new Set(serviceMatrices.map((matrix) => matrix.levelCode).filter(Boolean) as string[])];
  const [level, setLevel] = useState("");
  const activeLevel = category === "B2B_ECOM" ? "NEL0" : levels.includes(level) ? level : levels[0] ?? "";
  const choices = serviceMatrices.filter((matrix) => !activeLevel || matrix.levelCode === activeLevel);
  const [matrixId, setMatrixId] = useState("");
  const matrix = choices.find((item) => item.id === matrixId) ?? choices[0];
  const allWeights = matrix ? [...new Map(matrix.rows.map((row) => [`${row.minWeightKg}|${row.maxWeightKg}`, { min: row.minWeightKg, max: row.maxWeightKg }])).values()].sort((a, b) => a.min - b.min) : [];
  const allLanes = [...new Set((matrix?.rows ?? []).map((row) => row.lane))].sort((a, b) => laneLabel(a).localeCompare(laneLabel(b)));
  const [tableFilters, setTableFilters] = useState({ matrixId: "", destination: "ALL", weight: "ALL" });
  const currentFilters = tableFilters.matrixId === matrix?.id ? tableFilters : { destination: "ALL", weight: "ALL" };
  const destinationFilter = currentFilters.destination;
  const weightFilter = currentFilters.weight;
  const setDestinationFilter = (destination: string) => setTableFilters({ matrixId: matrix?.id ?? "", destination, weight: weightFilter });
  const setWeightFilter = (weight: string) => setTableFilters({ matrixId: matrix?.id ?? "", destination: destinationFilter, weight });
  const activeDestination = allLanes.includes(destinationFilter) ? destinationFilter : "ALL";
  const activeWeight = allWeights.some((weight) => `${weight.min}|${weight.max}` === weightFilter) ? weightFilter : "ALL";
  const lanes = activeDestination === "ALL" ? allLanes : allLanes.filter((lane) => lane === activeDestination);
  const weights = activeWeight === "ALL" ? allWeights : allWeights.filter((weight) => `${weight.min}|${weight.max}` === activeWeight);
  function resetTableFilters() { setTableFilters({ matrixId: matrix?.id ?? "", destination: "ALL", weight: "ALL" }); }
  const rate = (lane: string, min: number, max: number) => { const row = matrix?.rows.find((item) => item.lane === lane && item.minWeightKg === min && item.maxWeightKg === max); if (!row || !matrix) return null; return matrix.matrixType === "MLB_REVERSE" ? mlbSafeSellRate({ costPrice: row.costPrice, weightBasis: row.weightBasis, minWeightKg: min, maxWeightKg: max, pickupChargePerKg: matrix.pickupChargePerKg, pickupMinimumCharge: matrix.pickupMinimumCharge, bookCost: matrix.bookCost, fuelSurchargePercent: matrix.fuelSurchargePercent, includesFuelSurcharge: matrix.includesFuelSurcharge }) : row.costPrice * 2; };
  const selectClass = "mt-1 h-10 w-full rounded-control border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-sm";
  const reset = (nextCategory: CategoryId) => { setCategory(nextCategory); setSegment(""); setService(""); setLevel(""); setMatrixId(""); resetTableFilters(); };

  if (!visibleMatrices.length) return null;
  return <section className="rounded-card border border-border bg-surface p-4">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold text-ink">Cost-based reference (2× cost)</h3><p className="mt-1 max-w-3xl text-xs text-ink-3">MLB figures include the 55% uplift for FSC, a conservative pickup allowance and known book cost. GST is added separately. Actual booking prices come from the signed customer card or published sell card.</p></div><span className="rounded-full bg-accent-soft px-3 py-1 text-xs font-medium text-ink-2">{visibleMatrices.length} schedules</span></div>
    <div className="mt-4 flex flex-wrap gap-2">{categories.map((item) => <button key={item} type="button" onClick={() => reset(item)} className={`rounded-control border px-4 py-2 text-left text-sm font-medium ${category === item ? "border-accent bg-accent-soft text-ink" : "border-border bg-surface-2 text-ink-2"}`}>{categoryInfo[item].label}</button>)}</div>
    <div className="mt-4 grid gap-3 md:grid-cols-3">
      {matrix && <>
        <label className="text-xs font-medium text-ink-2">Destination / zone
          <select value={activeDestination} onChange={(event) => setDestinationFilter(event.target.value)} className={selectClass}>
            <option value="ALL">All destinations</option>
            {allLanes.map((lane) => <option key={lane} value={lane}>{laneLabel(lane)}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-ink-2">Weight range
          <select value={activeWeight} onChange={(event) => setWeightFilter(event.target.value)} className={selectClass}>
            <option value="ALL">All weights</option>
            {allWeights.map((weight) => <option key={`${weight.min}|${weight.max}`} value={`${weight.min}|${weight.max}`}>{weightLabel(weight.min, weight.max)}</option>)}
          </select>
        </label>
        <div className="flex items-end"><button type="button" onClick={resetTableFilters} className="rounded-control border border-border px-3 py-2 text-sm text-ink-2">Clear table filters</button></div>
      </>}
      {category !== "B2B_ECOM" && segments.length > 1 && <label className="text-xs font-medium text-ink-2">Provider / category<select value={activeSegment} onChange={(event) => { setSegment(event.target.value); setService(""); setLevel(""); setMatrixId(""); }} style={{ colorScheme: "light" }} className={selectClass}>{segments.map((item) => <option className="bg-white text-slate-900" key={item} value={item}>{segmentLabel(item)}</option>)}</select></label>}
      <label className="text-xs font-medium text-ink-2">Service<select value={activeService} onChange={(event) => { setService(event.target.value); setLevel(""); setMatrixId(""); }} style={{ colorScheme: "light" }} className={selectClass}>{services.map((item) => <option className="bg-white text-slate-900" key={item} value={item}>{serviceLabel(item)}</option>)}</select></label>
      {category !== "B2B_ECOM" && levels.length > 0 && <label className="text-xs font-medium text-ink-2">Level<select value={activeLevel} onChange={(event) => { setLevel(event.target.value); setMatrixId(""); }} style={{ colorScheme: "light" }} className={selectClass}>{levels.map((item) => <option className="bg-white text-slate-900" key={item}>{item}</option>)}</select></label>}
      {choices.length > 1 && <label className="text-xs font-medium text-ink-2">Schedule<select value={matrix?.id ?? ""} onChange={(event) => setMatrixId(event.target.value)} style={{ colorScheme: "light" }} className={selectClass}>{choices.map((item) => <option className="bg-white text-slate-900" key={item.id} value={item.id}>{scheduleLabel(item)}</option>)}</select></label>}
    </div>
    {matrix && <div className="mt-4 overflow-hidden rounded-control border border-border"><div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-2 px-3 py-2"><div><p className="text-sm font-semibold text-ink">{serviceLabel(matrix.serviceCode)}</p><p className="text-xs text-ink-3">{categoryInfo[category].label} · {segmentLabel(matrix.customerSegment)}</p></div><span className="text-xs text-ink-3">{lanes.length} destinations · {weights.length} weight slabs</span></div><div className="max-h-[32rem] overflow-auto"><table className="min-w-full text-sm"><thead className="sticky top-0 z-10 bg-surface-2 text-xs uppercase tracking-wide text-ink-3"><tr><th className="sticky left-0 z-20 min-w-44 bg-surface-2 px-3 py-3 text-left font-medium">Destination / zone</th>{weights.map((weight) => <th key={`${weight.min}-${weight.max}`} className="min-w-28 whitespace-nowrap px-3 py-3 text-right font-medium">{weightLabel(weight.min, weight.max)}</th>)}</tr></thead><tbody className="divide-y divide-border">{lanes.map((lane) => <tr key={lane} className="text-ink-2"><td className="sticky left-0 bg-surface px-3 py-2 font-medium">{label(lane)}</td>{weights.map((weight) => { const value = rate(lane, weight.min, weight.max); return <td key={`${lane}-${weight.min}-${weight.max}`} className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular">{value == null ? "-" : `Rs. ${value.toFixed(2)}`}</td>; })}</tr>)}</tbody></table></div></div>}
  </section>;
}
