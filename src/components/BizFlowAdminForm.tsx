"use client";
import { useActionState } from "react";
import { manageBizFlowAction } from "@/lib/actions/biz-flow-admin";
export function BizFlowAdminForm({ partnerRef, status }: { partnerRef: string; status: string }) {
  const [state, action, pending] = useActionState(manageBizFlowAction, { ok: false });
  return <form action={action} className="mt-3 space-y-3">
    <input type="hidden" name="partnerRef" value={partnerRef}/>
    <input type="hidden" name="operation" value={status === "PENDING" ? "APPROVE" : status === "ACTIVE" ? "DISABLE" : "ENABLE"}/>
    {status === "PENDING" && <>
      <label className="block text-sm">Billing GST state code if missing<input className="input" name="billingStateCode" maxLength={2} pattern="[0-9]{2}"/></label>
      <div className="grid gap-2 sm:grid-cols-2">
        {([["taxPercent","GST (%)","0.01"],["paymentDays","Payment terms (days)","1"]] as const).map(([name,label,step]) =>
          <label key={name} className="text-sm">{label}<input className="mt-1 w-full rounded border border-border bg-surface p-2" type="number" name={name} min="0" max={name === "taxPercent" ? 100 : 365} defaultValue={name === "taxPercent" ? 18 : 0} step={step} required/></label>)}
      </div><p className="text-sm">18% is the proposed rate for standard domestic courier services. Confirm classification and tax treatment before approval.</p><label className="text-sm"><input name="verified" type="checkbox" value="yes" required/> Business details and commercial terms verified</label>
      <p className="text-sm">New My Biz Flow clients start with instant per-consignment payment. Change the mode under Managed clients if required.</p>
    </>}
    <button className="rounded-control border border-border px-3 py-2 text-sm" disabled={pending}>{status === "PENDING" ? "Approve service" : status === "ACTIVE" ? "Disable service" : "Enable service"}</button>
    {state.message && <p role="status" className={state.ok ? "text-success text-sm" : "text-danger text-sm"}>{state.message}</p>}
  </form>;
}
