"use client";

import { useActionState } from "react";
import { savePaymentInstructionsAction } from "@/lib/actions/payment-settings";

export function PaymentInstructionsForm({ current }: { current: { beneficiary: string; bankName: string; ifsc: string; upiId: string; accountLastFour: string } }) {
  const [state, action, pending] = useActionState(savePaymentInstructionsAction, { ok: false, error: undefined as string | undefined });
  const field = "mt-1 w-full rounded-control border border-border bg-surface px-3 py-2 text-sm";
  return <form action={action} className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="text-sm">Beneficiary name<input name="beneficiary" required minLength={2} maxLength={120} defaultValue={current.beneficiary} className={field}/></label>
      <label className="text-sm">Bank name<input name="bankName" required minLength={2} maxLength={120} defaultValue={current.bankName} className={field}/></label>
      <label className="text-sm">Account number<input name="accountNumber" required inputMode="numeric" pattern="[0-9]{6,24}" autoComplete="off" className={field}/><span className="mt-1 block text-xs text-ink-2">{current.accountLastFour ? `Current account ends in ${current.accountLastFour}. Re-enter the complete number to save changes.` : "Enter the complete account number."}</span></label>
      <label className="text-sm">IFSC<input name="ifsc" required maxLength={11} defaultValue={current.ifsc} className={field}/></label>
      <label className="text-sm">UPI ID (optional)<input name="upiId" maxLength={100} defaultValue={current.upiId} className={field}/></label>
    </div>
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirmed" value="yes" required className="mt-1"/>I checked these payment instructions. They will be used for new partner payment claims.</label>
    <button type="submit" disabled={pending} className="rounded-control bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{pending ? "Saving…" : "Save payment instructions"}</button>
    {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}{state.ok && <p role="status" className="text-sm text-success">Payment instructions saved. Reload to view the updated account ending.</p>}
  </form>;
}
