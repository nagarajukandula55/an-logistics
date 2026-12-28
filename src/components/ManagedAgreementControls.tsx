"use client";
import { useActionState } from "react";
import { createManagedAgreementAction, manageManagedAgreementAction } from "@/lib/actions/managed-agreements";
const input = "w-full rounded-control border border-border bg-surface p-2 text-sm";
function AgreementAction({ id, operation }: { id: string; operation: "SEND" | "RECONCILE" | "CHECK" }) {
  const [s, action, pending] = useActionState(manageManagedAgreementAction, { ok: false });
  return <form action={action} className="space-y-2"><input type="hidden" name="id" value={id}/><input type="hidden" name="operation" value={operation}/>
    {operation === "SEND" && <label className="block text-sm"><input type="checkbox" name="confirm" value="yes" required/> I verified the document and authorized signatories and want to send it.</label>}
    {operation === "RECONCILE" && <input className={input} name="envelope" placeholder="Zoho request ID" required/>}
    <button className="rounded-control border border-border px-3 py-2 text-sm" disabled={pending}>
      {operation === "SEND" ? "Send via Zoho Sign" : operation === "RECONCILE" ? "Link existing envelope" : "Check signing status"}</button>
    {(s.error || s.message) && <p role="status" className="text-sm">{s.error || s.message}</p>}
  </form>;
}
export function ManagedAgreementControls({ customerId, agreements }: { customerId: string; agreements: {
  id: string; title: string; status: string; signerName: string; signerEmail: string; externalEnvelopeId: string | null; signedDriveId: string | null;
}[] }) {
  const [s, action, pending] = useActionState(createManagedAgreementAction, { ok: false });
  return <div className="space-y-4"><form action={action} className="space-y-3">
    <input type="hidden" name="customerId" value={customerId}/>
    {([["title", "Agreement title"], ["signerName", "Client signatory name"], ["signerEmail", "Client signatory email"],
      ["countersignName", "AN signatory name (optional)"], ["countersignEmail", "AN signatory email (optional)"]] as const).map(([key, label]) =>
      <label key={key} className="block text-sm">{label}<input className={input} name={key} type={key.endsWith("Email") ? "email" : "text"} required={!key.startsWith("countersign")}/></label>)}
    <label className="block text-sm">Reviewed agreement PDF<input className={input} name="file" type="file" accept="application/pdf" required/></label>
    <label className="block text-sm"><input type="checkbox" name="embeddedClient" value="yes"/> Let the client sign inside the Logistics portal. The signatory email must match an active portal login.</label>
    <p className="text-sm">Place Zoho Sign tags in the PDF for each signer, such as <code>{"{{S:R1}}"}</code> for the client and <code>{"{{S:R2}}"}</code> for the optional AN countersigner. Keep each tag on one line. If Zoho does not detect the fields, add them to the saved Zoho draft before resuming. Check the commercial terms and billing mode before uploading.</p>
    <label className="block text-sm"><input type="checkbox" name="reviewed" value="yes" required/> Document and signatories reviewed.</label>
    <button className="rounded-control border border-border px-3 py-2" disabled={pending}>Save agreement draft</button>
    {(s.error || s.message) && <p role="status">{s.error || s.message}</p>}
  </form>
  {agreements.map(a => <div key={a.id} className="space-y-2 border-t border-border pt-3"><p><strong>{a.title}</strong> · {a.status}</p><p className="text-sm">{a.signerName} · {a.signerEmail}</p>
    {a.externalEnvelopeId && <p className="text-sm">Zoho request ID {a.externalEnvelopeId}</p>}
    {a.status === "DRAFT" && <AgreementAction id={a.id} operation="SEND"/>}
    {a.status === "SENDING" && (a.externalEnvelopeId ? <AgreementAction id={a.id} operation="SEND"/> : <AgreementAction id={a.id} operation="RECONCILE"/>)}
    {["SENT", "SENDING"].includes(a.status) && a.externalEnvelopeId && <AgreementAction id={a.id} operation="CHECK"/>}
    {a.signedDriveId && <a className="text-accent underline" href={`/api/managed-agreements/${a.id}?staff=1`}>Download signed PDF</a>}
  </div>)}</div>;
}
