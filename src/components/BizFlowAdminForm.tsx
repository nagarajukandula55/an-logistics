"use client";
import { useActionState } from "react";
import { manageBizFlowAction } from "@/lib/actions/biz-flow-admin";
export function BizFlowAdminForm({ partnerRef, status }: { partnerRef: string; status: string }) {
  const [state, action, pending] = useActionState(manageBizFlowAction, { ok: false });
  return <form action={action} className="mt-3 space-y-3">
    <input type="hidden" name="partnerRef" value={partnerRef}/>
    <input type="hidden" name="operation" value={status === "PENDING" ? "APPROVE" : status === "ACTIVE" ? "DISABLE" : "ENABLE"}/>
    {status === "PENDING" && <>
      <div className="grid gap-2 sm:grid-cols-2">
        {([["stepKg","Weight increment (kg)","0.01"],["divisor","Volumetric divisor","1"],["priceRupees","Price per increment (₹)","0.01"],["taxPercent","Tax (%)","0.01"],["paymentDays","Payment terms (days)","1"]] as const).map(([name,label,step]) =>
          <label key={name} className="text-sm">{label}<input className="mt-1 w-full rounded border border-border bg-surface p-2" type="number" name={name} min={name === "taxPercent" || name === "paymentDays" || name === "priceRupees" ? "0" : step} step={step} required/></label>)}
      </div><label className="text-sm"><input name="verified" type="checkbox" value="yes" required/> Business details and commercial terms verified</label>
    </>}
    <button className="rounded-control border border-border px-3 py-2 text-sm" disabled={pending}>{status === "PENDING" ? "Approve service" : status === "ACTIVE" ? "Disable service" : "Enable service"}</button>
    {state.message && <p role="status" className={state.ok ? "text-success text-sm" : "text-danger text-sm"}>{state.message}</p>}
  </form>;
}
