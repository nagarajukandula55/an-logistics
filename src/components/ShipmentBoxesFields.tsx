"use client";
import { useState } from "react";

type Box = { weightKg: string; lengthCm: string; breadthCm: string; heightCm: string };
const empty = (): Box => ({ weightKg: "", lengthCm: "", breadthCm: "", heightCm: "" });
const fields = [["weightKg", "Packed weight (kg)", 1000], ["lengthCm", "Length (cm)", 500],
  ["breadthCm", "Breadth (cm)", 500], ["heightCm", "Height (cm)", 500]] as const;
export function ShipmentBoxesFields() {
  const [boxes, setBoxes] = useState<Box[]>([empty()]);
  const numeric = boxes.map(b => ({ weightKg: Number(b.weightKg), lengthCm: Number(b.lengthCm), breadthCm: Number(b.breadthCm), heightCm: Number(b.heightCm) }));
  const complete = numeric.every(b => Object.values(b).every(v => Number.isFinite(v) && v > 0));
  const weights = (divisor: number) => numeric.reduce((a, b) => {
    const volume = b.lengthCm * b.breadthCm * b.heightCm / divisor;
    return { actual: a.actual + b.weightKg, volume: a.volume + volume, chargeable: a.chargeable + Math.max(b.weightKg, volume) };
  }, { actual: 0, volume: 0, chargeable: 0 });
  const resize = (n: number) => {
    if (!Number.isInteger(n) || n < 1 || n > 100) return;
    setBoxes(old => Array.from({ length: n }, (_, i) => old[i] ?? empty()));
  };
  return <fieldset className="space-y-3"><legend className="font-semibold">Shipment boxes</legend>
    <label className="block text-sm">Number of boxes <select className="mt-1 block w-full rounded-md border border-border bg-transparent p-2 text-current"
      value={boxes.length} onChange={e => resize(Number(e.target.value))}>
      {Array.from({ length: 100 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
    </select></label>
    <input type="hidden" name="boxes" value={JSON.stringify(numeric)}/>
    {boxes.map((box, index) => <fieldset key={index} className="space-y-2 rounded-md border border-border p-3">
      <legend className="px-1 font-medium">Box {index + 1}</legend>
      <div className="grid gap-2 sm:grid-cols-2">{fields.map(([key, label, max]) => <label key={key} className="text-sm">{label}
        <input className="mt-1 block w-full rounded-md border border-border bg-transparent p-2 text-current" type="number" min="0.01" max={max} step="0.01" required value={box[key]}
          onChange={e => setBoxes(old => old.map((b, i) => i === index ? { ...b, [key]: e.target.value } : b))}/></label>)}</div>
    </fieldset>)}
    <p className="text-sm">Each box uses the greater of packed weight and L × B × H ÷ divisor. Box chargeable weights are added before applying the shipment rate. Express/Air uses 5,000 and Surface uses 4,750.</p>
    {complete && [5000, 4750].map(divisor => { const w = weights(divisor); return <p key={divisor} className="text-sm">
      {divisor === 5000 ? "Express/Air" : "Surface"} · Actual {w.actual.toFixed(3)} kg · Volumetric {w.volume.toFixed(3)} kg · Chargeable {w.chargeable.toFixed(3)} kg
    </p>; })}
  </fieldset>;
}
