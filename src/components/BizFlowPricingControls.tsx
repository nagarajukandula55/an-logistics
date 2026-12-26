"use client";
import { useActionState, useState } from "react";
import { approveBizFlowQuoteAction, manageBizFlowAction, setBizFlowZoneAction } from "@/lib/actions/biz-flow-admin";
import { quoteMlbCard, type MlbSellService } from "@/lib/mlb-card-quote";

type Zone = { code: string; pincode: string; state: string | null; zone: string | null; suggestedZone: string | null; automaticSouth: boolean };
type RequestQuote = { id: string; awb: string; zone: string | null; kg: number; approved: boolean };
const input = "rounded border border-border bg-surface p-2 text-sm";
export function BizFlowTerms({ partnerRef, tax, days }: { partnerRef: string; tax: number | null; days: number | null }) {
  const [s, action, pending] = useActionState(manageBizFlowAction, { ok: false });
  return <details className="mt-3"><summary className="cursor-pointer">Update tax and payment terms</summary>
    <form action={action} className="mt-2 flex flex-wrap gap-2">
      <input type="hidden" name="partnerRef" value={partnerRef}/><input type="hidden" name="operation" value="TERMS"/>
      <label>Tax % <input className={input} name="taxPercent" type="number" min="0" max="100" step="0.01" defaultValue={tax == null ? "" : tax / 100} required/></label>
      <label>Payment days <input className={input} name="paymentDays" type="number" min="0" max="365" step="1" defaultValue={days ?? ""} required/></label>
      <button className={input} disabled={pending}>Save terms</button>{s.message && <p>{s.message}</p>}
    </form></details>;
}
function ZoneForm({ partnerRef, location }: { partnerRef: string; location: Zone }) {
  const [s, action, pending] = useActionState(setBizFlowZoneAction, { ok: false });
  return <form action={action} className="mt-2 flex flex-wrap items-center gap-2 text-sm">
    <input type="hidden" name="partnerRef" value={partnerRef}/><input type="hidden" name="pincode" value={location.pincode}/>
    <span>{location.code} · {location.pincode} · {location.state ?? "Unknown state"}</span>
    {location.automaticSouth ? <strong>South MLB</strong> : <>
      <select className={input} name="zone" defaultValue={location.zone ?? location.suggestedZone ?? ""} required><option value="">Confirm origin zone</option>
        {["NZ","WZ","EZ","SR","GAU","SZ"].map(z => <option key={z} value={z}>{z}</option>)}</select>
      <label><input type="checkbox" name="verified" value="yes" required/> Verified</label><button className={input} disabled={pending}>Save zone</button>
    </>}{s.message && <span>{s.message}</span>}
  </form>;
}
function QuoteForm({ partnerRef, request, cards }: { partnerRef: string; request: RequestQuote; cards: { zone: string; services: MlbSellService[] }[] }) {
  const [s, action, pending] = useActionState(approveBizFlowQuoteAction, { ok: false });
  const [service, setService] = useState("EXPRESS"), [lane, setLane] = useState("");
  const card = cards.find(c => c.zone === request.zone)?.services.find(c => c.service === service);
  const lanes = [...new Set(card?.rows.map(r => r.lane) ?? [])];
  let price: number | null = null;
  try { if (lane) price = quoteMlbCard(card, lane, request.kg).amountPaisa; } catch {}
  return <form action={action} className="mt-3 space-y-2 border-t border-border pt-3 text-sm">
    <input type="hidden" name="partnerRef" value={partnerRef}/><input type="hidden" name="requestId" value={request.id}/>
    <strong>{request.awb} · {request.kg} kg · {request.zone ?? "Zone pending"} {request.approved && "· Quote approved"}</strong>
    {request.zone && <><div className="flex flex-wrap gap-2">
      <select className={input} name="service" value={service} onChange={e => { setService(e.target.value); setLane(""); }}>
        {["EXPRESS","AIR_CARGO","SURFACE_CARGO"].map(v => <option key={v}>{v}</option>)}</select>
      <select className={input} name="lane" value={lane} onChange={e => setLane(e.target.value)} required><option value="">Select destination lane</option>{lanes.map(v => <option key={v}>{v}</option>)}</select>
    </div><p>{price == null ? "Select an applicable lane." : `₹${(price / 100).toFixed(2)} before tax`}</p>
    <label><input type="checkbox" name="verified" value="yes" required/> I verified serviceability and destination lane</label>
    <button className={input} disabled={pending || price == null}>Approve MLB quote</button></>}
    {s.message && <p role="status">{s.message}</p>}
  </form>;
}
export function BizFlowPricingControls({ partnerRef, locations, requests, cards, tax, days }: {
  partnerRef: string; locations: Zone[]; requests: RequestQuote[]; cards: { zone: string; services: MlbSellService[] }[]; tax: number | null; days: number | null;
}) {
  return <div className="mt-4 space-y-3"><h3 className="font-semibold">Pickup pricing zones</h3>
    {locations.map(l => <ZoneForm key={l.code} partnerRef={partnerRef} location={l}/>)}
    <BizFlowTerms partnerRef={partnerRef} tax={tax} days={days}/>
    <h3 className="font-semibold">Review shipment quotes</h3>
    {requests.map(r => <QuoteForm key={r.id} partnerRef={partnerRef} request={r} cards={cards}/>)}
  </div>;
}
