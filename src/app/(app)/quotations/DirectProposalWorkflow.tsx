"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { activateDirectProposalCustomerAction, confirmDirectProposalRatesAction, linkDirectProposalCustomerAction } from "@/lib/actions/proposal-workflow";
import { Button } from "@/components/ui/Button";

type DirectQuote = {
  id: string; quoteNumber: string; name: string; email: string; status: string;
  customerId: string | null; customerActive: boolean; agreement: { id: string; status: string; sellRateCardId: string | null } | null;
};
type DraftSlab = { zone: string; minWeightKg: string; maxWeightKg: string; price: string };
const emptySlab = (): DraftSlab => ({ zone: "", minWeightKg: "", maxWeightKg: "", price: "" });
const field = "w-full rounded-control border border-border bg-surface px-3 py-2 text-sm text-ink";

function DirectRow({ quote, existingCustomers, couriers }: { quote: DirectQuote; existingCustomers: { id: string; name: string; email: string | null; isActive: boolean }[]; couriers: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [password, setPassword] = useState("");
  const [slabs, setSlabs] = useState<DraftSlab[]>([emptySlab()]);
  const [chosenCouriers, setChosenCouriers] = useState<string[]>([]);
  const matches = existingCustomers.filter(c => c.email?.toLowerCase() === quote.email.toLowerCase() && !quote.customerId && !c.isActive);
  function submit(action: () => Promise<{ ok: boolean; error?: string }>) {
    setError(""); setMessage("");
    start(async () => { try { const result = await action(); if (!result.ok) { setError(result.error || "Could not save"); return; } setMessage("Saved. Continue with the next step."); router.refresh(); } catch (e) { setError(e instanceof Error ? e.message : "Could not save"); } });
  }
  const step = quote.customerActive ? "Active" : quote.agreement?.status === "SIGNED" ? "Signed - activate" : quote.agreement ? `Agreement ${quote.agreement.status.toLowerCase()}` : quote.status === "ACCEPTED" ? "Final rates confirmed" : quote.customerId ? "Customer linked" : "Sent - add customer";
  return <details className="rounded-control border border-border p-4">
    <summary className="cursor-pointer text-sm font-semibold text-ink">{quote.name} · {quote.quoteNumber} · {step}</summary>
    <p className="mt-3 text-sm text-ink-2">{quote.email} · <a className="text-accent underline" href={`/api/quotations/${quote.id}`} target="_blank" rel="noreferrer">Review sent proposal</a></p>
    {!quote.customerId && quote.status === "SENT" && <form className="mt-4 grid gap-3 sm:grid-cols-2" action={fd => submit(() => linkDirectProposalCustomerAction(fd))}>
      <input type="hidden" name="quotationId" value={quote.id} />
      <label className="text-sm">Client / company name<input name="name" required minLength={2} defaultValue={quote.name} className={field} /></label>
      <label className="text-sm">Customer type<select name="kind" required defaultValue="" className={field}><option value="">Choose type</option><option value="BUSINESS">Business</option><option value="INDIVIDUAL">Individual</option></select></label>
      <label className="text-sm">Email<input name="billingEmail" type="email" required readOnly value={quote.email} className={field} /></label>
      <label className="text-sm">Mobile number<input name="phone" required placeholder="10-digit mobile" className={field} /></label>
      <label className="text-sm">Billing state<input name="billingState" required placeholder="State for invoices" className={field} /></label>
      <label className="text-sm sm:col-span-2">Billing address<textarea name="address" required minLength={10} rows={2} className={field} /></label>
      {matches.length > 0 && <label className="text-sm sm:col-span-2">Existing customer<select name="existingCustomerId" defaultValue="" className={field}><option value="">Select an existing customer, or create a new one</option>{matches.map(c => <option key={c.id} value={c.id}>{c.name} · {c.email}</option>)}</select></label>}
      <p className="text-xs text-ink-3 sm:col-span-2">Customer account is prepared inactive; invoices use fortnightly billing. No login is issued until the agreement is signed.</p>
      <Button type="submit" loading={pending} disabled={pending}>Link customer</Button>
    </form>}
    {quote.customerId && quote.status === "SENT" && <div className="mt-4 space-y-3">
      <h3 className="font-semibold text-ink">Record final rates after discussion</h3>
      <p className="text-xs text-ink-2">Enter the agreed booking price for each LOCAL, REGIONAL or NATIONAL zone and weight band. The booking system currently uses these three zones and one price per band for all services. The indicative Air/Surface/Metro tables are for discussion; do not copy them directly into a billing card. Include only lanes agreed with the customer.</p>
      <form action={fd => submit(() => confirmDirectProposalRatesAction(fd))} className="space-y-3">
        <input type="hidden" name="quotationId" value={quote.id} />
        <input type="hidden" name="slabsJson" value={JSON.stringify(slabs.map(s => ({ zone: s.zone, minWeightKg: Number(s.minWeightKg), maxWeightKg: Number(s.maxWeightKg), price: Number(s.price) })))} />
        <div className="grid gap-2 sm:grid-cols-2"><label className="text-sm">Final rate card name<input name="cardName" required minLength={3} className={field} /></label><label className="text-sm">Effective date<input name="effectiveFrom" type="date" required className={field} /></label></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[580px] text-sm"><thead><tr>{["Booking zone", "From kg", "To kg", "Price (₹)", ""].map(h => <th key={h} className="p-1 text-left">{h}</th>)}</tr></thead><tbody>{slabs.map((s, i) => <tr key={i}>
          <td className="p-1"><select aria-label="Booking zone" required value={s.zone} onChange={e => setSlabs(prev => prev.map((x, j) => j === i ? { ...x, zone: e.target.value } : x))} className={field}><option value="">Choose zone</option><option value="LOCAL">Local</option><option value="REGIONAL">Regional</option><option value="NATIONAL">National</option></select></td>
          {(["minWeightKg", "maxWeightKg", "price"] as const).map(key => <td key={key} className="p-1"><input aria-label={key} type="number" required min="0" step="0.01" value={s[key]} onChange={e => setSlabs(prev => prev.map((x, j) => j === i ? { ...x, [key]: e.target.value } : x))} className={field} /></td>)}
          <td><button type="button" className="text-danger" disabled={slabs.length === 1} onClick={() => setSlabs(prev => prev.filter((_, j) => j !== i))}>Remove</button></td>
        </tr>)}</tbody></table></div>
        <Button type="button" size="sm" variant="secondary" onClick={() => setSlabs(prev => [...prev, emptySlab()])}>Add weight band</Button>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirmed" required />I discussed these final rates with the client and checked the price and weight of every booking band.</label>
        <Button type="submit" loading={pending} disabled={pending}>Confirm final rates</Button>
      </form>
    </div>}
    {quote.status === "ACCEPTED" && !quote.agreement && <p className="mt-3 text-sm">Final booking rates are saved. Open <a href="/agreements" className="text-accent underline">Agreements</a>, select this customer and the finalized rate card, review the PDF and send it for signature.</p>}
    {quote.agreement && <p className="mt-3 text-sm">Agreement: <a className="text-accent underline" href={`/agreements/${quote.agreement.id}/preview`}>Review agreement and rate schedule</a> · {quote.agreement.status}. {quote.agreement.status !== "SIGNED" && "Continue in Agreements and wait for the signed status."}</p>}
    {quote.agreement?.status === "SIGNED" && !quote.customerActive && <div className="mt-4 space-y-3"><p className="text-sm">Allocate couriers, then activate the customer login. The temporary password is shown once below.</p><div className="flex flex-wrap gap-3">{couriers.map(c => <label key={c.id} className="text-sm"><input type="checkbox" checked={chosenCouriers.includes(c.id)} onChange={e => setChosenCouriers(prev => e.target.checked ? [...prev, c.id] : prev.filter(x => x !== c.id))} /> {c.name}</label>)}</div><Button type="button" disabled={!chosenCouriers.length || pending} loading={pending} onClick={() => { setError(""); start(async () => { try { const result = await activateDirectProposalCustomerAction(quote.id, chosenCouriers); if (!result.ok) { setError(result.error); return; } setPassword(result.password); router.refresh(); } catch (e) { setError(e instanceof Error ? e.message : "Activation failed"); } }); }}>Activate login</Button></div>}
    {password && <p role="status" className="mt-3 break-all text-sm text-success">Share securely with {quote.email}: temporary password {password}. Password change is required at first login.</p>}
    {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}{message && <p role="status" className="mt-3 text-sm text-success">{message}</p>}
  </details>;
}

export function DirectProposalWorkflow({ quotes, customers, couriers }: { quotes: DirectQuote[]; customers: { id: string; name: string; email: string | null; isActive: boolean }[]; couriers: { id: string; name: string }[] }) {
  if (!quotes.length) return null;
  return <div className="space-y-3">{quotes.map(q => <DirectRow key={q.id} quote={q} existingCustomers={customers} couriers={couriers} />)}</div>;
}
