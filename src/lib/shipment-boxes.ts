import { z } from "zod";
import { packageMeasurementsSchema } from "@/lib/package-measurements";

export const boxSchema = z.object({
  weightKg: z.number().finite().positive().max(1000),
  lengthCm: z.number().finite().positive().max(500),
  breadthCm: z.number().finite().positive().max(500),
  heightCm: z.number().finite().positive().max(500),
});
export const boxesSchema = z.array(boxSchema).min(1).max(100)
  .refine(boxes => boxes.reduce((sum, b) => sum + b.weightKg, 0) <= 1000, "Total packed weight must not exceed 1,000 kg.");
export type ShipmentBox = z.infer<typeof boxSchema>;

export function parseFormBoxes(form: FormData): ShipmentBox[] {
  const raw = form.get("boxes");
  if (typeof raw === "string" && raw) {
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { throw new Error("Enter valid measurements for every box."); }
    return boxesSchema.parse(parsed);
  }
  return [packageMeasurementsSchema.parse(Object.fromEntries(form))];
}

export function importBoxes(row: Record<string, string>): ShipmentBox[] {
  const count = Number(row.box_count || "1");
  if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error("box_count must be between 1 and 100.");
  if (row.boxes_json?.trim()) {
    let parsed: unknown;
    try { parsed = JSON.parse(row.boxes_json); } catch { throw new Error("boxes_json must contain a valid array of box measurements."); }
    const boxes = boxesSchema.parse(parsed);
    if (row.box_count && boxes.length !== count) throw new Error("box_count must match the number of boxes in boxes_json.");
    return boxes;
  }
  if (count !== 1) throw new Error("Provide boxes_json with weightKg, lengthCm, breadthCm and heightCm for every box.");
  return [packageMeasurementsSchema.parse({ weightKg: row.weight_kg ?? "", lengthCm: row.length_cm ?? "", breadthCm: row.breadth_cm ?? "", heightCm: row.height_cm ?? "" })];
}

export function storedBoxes(value: { boxes?: unknown; weightKg: number | null; lengthCm: number | null; breadthCm: number | null; heightCm: number | null }): ShipmentBox[] {
  if (value.boxes != null) return boxesSchema.parse(value.boxes);
  return boxesSchema.parse([{ weightKg: value.weightKg, lengthCm: value.lengthCm, breadthCm: value.breadthCm, heightCm: value.heightCm }]);
}
export function boxColumns(boxes: ShipmentBox[]) {
  const one = boxes.length === 1 ? boxes[0] : null;
  return { boxes, weightKg: Number(boxes.reduce((s, b) => s + b.weightKg, 0).toFixed(6)),
    lengthCm: one?.lengthCm ?? null, breadthCm: one?.breadthCm ?? null, heightCm: one?.heightCm ?? null };
}
export function boxWeights(boxes: ShipmentBox[], divisor: number) {
  if (!Number.isFinite(divisor) || divisor <= 0) throw new Error("Invalid volumetric divisor.");
  const actualKg = boxes.reduce((s, b) => s + b.weightKg, 0);
  const volumetricKg = boxes.reduce((s, b) => s + b.lengthCm * b.breadthCm * b.heightCm / divisor, 0);
  const chargeableKg = boxes.reduce((s, b) => s + Math.max(b.weightKg, b.lengthCm * b.breadthCm * b.heightCm / divisor), 0);
  return { actualKg: Number(actualKg.toFixed(9)), volumetricKg: Number(volumetricKg.toFixed(9)), chargeableKg: Number(chargeableKg.toFixed(9)) };
}
