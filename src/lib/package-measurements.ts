import { z } from "zod";

const measurement = (maximum: number, label: string) => z.string().trim()
  .regex(/^\d+(?:\.\d+)?$/, `${label} must be a number.`)
  .transform(Number)
  .pipe(z.number().finite().positive(`${label} must be greater than zero.`).max(maximum, `${label} must be at most ${maximum}.`));

export const packageMeasurementsSchema = z.object({
  weightKg: measurement(1000, "Weight in kg"),
  lengthCm: measurement(500, "Length in cm"),
  breadthCm: measurement(500, "Breadth in cm"),
  heightCm: measurement(500, "Height in cm"),
});

export type PackageMeasurements = { weightKg: number | null; lengthCm: number | null; breadthCm: number | null; heightCm: number | null };
