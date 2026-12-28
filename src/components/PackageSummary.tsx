import type { PackageMeasurements } from "@/lib/package-measurements";
import { boxesSchema } from "@/lib/shipment-boxes";

export function PackageSummary({ value }: { value: PackageMeasurements & { boxes?: unknown } }) {
  const boxes = boxesSchema.safeParse(value.boxes);
  if (boxes.success) return <div className="text-sm"><p className="font-medium">{boxes.data.length} shipment box(es)</p>
    {boxes.data.map((b, i) => <p key={i}>Box {i + 1} · {b.weightKg} kg · {b.lengthCm} × {b.breadthCm} × {b.heightCm} cm</p>)}</div>;
  const { weightKg, lengthCm, breadthCm, heightCm } = value;
  if (weightKg == null && lengthCm == null && breadthCm == null && heightCm == null) return <p className="text-sm text-ink-2">Package measurements not recorded.</p>;
  return <div className="text-sm"><p className="font-medium">Package measurements</p><p>Weight {weightKg ?? "—"} kg · Length {lengthCm ?? "—"} cm · Breadth {breadthCm ?? "—"} cm · Height {heightCm ?? "—"} cm</p></div>;
}
