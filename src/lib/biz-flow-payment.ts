import { z } from "zod";
import { getPaymentInstructionsConfig } from "@/lib/integration-settings";
export const paymentClaimSchema = z.object({
  invoiceId: z.string().min(1).max(100),
  reference: z.string().trim().toUpperCase().regex(/^[A-Z0-9/-]{6,100}$/),
  method: z.enum(["UPI", "BANK_TRANSFER"]),
});
export async function partnerPaymentInstructions() {
  const config = await getPaymentInstructionsConfig();
  const beneficiary = config.beneficiary.trim();
  const bankName = config.bankName.trim();
  const accountNumber = config.accountNumber.trim();
  const ifsc = config.ifsc.trim();
  const upiId = config.upiId.trim() || null;
  if (!beneficiary || !bankName || !accountNumber || !ifsc) return null;
  return { beneficiary, bankName, accountNumber, ifsc, upiId };
}
