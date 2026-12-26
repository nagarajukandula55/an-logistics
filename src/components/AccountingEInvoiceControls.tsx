"use client";
import { useActionState } from "react";
import { setEInvoiceRequirementAction } from "@/lib/actions/accounting-invoice-review";

export function AccountingEInvoiceControls({ id, required }: { id: string; required: boolean }) {
  const [state, action, pending] = useActionState(setEInvoiceRequirementAction, { ok: false });
  return <form action={action} className="space-y-2">
    <input type="hidden" name="invoiceId" value={id}/><input type="hidden" name="required" value={required ? "no" : "yes"}/>
    <label className="block">Reason for decision<input className="input" name="reason" maxLength={500} required/></label>
    <label className="block"><input type="checkbox" name="verified" value="yes" required/> I verified e-invoice applicability</label>
    <button className="btn-outline" disabled={pending}>{required ? "Clear e-invoice requirement" : "Require e-invoice"}</button>
    {state.message && <p role="status">{state.message}</p>}{state.error && <p role="alert">{state.error}</p>}
  </form>;
}
