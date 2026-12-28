"use client";
import { useActionState } from "react";
import { importBizFlowPartnerAction } from "@/lib/actions/import-biz-flow-partner";

export function ImportBizFlowPartnerForm({ partnerId }: { partnerId: string }) {
  const [state, action, pending] = useActionState(importBizFlowPartnerAction, { ok: false, message: "" });
  return <form action={action} className="space-y-3">
    <input type="hidden" name="partnerId" value={partnerId}/>
    <label className="block text-sm">Agreed GST (%)<input className="input" type="number" name="taxPercent" min="0" max="100" step="0.01" required/></label>
    <label className="block text-sm">Payment terms (days)<input className="input" type="number" name="paymentDays" min="0" max="365" step="1" defaultValue={0} required/></label>
    <p className="text-sm">New clients start with instant per-consignment payment. Change the mode under Managed clients if required.</p>
    <label className="block text-sm"><input type="checkbox" name="verified" value="yes" required/> I verified the business, email, primary address for pickup and delivery, and agreed terms.</label>
    <button className="rounded-control border border-border px-3 py-2 text-sm" disabled={pending}>{pending ? "Linking…" : "Create Logistics ID, enable and email login"}</button>
    {state.message && <p role="status" className={state.ok ? "text-success text-sm" : "text-danger text-sm"}>{state.message}</p>}
  </form>;
}
