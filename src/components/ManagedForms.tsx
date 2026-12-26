"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";
import { saveManagedCustomerAction, saveLocationAction, provisionManagedLoginAction, previewManagedImportAction, commitManagedImportAction, inspectManagedImportAction, requestManagedBookingAction, confirmManagedRequestAction, uploadManagedDocumentAction, correctManagedMeasurementsAction, type ManagedState } from "@/lib/actions/managed-operations";
import { managedImportFields } from "@/lib/managed-import-fields";

const initial: ManagedState = { ok: false };
function Result({ state }: { state: ManagedState }) {
  return <>{state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}{state.message && <p role="status" className="text-sm text-success">{state.message}</p>}{state.password && <p className="break-all font-mono text-sm">Temporary password: {state.password}</p>}</>;
}
type Action = (state: ManagedState, form: FormData) => Promise<ManagedState>;
function ActionForm({ action, children, label }: { action: Action; children: React.ReactNode; label: string }) {
  const [state, submit, pending] = useActionState(action, initial);
  return <form action={submit} className="flex flex-col gap-3">{children}<Result state={state}/><Button type="submit" loading={pending}>{label}</Button></form>;
}
function CustomerId({ id }: { id: string }) { return <input type="hidden" name="customerId" value={id}/>; }

export function CreateManagedClient({ existing }: { existing: { id: string; name: string }[] }) {
  return <div className="grid gap-6 lg:grid-cols-2">
    <ActionForm action={saveManagedCustomerAction} label="Create managed client"><h3 className="font-semibold">New client without agreement</h3><Field label="Business name"><Input name="name" required/></Field><Field label="Contact email"><Input name="email" type="email" required/></Field></ActionForm>
    <ActionForm action={saveManagedCustomerAction} label="Enable managed operations"><h3 className="font-semibold">Existing customer</h3><Field label="Customer"><Select name="existingId" required><option value="">Select customer</option>{existing.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field></ActionForm>
  </div>;
}

export function ManagedSetup({ customerId }: { customerId: string }) {
  return <div className="grid gap-6 lg:grid-cols-2">
    <ActionForm action={saveLocationAction} label="Save location"><CustomerId id={customerId}/><h3 className="font-semibold">Add or update location</h3><Field label="Location code"><Input name="code" placeholder="VJA-01" required/></Field><Field label="Location name"><Input name="name" required/></Field><Field label="Use for"><Select name="usage"><option value="PICKUP">Pickup</option><option value="DELIVERY">Delivery</option><option value="BOTH">Pickup and delivery</option></Select></Field><Field label="Address"><Input name="address" required/></Field><Field label="City"><Input name="city" required/></Field><Field label="Pincode"><Input name="pincode" pattern="[1-9][0-9]{5}" required/></Field><Field label="Contact name (optional)"><Input name="contactName"/></Field><Field label="Contact phone (optional)"><Input name="contactPhone" type="tel"/></Field></ActionForm>
    <ActionForm action={provisionManagedLoginAction} label="Create portal login"><CustomerId id={customerId}/><h3 className="font-semibold">Customer portal access</h3><Field label="Login email"><Input name="email" type="email" required/></Field><p className="text-sm text-ink-2">Share the generated temporary password securely.</p></ActionForm>
  </div>;
}

export function ManagedImportForm({ customerId }: { customerId: string }) {
  const form = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<ManagedState>(initial);
  const [ready, setReady] = useState(false);
  const [kind, setKind] = useState<"bookings" | "tracking">("bookings");
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  function inspect() {
    if (!form.current?.reportValidity()) return;
    const data = new FormData(form.current);
    start(async () => {
      const result = await inspectManagedImportAction(data);
      setHeaders(result.headers); setReady(false);
      setMapping(Object.fromEntries(managedImportFields[kind].map(field => [field, result.headers.includes(field) ? field : ""])));
      setState(result.error ? { ok: false, error: result.error } : { ok: true, message: "Review the column mapping, then validate." });
    });
  }
  function run(commit: boolean) {
    if (!form.current?.reportValidity()) return;
    const data = new FormData(form.current);
    start(async () => {
      const result = await (commit ? commitManagedImportAction(data) : previewManagedImportAction(data));
      setState(result); setReady(!commit && result.ok);
    });
  }
  return <form ref={form} onChange={() => { setReady(false); setState(initial); }} onSubmit={e => { e.preventDefault(); if (headers.length) run(false); else inspect(); }} className="flex flex-col gap-3">
    <CustomerId id={customerId}/><Field label="Import type"><Select name="kind" value={kind} onChange={e => { setKind(e.target.value as typeof kind); setHeaders([]); }} disabled={pending}><option value="bookings">DTDC bookings</option><option value="tracking">Daily tracking</option></Select></Field>
    <Field label="Excel or CSV file"><Input type="file" name="file" accept=".xlsx,.csv" onChange={() => setHeaders([])} disabled={pending} required/></Field>
    <p className="text-xs text-ink-2">Maximum 4 MB and 1,000 rows. The first worksheet is read.</p>
    {headers.length > 0 && <><input type="hidden" name="mapping" value={JSON.stringify(mapping)}/><h3 className="font-medium">Map file columns</h3>
      {managedImportFields[kind].map(field => <Field key={field} label={field}><Select value={mapping[field] ?? ""} onChange={e => setMapping(m => ({ ...m, [field]: e.target.value }))}><option value="">Not mapped</option>{headers.map(h => <option key={h} value={h}>{h}</option>)}</Select></Field>)}</>}
    <p className="break-words text-xs">Bookings <code>awb, location_code, delivery_location_code, recipient_name, booking_date, weight_kg, length_cm, breadth_cm, height_cm, reference</code></p>
    <p className="break-words text-xs">Tracking <code>awb, status, event_at, note</code></p>
    <Result state={state}/><Button type="submit" loading={pending}>{headers.length ? "Validate file" : "Read columns"}</Button>
    {ready && <Button type="button" loading={pending} onClick={() => run(true)}>Confirm import</Button>}
  </form>;
}

export function ConfirmRequest({ requestId }: { requestId: string }) {
  return <ActionForm action={confirmManagedRequestAction} label="Confirm booking"><input type="hidden" name="requestId" value={requestId}/><Field label="Imported DTDC AWB"><Input name="awb" required/></Field></ActionForm>;
}
export function ShareDocument({ customerId }: { customerId: string }) {
  return <ActionForm action={uploadManagedDocumentAction} label="Share document"><CustomerId id={customerId}/><Field label="Shipment AWB"><Input name="awb" required/></Field><Field label="PDF, PNG or JPEG, up to 4 MB"><Input name="file" type="file" accept="application/pdf,image/png,image/jpeg" required/></Field></ActionForm>;
}
export function CorrectMeasurements({ customerId }: { customerId: string }) {
  return <ActionForm action={correctManagedMeasurementsAction} label="Update measurements"><CustomerId id={customerId}/>
    <Field label="Unbilled shipment AWB"><Input name="awb" required/></Field>
    {([{ name: "weightKg", label: "Weight (kg)", max: 1000 }, { name: "lengthCm", label: "Length (cm)", max: 500 }, { name: "breadthCm", label: "Breadth (cm)", max: 500 }, { name: "heightCm", label: "Height (cm)", max: 500 }]).map(f => <Field key={f.name} label={f.label}><Input name={f.name} type="number" min="0.01" max={f.max} step="0.01" required/></Field>)}
  </ActionForm>;
}
type SavedLocation = { id: string; code: string; name: string; address: string; city: string; pincode: string; pickupEnabled: boolean; deliveryEnabled: boolean };
export function RequestBooking({ locations }: { locations: SavedLocation[] }) {
  const options = (items: SavedLocation[]) => items.map(l => <option key={l.id} value={l.id}>{l.code} · {l.name} · {l.address}, {l.city} {l.pincode}</option>);
  const pickups = locations.filter(l => l.pickupEnabled), deliveries = locations.filter(l => l.deliveryEnabled);
  if (!pickups.length || !deliveries.length) return <p className="text-sm text-ink-2">Contact operations to save at least one pickup and one delivery location.</p>;
  return <ActionForm action={requestManagedBookingAction} label="Send booking request"><Field label="Pickup location"><Select name="locationId" required><option value="">Select pickup</option>{options(pickups)}</Select></Field><Field label="Delivery location"><Select name="deliveryLocationId" required><option value="">Select delivery</option>{options(deliveries)}</Select></Field>
    <fieldset className="grid grid-cols-2 gap-3"><legend className="mb-2 font-medium">Package measurements</legend>
      {([{ name: "weightKg", label: "Weight (kg)", max: 1000 }, { name: "lengthCm", label: "Length (cm)", max: 500 }, { name: "breadthCm", label: "Breadth (cm)", max: 500 }, { name: "heightCm", label: "Height (cm)", max: 500 }]).map(f => <Field key={f.name} label={f.label} htmlFor={f.name}><Input id={f.name} name={f.name} type="number" min="0.01" max={f.max} step="0.01" required/></Field>)}
    </fieldset>
    <Field label="Shipment details"><textarea className="rounded-control border border-border bg-surface p-3 text-sm" name="details" minLength={10} maxLength={5000} required placeholder="Contents, package count and pickup instructions"/></Field></ActionForm>;
}
