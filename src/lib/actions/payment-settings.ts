"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireTenantSession } from "@/lib/tenant";
import { savePaymentInstructionsConfig } from "@/lib/integration-settings";

const schema = z.object({
  beneficiary: z.string().trim().min(2).max(120),
  bankName: z.string().trim().min(2).max(120),
  accountNumber: z.string().trim().regex(/^[0-9]{6,24}$/, "Enter a 6–24 digit account number"),
  ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Enter a valid IFSC"),
  upiId: z.string().trim().max(100),
  confirmed: z.literal("yes"),
});

export async function savePaymentInstructionsAction(_state: { ok: boolean; error?: string }, formData: FormData) {
  const { session, isStaff } = await requireTenantSession();
  if (!isStaff || session.user.role !== "ADMIN") return { ok: false, error: "Internal administrator access required." };
  const parsed = schema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check payment details." };
  await savePaymentInstructionsConfig({ beneficiary: parsed.data.beneficiary, bankName: parsed.data.bankName, accountNumber: parsed.data.accountNumber, ifsc: parsed.data.ifsc, upiId: parsed.data.upiId });
  revalidatePath("/settings/payment");
  return { ok: true, error: undefined };
}
