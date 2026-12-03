"use client";

import { useState, useTransition } from "react";
import { calculateRoutePricingAction, type RoutePrice } from "@/lib/actions/route-pricing";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";

const money = (value: number) => `₹${value.toFixed(2)}`;

export function RoutePricingCalculator({ canDiscount }: { canDiscount: boolean }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ lane: string; chargeableWeightKg: number; prices: RoutePrice[]; notice: string; endMileTatDays: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [taxPercent, setTaxPercent] = useState("18");
  const [shipmentType, setShipmentType] = useState<"DOC" | "NON_DOC">("DOC");

  return <div>
    <p className="mb-4 text-sm text-ink-2">Enter both pincodes and the actual weight. Material also needs dimensions. The safe estimate uses the highest applicable source lane until the courier confirms the actual lane.</p>
    <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onChange={() => setResult(null)} onSubmit={event => {
      event.preventDefault(); setResult(null); setError(null);
      const data = new FormData(event.currentTarget);
      startTransition(async () => { try { setResult(await calculateRoutePricingAction(data)); } catch (e) { setError(e instanceof Error ? e.message : "Unable to calculate pricing"); } });
    }}>
      <Field label="From pincode" htmlFor="walkin-from"><Input id="walkin-from" name="pickupPincode" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required /></Field>
      <Field label="To pincode" htmlFor="walkin-to"><Input id="walkin-to" name="deliveryPincode" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required /></Field>
      <Field label="Shipment type" htmlFor="walkin-type"><Select id="walkin-type" name="shipmentType" value={shipmentType} onChange={event => setShipmentType(event.target.value as "DOC" | "NON_DOC")}><option value="DOC">Document (Dox)</option><option value="NON_DOC">Material (Non-dox)</option></Select></Field>
      <Field label="Destination lane" htmlFor="walkin-lane" hint="Leave on safe estimate until the lane is confirmed"><Select id="walkin-lane" name="lane" defaultValue="AUTO_SAFE"><option value="AUTO_SAFE">Safe estimate (highest applicable lane)</option><option value="LOCAL">Local</option><option value="REGION">Region</option><option value="ZONE">Zone</option><option value="METRO">Metro</option><option value="ROI_A">ROI A</option><option value="ROI_B">ROI B</option><option value="SPECIAL_DESTINATION">Special destination</option></Select></Field>
      <Field label="Actual weight (kg)" htmlFor="walkin-weight"><Input id="walkin-weight" name="weightKg" type="number" step="0.001" min="0.001" max="1000" required /></Field>
      {shipmentType === "NON_DOC" && <>
        <Field label="Length (cm)" htmlFor="walkin-length" required><Input id="walkin-length" name="lengthCm" type="number" step="0.01" min="0.01" required /></Field>
        <Field label="Width (cm)" htmlFor="walkin-width" required><Input id="walkin-width" name="widthCm" type="number" step="0.01" min="0.01" required /></Field>
        <Field label="Height (cm)" htmlFor="walkin-height" required><Input id="walkin-height" name="heightCm" type="number" step="0.01" min="0.01" required /></Field>
      </>}
      <Field label="Known additional charges (₹)" htmlFor="walkin-extra"><Input id="walkin-extra" name="additionalCharge" type="number" step="0.01" min="0" defaultValue="0" required /></Field>
      <Field label="DTDC pickup required" htmlFor="walkin-pickup"><Select id="walkin-pickup" name="dtdcPickup" defaultValue="YES"><option value="YES">Yes, include workbook pickup charge</option><option value="NO">No, customer drops off</option></Select></Field>
      <Field label="Tax rate (%)" htmlFor="walkin-tax"><Input id="walkin-tax" name="taxPercent" type="number" step="0.01" min="0" max="100" value={taxPercent} onChange={event => setTaxPercent(event.target.value)} required /></Field>
      {canDiscount && <Field label="Optional discount (%)" htmlFor="walkin-discount"><Input id="walkin-discount" name="discountPercent" type="number" step="0.01" min="0" max="100" defaultValue="0" required /></Field>}
      {!canDiscount && <input type="hidden" name="discountPercent" value="0" />}
      <div className="flex items-end"><Button type="submit" loading={pending}>Check walk-in price</Button></div>
    </form>
    {error && <p className="mt-4 text-sm text-danger">{error}</p>}
    {result && <div className="mt-6 space-y-3">
      <p className="text-xs text-ink-3">The source workbook excludes FSC, book cost, pickup charges and GST. The estimate includes applicable FSC and selected DTDC pickup in one shipping price, then estimates GST. Confirm any other applicable charges before collecting payment.</p>
      <p className="text-sm text-ink-2">{result.chargeableWeightKg} kg chargeable weight · {shipmentType === "DOC" ? "Document" : "Material"}{result.lane === "AUTO_SAFE" ? " · conservative lane estimate" : ""}</p>
      <p className="rounded-control border border-border p-3 text-sm text-ink-2">{result.notice}</p>
      {result.prices.length === 0 ? null :
        <div className="grid gap-4 lg:grid-cols-2">{result.prices.map(row => <article key={row.courierName} className="rounded-card border border-border bg-surface-2 p-5">
          <h3 className="font-semibold text-ink">{row.courierName} · Priority {shipmentType === "DOC" ? "Dox" : "Non-dox"}</h3>
          <p className="mt-1 text-xs text-ink-3">{row.lane.replaceAll("_", " ")} lane · {row.source}</p>
          {row.customerTotal == null ? <p className="mt-3 text-sm text-danger">{row.reason}</p> : <>
            <p className="mt-3 text-xs font-medium uppercase tracking-wide text-ink-3">Indicative walk-in amount · confirm before collecting</p>
            <p className="mt-1 text-3xl font-semibold tabular text-ink">{money(row.customerTotal)}</p>
            <div className="mt-3 space-y-1 text-sm text-ink-2"><p>Shipping {money(row.discountedPrice!)}{row.discountedPrice !== row.standardPrice && ` (usual ${money(row.standardPrice)})`}</p><p>Additional charges {money(row.additionalCharge)}</p><p>Tax estimate {money(row.taxAmount!)}</p></div>
          </>}
          {canDiscount && <p className="mt-3 border-t border-border pt-3 text-xs text-ink-3">Internal: courier quote {money(row.courierCost!)} · maximum base-rate discount {row.maximumSafeDiscountPercent!.toFixed(2)}%</p>}
        </article>)}</div>}
      {result.endMileTatDays != null && <p className="text-xs text-ink-3">Destination end-mile component: {result.endMileTatDays} day{result.endMileTatDays === 1 ? "" : "s"}. The source workbook does not provide a full route TAT.</p>}
      <p className="text-xs text-ink-3">Confirm the actual lane, origin pickup, tax, packaging, insurance and COD charges before collecting payment. This check does not save a booking or apply a discount to one.</p>
    </div>}
  </div>;
}
