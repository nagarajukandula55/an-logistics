import { z } from "zod";
export const paymentClaimSchema = z.object({
  invoiceId: z.string().min(1).max(100),
  reference: z.string().trim().toUpperCase().regex(/^[A-Z0-9/-]{6,100}$/),
  method: z.enum(["UPI", "BANK_TRANSFER"]),
});
export function partnerPaymentInstructions() {
  const beneficiary = process.env.AN_PAYMENT_BENEFICIARY?.trim();
  const bankName = process.env.AN_PAYMENT_BANK_NAME?.trim();
  const accountNumber = process.env.AN_PAYMENT_ACCOUNT_NUMBER?.trim();
  const ifsc = process.env.AN_PAYMENT_IFSC?.trim();
  const upiId = process.env.AN_PAYMENT_UPI_ID?.trim() || null;
  if (!beneficiary || !bankName || !accountNumber || !ifsc) return null;
  return { beneficiary, bankName, accountNumber, ifsc, upiId };
}
