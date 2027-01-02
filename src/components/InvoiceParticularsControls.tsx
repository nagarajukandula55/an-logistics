"use client";
import { useActionState } from "react";
import { changeManagedInvoiceAction } from "@/lib/actions/managed-billing";
import { GST_STATES } from "@/lib/gst-state-codes";

export function InvoiceParticularsControls({ id, status, defaultState, defaultEmail, eInvoiceRequested, issuePending, missingLines }: { id: string; status: string; defaultState?: string; defaultEmail?: string; eInvoiceRequested?: boolean; issuePending?: boolean; missingLines: { id: string; awb: string }[] }) {
  const [state, action, pending] = useActionState(changeManagedInvoiceAction, { ok: false });
  const codes = Object.entries(GST_STATES).map(([code, name]) => <option key={code} value={code}>{name} ({code})</option>);
  return <div className="space-y-3 print:hidden">
    <form action={action} className="space-y-2">
      <input type="hidden" name="invoiceId" value={id}/>
      <input type="hidden" name="operation" value={status === "DRAFT" ? "PREPARE" : "ISSUE"}/>
      {status === "DRAFT" ? <>
        <label className="block">Billing email<input className="input" type="email" name="billingEmail" defaultValue={defaultEmail} required/></label>
        <label className="block">Buyer billing state<select className="input" name="billingStateCode" defaultValue={defaultState ?? ""} required><option value="">Select state</option>{codes}</select></label>
        <label className="block">Place of supply<select className="input" name="placeOfSupplyCode" required defaultValue=""><option value="">Select state</option>{codes}</select></label>
        <label className="block">Service accounting code (SAC)<input className="input" name="sacCode" pattern="[0-9]{4}|[0-9]{6}|[0-9]{8}" defaultValue="996812" required/></label>
        <p className="text-sm">Standard tax invoice. Verify the courier classification and GST treatment before preparing.</p>
        <label className="block">Accounting e-invoice decision<select className="input" name="eInvoice" defaultValue="not-required">
          <option value="not-required">Standard invoice</option><option value="required">Accounting requires IRN and signed QR</option>
        </select></label>
        {missingLines.map(line => <label key={line.id} className="block">Delivery address for {line.awb}<input className="input" name={`delivery:${line.id}`} minLength={10} maxLength={500} required/></label>)}
        <label className="block"><input type="checkbox" name="forwardCharge" value="yes" required/> Confirm forward charge applies</label>
        <label className="block"><input type="checkbox" name="verified" value="yes" required/> Verify buyer, seller, SAC, place of supply and tax treatment</label>
      </> : <>
        {issuePending && <p role="status">Accounting publication is pending. Retry the same invoice after checking Accounting. Its particulars are locked.</p>}
        {eInvoiceRequested && !issuePending && <><label className="block">IRN<input className="input" name="irn" pattern="[a-fA-F0-9]{64}" maxLength={64} required/></label>
        <label className="block">Signed e-invoice QR PNG<input type="file" name="signedQr" accept="image/png" required/></label></>}
        <label className="block"><input type="checkbox" name="verified" value="yes" required/> I verified the invoice and any required IRN and signed QR</label>
      </>}
      <button className="btn-outline" disabled={pending}>{status === "DRAFT" ? "Prepare and reserve invoice number" : issuePending ? "Retry Accounting publication" : "Issue invoice"}</button>
    </form>
    {status === "REVIEW" && !issuePending && <form action={action}><input type="hidden" name="invoiceId" value={id}/><input type="hidden" name="operation" value="VOID"/>
      <label><input type="checkbox" name="verified" value="yes" required/> Retain this number as void</label> <button className="btn-outline" disabled={pending}>Void preparation</button></form>}
    {state.error && <p role="alert">{state.error}</p>}{state.message && <p role="status">{state.message}</p>}
  </div>;
}
