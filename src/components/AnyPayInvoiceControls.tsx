"use client";
import { useActionState } from "react";
import { manageAnyPayAction } from "@/lib/actions/managed-billing";

export function AnyPayInvoiceControls({ invoiceId, linked }: { invoiceId: string; linked: boolean }) {
  const [state, action, pending] = useActionState(manageAnyPayAction, { ok: false });
  return <form action={action} className="my-3 space-y-2">
    <input type="hidden" name="invoiceId" value={invoiceId}/>
    {linked ? <button className="btn-outline" name="operation" value="SYNC" disabled={pending}>Sync ANy Pay payment status</button> : <>
      <label className="block"><input type="checkbox" name="verified" value="yes" required/> I verified the receiving business.</label>
      <button className="btn-outline" disabled={pending}>Publish to ANy Pay</button>
    </>}
    {state.message && <p role="status">{state.message}</p>}
  </form>;
}
