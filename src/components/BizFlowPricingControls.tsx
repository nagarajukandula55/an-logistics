"use client";
import { useActionState, useState } from "react";
import { approveBizFlowQuoteAction, manageBizFlowAction, saveBizFlowContentsAction, setBizFlowZoneAction } from "@/lib/actions/biz-flow-admin";
import { quoteMlbCard, type MlbSellService } from "@/lib/mlb-card-quote";
import { dtdcVolumetricDivisor } from "@/lib/volumetric-weight";
import { boxWeights, type ShipmentBox } from "@/lib/shipment-boxes";

type Zone = { code: string; pincode: string; state: string | null; zone: string | null; suggestedZone: string | null; automaticSouth: boolean };
type RequestQuote = { id: string; awb: string; zone: string | null; boxes: ShipmentBox[]; approved: boolean; insurancePaisa: number | null; insuranceRequired: boolean | null; rto: boolean; billedWeight?: number };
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
  const [extra, setExtra] = useState("0");
  const [useBilled, setUseBilled] = useState(false);
  const card = cards.find(c => c.zone === request.zone)?.services.find(c => c.service === service);
  const lanes = [...new Set(card?.rows.map(r => r.lane) ?? [])];
  const weights = boxWeights(request.boxes, dtdcVolumetricDivisor(service));
  const kg = weights.chargeableKg;
  let price: number | null = null;
  try { if (lane) price = quoteMlbCard(card, lane, useBilled && request.billedWeight ? request.billedWeight : kg).amountPaisa; } catch {}
  return <form action={action} className="mt-3 space-y-2 border-t border-border pt-3 text-sm">
    <input type="hidden" name="partnerRef" value={partnerRef}/><input type="hidden" name="requestId" value={request.id}/>
    <strong>{request.awb} · {kg} chargeable kg · {request.zone ?? "Zone pending"} {request.approved && "· Quote approved"}</strong>
    <p>{request.boxes.length} box(es) · Actual {weights.actualKg} kg · Volumetric {weights.volumetricKg} kg</p>
    {request.billedWeight != null && <><p>Approved courier billed weight · {request.billedWeight} kg</p>
      <label className="block"><input type="checkbox" name="useBilledWeight" value="yes" checked={useBilled} onChange={e => setUseBilled(e.target.checked)}/> Calculate quote using courier billed weight</label>
      {useBilled && <label className="block"><input type="checkbox" name="billedWeightAgreed" value="yes" required/> Partner agreed to this billed weight and revised quote</label>}</>}
    {request.zone && <><div className="flex flex-wrap gap-2">
      <select className={input} name="service" value={service} onChange={e => { setService(e.target.value); setLane(""); }}>
        {["EXPRESS","AIR_CARGO","SURFACE_CARGO"].map(v => <option key={v}>{v}</option>)}</select>
      <select className={input} name="lane" value={lane} onChange={e => setLane(e.target.value)} required><option value="">Select destination lane</option>{lanes.map(v => <option key={v}>{v}</option>)}</select>
    </div><p>{price == null ? "Select an applicable lane." : `Freight ₹${(price / 100).toFixed(2)} · Insurance ₹${((request.insurancePaisa ?? 0) / 100).toFixed(2)} · Total ₹${((price + (request.insurancePaisa ?? 0)) / 100).toFixed(2)} before tax`}</p>
    <label className="block">Agreed additional charges ₹ <input className={input} name="extraRupees" type="number" min="0" max="999999" step="0.01" value={extra} onChange={e => setExtra(e.target.value)} required/></label>
    {Number(extra) > 0 && <><label className="block">Charge reason <input className={input} name="extraReason" maxLength={300} required/></label>
      <label className="block"><input type="checkbox" name="extrasAgreed" value="yes" required/> Partner agreed to the additional charge</label></>}
    {Number(extra) <= 0 && <input type="hidden" name="extraReason" value=""/>}
    {price != null && (Number(extra) > 0 || request.rto) && <p>Total including {request.rto ? "return freight and " : ""}extras ₹{(price / 100 + (request.rto ? price / 100 : 0) + (request.insurancePaisa ?? 0) / 100 + Number(extra)).toFixed(2)} before tax</p>}
    <label><input type="checkbox" name="verified" value="yes" required/> I verified serviceability and destination lane</label>
    {request.insuranceRequired && <label className="block"><input type="checkbox" name="insuranceConfirmed" value="yes" required/> Insurance arrangement and terms confirmed</label>}
    {request.rto && <label className="block"><input type="checkbox" name="rtoAgreed" value="yes" required/> Partner agreed to RTO at forwarding freight{price != null && ` ₹${(price / 100).toFixed(2)}`}</label>}
    <button className={input} disabled={pending || price == null || request.insurancePaisa == null}>Approve MLB quote</button></>}
    {s.message && <p role="status">{s.message}</p>}
  </form>;
}
function LegacyContentsForm({ partnerRef, requestId }: { partnerRef: string; requestId: string }) {
  const [s, action, pending] = useActionState(saveBizFlowContentsAction, { ok: false });
  return <form action={action} className="space-y-2 border-t border-border pt-3 text-sm">
    <input type="hidden" name="partnerRef" value={partnerRef}/><input type="hidden" name="requestId" value={requestId}/>
    <p>Confirm missing details with the partner before quoting.</p>
    <label className="block">Packed items, one per line as name | quantity<textarea className={input} name="packedItems" required/></label>
    <label className="block">Declared value ₹ <input className={input} name="declaredValue" type="number" min="0.01" max="10000000" step="0.01" required/></label>
    <div className="grid gap-2 sm:grid-cols-2">{[["pickupContactName","Pickup contact"],["pickupContactPhone","Pickup mobile"],["deliveryContactName","Recipient name"],["deliveryContactPhone","Recipient mobile"],["pickupDate","Pickup date"]].map(([name, label]) =>
      <label key={name}>{label} <input className={input} name={name} type={name === "pickupDate" ? "date" : "text"} required/></label>)}</div>
    <label>Invoice number (optional) <input className={input} name="invoiceNumber" maxLength={100}/></label>
    <label>E-way bill (optional) <input className={input} name="ewayBill" pattern="[0-9]{12}" maxLength={12}/></label>
    <select className={input} name="insuranceRequired" defaultValue="" required><option value="">Insurance required?</option><option value="yes">Yes, 2.5% of value</option><option value="no">No</option></select>
    <label className="block"><input type="checkbox" name="verified" value="yes" required/> Partner confirmed these details</label>
    <label className="block"><input type="checkbox" name="restrictedGoodsClear" value="yes" required/> Partner confirmed no prohibited goods</label>
    <button className={input} disabled={pending}>Save details</button>{s.message && <p role="status">{s.message}</p>}
  </form>;
}
export function BizFlowPricingControls({ partnerRef, locations, requests, legacyRequests, cards, tax, days }: {
  partnerRef: string; locations: Zone[]; requests: RequestQuote[]; legacyRequests: string[]; cards: { zone: string; services: MlbSellService[] }[]; tax: number | null; days: number | null;
}) {
  return <div className="mt-4 space-y-3"><h3 className="font-semibold">Pickup pricing zones</h3>
    {locations.map(l => <ZoneForm key={l.code} partnerRef={partnerRef} location={l}/>)}
    <BizFlowTerms partnerRef={partnerRef} tax={tax} days={days}/>
    {legacyRequests.map(id => <LegacyContentsForm key={id} partnerRef={partnerRef} requestId={id}/>)}
    <h3 className="font-semibold">Review shipment quotes</h3>
    {requests.map(r => <QuoteForm key={r.id} partnerRef={partnerRef} request={r} cards={cards}/>)}
  </div>;
}
