import { NextResponse } from "next/server";
import { z } from "zod";
import rates from "../../../../prisma/rate-data/dtdc-rates.json";
import { quoteMlbConsignment } from "@/lib/seller-rate-display";

const input = z.object({
  matrixId: z.string().min(1).max(200),
  lane: z.string().min(1).max(200),
  weightKg: z.number().positive().max(1000),
});

export async function POST(request: Request) {
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a valid lane and weight." }, { status: 400 });
  const { matrixId, lane, weightKg } = parsed.data;
  const matrix = rates.matrices.find((item) => item.idKey === matrixId && item.matrixType === "MLB_REVERSE");
  if (!matrix) return NextResponse.json({ error: "Rate schedule not found." }, { status: 404 });
  const quote = quoteMlbConsignment(matrix, lane, weightKg);
  if (!quote) return NextResponse.json({ error: "No rate covers this weight in the selected lane." }, { status: 422 });
  return NextResponse.json(quote);
}
