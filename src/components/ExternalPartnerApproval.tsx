"use client";
import { useActionState } from "react";
import { approveExternalPartnerAction } from "@/lib/actions/external-partners";

export function ExternalPartnerApproval({ id }: { id: string }) {
  const [state, action, pending] = useActionState(approveExternalPartnerAction, { ok: false });
  return <form action={action} className="space-y-2"><input type="hidden" name="id" value={id}/>
    <label className="block text-sm"><input type="checkbox" name="verified" value="yes" required/> I verified the business, billing details, locations and requested link.</label>
    <button className="btn-outline" disabled={pending}>Approve partner</button>
    {state.error && <p role="alert">{state.error}</p>}{state.message && <p role="status">{state.message}</p>}
  </form>;
}
