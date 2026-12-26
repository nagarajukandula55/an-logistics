import type { PackageMeasurements } from "@/lib/package-measurements";

export function PackageSummary({ value }: { value: PackageMeasurements }) {
  const { weightKg, lengthCm, breadthCm, heightCm } = value;
  if (weightKg == null && lengthCm == null && breadthCm == null && heightCm == null) return <p className="text-sm text-ink-2">Package measurements not recorded.</p>;
  return <div className="text-sm"><p className="font-medium">Package measurements</p><p>Weight {weightKg ?? "—"} kg · Length {lengthCm ?? "—"} cm · Breadth {breadthCm ?? "—"} cm · Height {heightCm ?? "—"} cm</p></div>;
}
