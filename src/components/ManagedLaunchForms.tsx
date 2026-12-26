"use client";
import { useActionState, useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { saveManagedRateAction, draftManagedInvoiceAction, changeManagedInvoiceAction } from "@/lib/actions/managed-billing";
import { createManagedTelegramLink, disconnectManagedTelegram } from "@/lib/actions/managed-telegram";
import { dispatchManagedAction, resolveManagedNotificationAction } from "@/lib/actions/managed-notifications";
import type { ManagedState } from "@/lib/actions/managed-operations";

type Action = (state: ManagedState, form: FormData) => Promise<ManagedState>;
function Form({ action, children, label }: { action: Action; children: React.ReactNode; label: string }) {
  const [s, submit, pending] = useActionState(action, { ok: false });
  return <form action={submit} className="flex flex-col gap-2">{children}{s.error && <p role="alert" className="text-danger text-sm">{s.error}</p>}{s.message && <p role="status" className="text-success text-sm">{s.message}</p>}<Button type="submit" loading={pending}>{label}</Button></form>;
}
export function BillingSetup({ customerId, customer, rate, bizFlow = false }: {
  customerId: string; customer: { billingName: string | null; billingAddress: string | null; gstin: string | null };
  bizFlow?: boolean;
  rate: { stepKg: number; divisor: number; pricePerStepPaisa: number; taxBasisPoints: number; paymentDays: number } | null;
}) {
  const fields = [
    ["billingName", "Billing name", customer.billingName ?? "", "text"], ["billingAddress", "Billing address", customer.billingAddress ?? "", "text"],
    ["gstin", "GSTIN (optional)", customer.gstin ?? "", "text"], ["stepKg", "Weight increment (kg)", rate?.stepKg ?? "", "number"],
    ["divisor", "Volumetric divisor (cm³/kg)", rate?.divisor ?? "", "number"],
    ["priceRupees", "Price per increment (₹)", rate ? rate.pricePerStepPaisa / 100 : "", "number"],
    ["taxPercent", "Tax (%)", rate ? rate.taxBasisPoints / 100 : "", "number"], ["paymentDays", "Payment terms (days)", rate?.paymentDays ?? "", "number"],
  ];
  return <div className="grid gap-6 lg:grid-cols-2">{!bizFlow && <Form action={saveManagedRateAction} label="Save billing settings"><input type="hidden" name="customerId" value={customerId}/>
    {fields.map(([name, label, value, type]) => <Field key={name} label={String(label)}><Input name={String(name)} type={String(type)} defaultValue={value} step={type === "number" ? "0.01" : undefined} required={name !== "gstin"}/></Field>)}
  </Form>}<Form action={draftManagedInvoiceAction} label="Create draft invoice"><input type="hidden" name="customerId" value={customerId}/><p className="text-sm">Includes unbilled shipments delivered within the India-time date range.{bizFlow && " Each shipment needs an approved MLB quote."}</p><Field label="Delivered from"><Input name="from" type="date" required/></Field><Field label="Delivered through"><Input name="to" type="date" required/></Field></Form></div>;
}
export function InvoiceAction({ id, operation }: { id: string; operation: "ISSUE" | "PAID" | "DELETE" }) {
  return <Form action={changeManagedInvoiceAction} label={operation === "ISSUE" ? "Issue invoice" : operation === "PAID" ? "Record payment" : "Delete draft"}><input type="hidden" name="invoiceId" value={id}/><input type="hidden" name="operation" value={operation}/>{operation === "PAID" && <Field label="Payment reference"><Input name="paymentRef" required/></Field>}</Form>;
}
export function TelegramConnection({ linked }: { linked: boolean }) {
  const [url, setUrl] = useState(""), [error, setError] = useState("");
  const [pending, start] = useTransition();
  function create(kind: "personal" | "group") { start(async () => { try { const r = await createManagedTelegramLink(kind); setUrl(r.url); setError(""); } catch { setError("Telegram is unavailable. Contact operations."); } }); }
  return <div className="space-y-3"><p className="text-sm">{linked ? "Telegram is linked." : "No Telegram chat linked."} Links expire after 15 minutes.</p>
    <div className="flex flex-wrap gap-3"><Button type="button" loading={pending} onClick={() => create("personal")}>Link personal chat</Button><Button type="button" loading={pending} onClick={() => create("group")}>Link group</Button>
    {linked && <button type="button" className="underline text-sm" onClick={() => start(async () => { await disconnectManagedTelegram(); setUrl(""); })}>Disconnect</button>}</div>
    {url && <a href={url} target="_blank" rel="noreferrer" className="text-accent underline">Open Telegram to finish linking</a>}{error && <p role="alert">{error}</p>}</div>;
}
export function NotificationControls({ items }: { items: { id: string; status: string; channel: string; audience: string; lastError: string | null }[] }) {
  return <div className="space-y-3"><Form action={dispatchManagedAction} label="Send up to 25 pending notifications"><label className="text-sm"><input type="checkbox" name="confirm" value="yes" required/> I authorize sending pending messages to configured destinations.</label></Form>
    {items.map(n => <details key={n.id} className="border-t border-border py-2 text-sm"><summary>{n.channel} · {n.audience} · {n.status}</summary><p>{n.lastError}</p>
      {["FAILED", "UNCERTAIN", "SENDING"].includes(n.status) && (["RETRY", "SENT"] as const).map(op => <Form key={op} action={resolveManagedNotificationAction} label={op === "RETRY" ? "Retry after verification" : "Mark sent"}><input type="hidden" name="id" value={n.id}/><input type="hidden" name="operation" value={op}/><label><input type="checkbox" name="verified" value="yes" required/> I checked provider delivery.</label></Form>)}</details>)}</div>;
}
export function PrintInvoice() { return <button type="button" className="rounded-control border border-border px-3 py-2 print:hidden" onClick={() => window.print()}>Print / save PDF</button>; }
