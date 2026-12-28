"use client";
import { useActionState, useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { saveManagedRateAction, draftManagedInvoiceAction, changeManagedInvoiceAction, reviewDirectShipmentBillingAction, sendManagedInvoiceAction, saveManagedBillingCycleAction, draftPrepaymentInvoiceAction } from "@/lib/actions/managed-billing";
import { createManagedTelegramLink, disconnectManagedTelegram, createLocationTelegramLink, disconnectLocationTelegram } from "@/lib/actions/managed-telegram";
import { dispatchManagedAction, resolveManagedNotificationAction } from "@/lib/actions/managed-notifications";
import type { ManagedState } from "@/lib/actions/managed-operations";

type Action = (state: ManagedState, form: FormData) => Promise<ManagedState>;
function Form({ action, children, label }: { action: Action; children: React.ReactNode; label: string }) {
  const [s, submit, pending] = useActionState(action, { ok: false });
  return <form action={submit} className="flex flex-col gap-2">{children}{s.error && <p role="alert" className="text-danger text-sm">{s.error}</p>}{s.message && <p role="status" className="text-success text-sm">{s.message}</p>}<Button type="submit" loading={pending}>{label}</Button></form>;
}
export function BillingSetup({ customerId, customer, rate, cycle, hasCutover = false, bizFlow = false }: {
  customerId: string; customer: { billingName: string | null; billingAddress: string | null; billingEmail: string | null; billingState: string | null; gstin: string | null };
  cycle: "PER_SHIPMENT" | "FORTNIGHTLY" | "MONTHLY";
  hasCutover?: boolean;
  bizFlow?: boolean;
  rate: { stepKg: number; divisor: number; pricePerStepPaisa: number; taxBasisPoints: number; paymentDays: number } | null;
}) {
  const fields = [
    ["billingName", "Billing name", customer.billingName ?? "", "text"], ["billingAddress", "Billing address", customer.billingAddress ?? "", "text"],
    ["billingEmail", "Billing email", customer.billingEmail ?? "", "email"], ["billingStateCode", "Billing GST state code", customer.gstin?.slice(0, 2) ?? "", "text"],
    ["gstin", "GSTIN (optional)", customer.gstin ?? "", "text"], ["stepKg", "Weight increment (kg)", rate?.stepKg ?? "", "number"],
    ["divisor", "Volumetric divisor (cm³/kg)", rate?.divisor ?? "", "number"],
    ["priceRupees", "Price per increment (₹)", rate ? rate.pricePerStepPaisa / 100 : "", "number"],
    ["taxPercent", "GST (%) for standard domestic courier, verify before use", rate ? rate.taxBasisPoints / 100 : 18, "number"], ["paymentDays", "Payment terms (days)", rate?.paymentDays ?? "", "number"],
  ];
  return <div className="grid gap-6 lg:grid-cols-2">
    <Form action={saveManagedBillingCycleAction} label="Save billing mode"><input type="hidden" name="customerId" value={customerId}/>
      <Field label="Billing mode"><select className="input" name="managedBillingCycle" defaultValue={cycle}>
        <option value="PER_SHIPMENT">Instant per consignment</option><option value="FORTNIGHTLY">Fortnightly</option><option value="MONTHLY">Monthly</option>
      </select></Field><p className="text-sm">Instant clients must pay before staff books the courier. Resolve outstanding work before changing modes.</p>
    </Form>
    {!bizFlow && <Form action={saveManagedRateAction} label="Save billing settings"><input type="hidden" name="customerId" value={customerId}/>
    {fields.map(([name, label, value, type]) => <Field key={name} label={String(label)}><Input name={String(name)} type={String(type)} defaultValue={value} step={type === "number" ? "0.01" : undefined} required={name !== "gstin"}/></Field>)}
  </Form>}{(!bizFlow || (hasCutover && !!rate)) && <Form action={reviewDirectShipmentBillingAction} label="Save shipment billing review"><input type="hidden" name="customerId" value={customerId}/>
    <p className="text-sm">Review each direct-client shipment before invoicing. The current rate is saved with the review.</p>
    <Field label="Shipment AWB"><Input name="awb" required/></Field>
    <Field label="Declared value (INR)"><Input name="declaredValue" type="number" min="0.01" step="0.01" required/></Field>
    <Field label="Insurance required"><select className="input" name="insuranceRequired" required defaultValue=""><option value="">Select</option><option value="yes">Yes, 2.5%</option><option value="no">No</option></select></Field>
    <Field label="Agreed additional charges (INR)"><Input name="extras" type="number" min="0" step="0.01" defaultValue="0" required/></Field>
    <Field label="Charge reason / review note"><Input name="reason" maxLength={300}/></Field>
    <label className="text-sm"><input type="checkbox" name="verified" value="yes" required/> I verified the shipment, agreed rate and charges.</label>
  </Form>}{(cycle !== "PER_SHIPMENT" || hasCutover) && <Form action={draftManagedInvoiceAction} label="Create draft invoice"><input type="hidden" name="customerId" value={customerId}/><p className="text-sm">{cycle === "PER_SHIPMENT" ? "Only shipments from before the instant-payment cutover are included." : cycle === "MONTHLY" ? "Select a full calendar month." : "Select days 1–15 or 16–month end."} Includes unbilled delivered shipments.{bizFlow ? " Each shipment needs an approved MLB quote." : " Each shipment needs a billing review."}</p><Field label="Delivered from"><Input name="from" type="date" required/></Field><Field label="Delivered through"><Input name="to" type="date" required/></Field></Form>}</div>;
}
export function PrepaymentDraft({ requestId, bizFlow }: { requestId: string; bizFlow: boolean }) {
  return <Form action={draftPrepaymentInvoiceAction} label="Create prepayment invoice draft">
    <input type="hidden" name="requestId" value={requestId}/>
    {!bizFlow && <><Field label="Agreed additional charges (INR)"><Input name="extras" type="number" min="0" max="999999" step="0.01" defaultValue="0" required/></Field>
      <Field label="Reason for additional charges"><Input name="reason" maxLength={300}/></Field>
      <label className="text-sm"><input type="checkbox" name="verified" value="yes" required/> I verified the rate and agreed charges with the client.</label></>}
  </Form>;
}
export function InvoiceAction({ id, operation, bankVerification = false, claimRef }: { id: string; operation: "ISSUE" | "PAID" | "DELETE"; bankVerification?: boolean; claimRef?: string | null }) {
  return <Form action={changeManagedInvoiceAction} label={operation === "ISSUE" ? "Issue invoice" : operation === "PAID" ? "Record payment" : "Delete draft"}><input type="hidden" name="invoiceId" value={id}/><input type="hidden" name="operation" value={operation}/>{operation === "PAID" && <>
    <Field label="Payment reference"><Input name="paymentRef" defaultValue={claimRef ?? ""} required/></Field>
    {bankVerification && <label className="text-sm"><input type="checkbox" name="bankVerified" value="yes" required/> Full amount verified in bank statement</label>}</>}</Form>;
}
export function SendInvoice({ id, hasPdf }: { id: string; hasPdf: boolean }) {
  return <Form action={sendManagedInvoiceAction} label="Send invoice"><input type="hidden" name="invoiceId" value={id}/>
    <label className="text-sm">Delivery channel<select className="input" name="channel"><option value="EMAIL">Billing email</option><option value="TELEGRAM">Main admin Telegram chat</option></select></label>
    {!hasPdf && <><Field label="Invoice PDF (optional, up to 4 MB)"><Input name="invoicePdf" type="file" accept="application/pdf"/></Field>
    <label className="text-xs"><input type="checkbox" name="verifiedPdf" value="yes"/> I verified the uploaded PDF matches this issued invoice.</label></>}
    {hasPdf && <a className="text-accent underline" href={`/api/managed-invoice-pdf/${id}`}>Download saved PDF</a>}
    <p className="text-xs">The secure link and summary are sent automatically. An uploaded or previously saved PDF is attached. Use Print / Save PDF on the invoice to create a copy.</p>
  </Form>;
}
export function RejectPaymentClaim({ id }: { id: string }) {
  return <Form action={changeManagedInvoiceAction} label="Reject reference and allow resubmission">
    <input type="hidden" name="invoiceId" value={id}/><input type="hidden" name="operation" value="REJECT_CLAIM"/>
    <label className="text-sm"><input type="checkbox" name="confirmed" value="yes" required/> Reference could not be verified</label>
  </Form>;
}
export function TelegramConnection({ linked, locationId }: { linked: boolean; locationId?: string }) {
  const [url, setUrl] = useState(""), [error, setError] = useState("");
  const [pending, start] = useTransition();
  function create(kind: "personal" | "group") { start(async () => { try { const r = locationId ? await createLocationTelegramLink(locationId, kind) : await createManagedTelegramLink(kind); setUrl(r.url); setError(""); } catch { setError("Telegram is unavailable. Contact operations."); } }); }
  return <div className="space-y-3"><p className="text-sm">{linked ? "Telegram is linked." : "No Telegram chat linked."} Links expire after 15 minutes.</p>
    <div className="flex flex-wrap gap-3"><Button type="button" loading={pending} onClick={() => create("personal")}>Link personal chat</Button><Button type="button" loading={pending} onClick={() => create("group")}>Link group</Button>
    {linked && <button type="button" className="underline text-sm" onClick={() => start(async () => { if (locationId) await disconnectLocationTelegram(locationId); else await disconnectManagedTelegram(); setUrl(""); })}>Disconnect</button>}</div>
    {url && <a href={url} target="_blank" rel="noreferrer" className="text-accent underline">Open Telegram to finish linking</a>}{error && <p role="alert">{error}</p>}</div>;
}
export function NotificationControls({ items }: { items: { id: string; status: string; channel: string; audience: string; lastError: string | null }[] }) {
  return <div className="space-y-3"><Form action={dispatchManagedAction} label="Send up to 25 pending notifications"><label className="text-sm"><input type="checkbox" name="confirm" value="yes" required/> I authorize sending pending messages to configured destinations.</label></Form>
    {items.map(n => <details key={n.id} className="border-t border-border py-2 text-sm"><summary>{n.channel} · {n.audience} · {n.status}</summary><p>{n.lastError}</p>
      {["FAILED", "UNCERTAIN", "SENDING"].includes(n.status) && (["RETRY", "SENT"] as const).map(op => <Form key={op} action={resolveManagedNotificationAction} label={op === "RETRY" ? "Retry after verification" : "Mark sent"}><input type="hidden" name="id" value={n.id}/><input type="hidden" name="operation" value={op}/><label><input type="checkbox" name="verified" value="yes" required/> I checked provider delivery.</label></Form>)}</details>)}</div>;
}
export function PrintInvoice() { return <button type="button" className="rounded-control border border-border px-3 py-2 print:hidden" onClick={event => {
  const invoice = event.currentTarget.closest("[data-invoice-print]");
  if (!invoice) return;
  document.body.classList.add("printing-invoice"); invoice.classList.add("selected-invoice");
  const cleanup = () => { document.body.classList.remove("printing-invoice"); invoice.classList.remove("selected-invoice"); };
  window.addEventListener("afterprint", cleanup, { once: true }); window.print();
}}>Print / save PDF</button>; }
