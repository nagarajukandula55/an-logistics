"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";
import { saveManagedCustomerAction, updateManagedClientAction, saveLocationAction, provisionManagedLoginAction, resendPortalInviteAction, previewManagedImportAction, commitManagedImportAction, inspectManagedImportAction, requestManagedBookingAction, confirmManagedRequestAction, reviewManagedGoodsAction, uploadManagedDocumentAction, sendSavedManagedDocumentAction, correctManagedMeasurementsAction, type ManagedState } from "@/lib/actions/managed-operations";
import { managedImportFields } from "@/lib/managed-import-fields";

const initial: ManagedState = { ok: false };
function Result({ state }: { state: ManagedState }) {
  return <>{state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}{state.message && <p role="status" className="text-sm text-success">{state.message}</p>}</>;
}
type Action = (state: ManagedState, form: FormData) => Promise<ManagedState>;
function ActionForm({ action, children, label }: { action: Action; children: React.ReactNode; label: string }) {
  const [state, submit, pending] = useActionState(action, initial);
  return <form action={submit} className="flex flex-col gap-3">{children}<Result state={state}/><Button type="submit" loading={pending}>{label}</Button></form>;
}
function CustomerId({ id }: { id: string }) { return <input type="hidden" name="customerId" value={id}/>; }

type ExistingClient = { id: string; name: string; billingName: string | null; billingAddress: string | null; billingEmail: string | null; billingState: string | null; gstin: string | null; email: string | null; phone: string | null; stateCode: string };
export function CreateManagedClient({ existing }: { existing: ExistingClient[] }) {
  const [selected, setSelected] = useState("");
  const client = existing.find(c => c.id === selected);
  return <div className="grid gap-6 lg:grid-cols-2">
    <ActionForm action={saveManagedCustomerAction} label="Create managed client"><h3 className="font-semibold">New client without agreement</h3><Field label="Legal billing name"><Input name="name" required/></Field><Field label="Contact email"><Input name="email" type="email" required/></Field>
      <Field label="Contact phone (optional)"><Input name="phone" type="tel"/></Field>
      <Field label="Billing email"><Input name="billingEmail" type="email" required/></Field><Field label="Full billing address"><Input name="billingAddress" required/></Field>
      <Field label="Billing GST state code"><Input name="billingStateCode" pattern="[0-9]{2}" required/></Field>
      <Field label="Source system"><Input name="sourceSystem" defaultValue="DIRECT" required/></Field>
      <Field label="External reference (required for other systems)"><Input name="sourceReference" maxLength={80}/></Field>
      <Field label="GST registration"><Select name="registrationType" required defaultValue=""><option value="">Select</option><option value="registered">Registered</option><option value="unregistered">Unregistered</option></Select></Field>
      <Field label="GSTIN if registered"><Input name="gstin" maxLength={15}/></Field></ActionForm>
    <ActionForm action={saveManagedCustomerAction} label="Enable managed operations"><h3 className="font-semibold">Existing customer</h3><Field label="Customer"><Select name="existingId" value={selected} onChange={e => setSelected(e.target.value)} required><option value="">Select customer</option>{existing.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
      {client && <div key={client.id} className="space-y-3">
        <Field label="Legal billing name"><Input name="billingName" defaultValue={client.billingName ?? client.name} required/></Field>
        <Field label="Contact email"><Input name="email" type="email" defaultValue={client.email ?? ""} required/></Field>
        <Field label="Contact phone (optional)"><Input name="phone" type="tel" defaultValue={client.phone ?? ""}/></Field>
        <Field label="Billing email"><Input name="billingEmail" type="email" defaultValue={client.billingEmail ?? client.email ?? ""} required/></Field>
        <Field label="Full billing address"><Input name="billingAddress" defaultValue={client.billingAddress ?? ""} required/></Field>
        <Field label="Billing GST state code"><Input name="billingStateCode" pattern="[0-9]{2}" defaultValue={client.stateCode} required/></Field>
        <Field label="GST registration"><Select name="registrationType" defaultValue={client.gstin ? "registered" : ""} required><option value="">Select</option><option value="registered">Registered</option><option value="unregistered">Unregistered</option></Select></Field>
        <Field label="GSTIN if registered"><Input name="gstin" maxLength={15} defaultValue={client.gstin ?? ""}/></Field>
      </div>}
    </ActionForm>
  </div>;
}

type EditableLocation = { id: string; code: string; name: string; address: string; city: string; state: string | null; pincode: string; contactName: string | null; contactPhone: string | null; pickupEnabled: boolean; deliveryEnabled: boolean };
export function EditManagedClient({ customer, stateCode }: { customer: { id: string; name: string; billingName: string | null; billingAddress: string | null; billingEmail: string | null; billingState: string | null; gstin: string | null; email: string | null; phone: string | null }; stateCode: string }) {
  return <ActionForm action={updateManagedClientAction} label="Save client billing details"><CustomerId id={customer.id}/>
    <Field label="Legal billing name"><Input name="billingName" defaultValue={customer.billingName ?? customer.name} required/></Field>
    <Field label="Contact email"><Input name="email" type="email" defaultValue={customer.email ?? ""} required/></Field>
    <Field label="Contact phone"><Input name="phone" type="tel" defaultValue={customer.phone ?? ""}/></Field>
    <Field label="Billing email"><Input name="billingEmail" type="email" defaultValue={customer.billingEmail ?? ""} required/></Field>
    <Field label="Billing address"><Input name="billingAddress" defaultValue={customer.billingAddress ?? ""} required/></Field>
    <Field label="Billing GST state code"><Input name="billingStateCode" pattern="[0-9]{2}" defaultValue={customer.gstin?.slice(0, 2) || stateCode} required/></Field>
    <Field label="GST registration"><Select name="registrationType" defaultValue={customer.gstin ? "registered" : "unregistered"}><option value="registered">Registered</option><option value="unregistered">Unregistered</option></Select></Field>
    <Field label="GSTIN if registered"><Input name="gstin" maxLength={15} defaultValue={customer.gstin ?? ""}/></Field>
  </ActionForm>;
}

export function ManagedSetup({ customerId, locations }: { customerId: string; locations: EditableLocation[] }) {
  const [selected, setSelected] = useState("");
  const location = locations.find(l => l.id === selected);
  return <div className="grid gap-6 lg:grid-cols-2">
    <div><Field label="Select location to edit"><Select value={selected} onChange={e => setSelected(e.target.value)}><option value="">Add new location</option>{locations.map(l => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}</Select></Field>
    <div key={selected}><ActionForm action={saveLocationAction} label="Save location"><CustomerId id={customerId}/><h3 className="font-semibold">Add or update location</h3><Field label="Location code"><Input name="code" placeholder="VJA-01" defaultValue={location?.code ?? ""} readOnly={!!location} required/></Field><Field label="Location name"><Input name="name" defaultValue={location?.name ?? ""} required/></Field><Field label="Use for"><Select name="usage" defaultValue={location?.pickupEnabled && location.deliveryEnabled ? "BOTH" : location?.deliveryEnabled ? "DELIVERY" : "PICKUP"}><option value="PICKUP">Pickup</option><option value="DELIVERY">Delivery</option><option value="BOTH">Pickup and delivery</option></Select></Field><Field label="Address"><Input name="address" defaultValue={location?.address ?? ""} required/></Field><Field label="City"><Input name="city" defaultValue={location?.city ?? ""} required/></Field><Field label="State"><Input name="state" defaultValue={location?.state ?? ""}/></Field><Field label="Pincode"><Input name="pincode" defaultValue={location?.pincode ?? ""} pattern="[1-9][0-9]{5}" required/></Field><Field label="Contact name (optional)"><Input name="contactName" defaultValue={location?.contactName ?? ""}/></Field><Field label="Contact phone (optional)"><Input name="contactPhone" defaultValue={location?.contactPhone ?? ""} type="tel"/></Field></ActionForm></div></div>
    <ActionForm action={provisionManagedLoginAction} label="Send portal invitation"><CustomerId id={customerId}/><h3 className="font-semibold">Customer portal access</h3><Field label="Login email"><Input name="email" type="email" required/></Field><p className="text-sm text-ink-2">A new login receives a temporary password by email.</p></ActionForm>
  </div>;
}

export function PortalInviteRetry({ customerId, userId }: { customerId: string; userId: string }) {
  return <ActionForm action={resendPortalInviteAction} label="Send replacement invitation"><CustomerId id={customerId}/><input type="hidden" name="userId" value={userId}/>
    <label className="text-sm"><input type="checkbox" name="checked" value="yes" required/> I checked the email provider and want to invalidate the previous temporary password.</label>
  </ActionForm>;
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
      {managedImportFields[kind].map(field => <Field key={field} label={field === "note" ? "Customer-visible tracking note (optional)" : field}><Select value={mapping[field] ?? ""} onChange={e => setMapping(m => ({ ...m, [field]: e.target.value }))}><option value="">Not mapped</option>{headers.map(h => <option key={h} value={h}>{h}</option>)}</Select></Field>)}</>}
    <p className="break-words text-xs">Bookings <code>awb, location_code, delivery_location_code, recipient_name, booking_date, weight_kg, length_cm, breadth_cm, height_cm, reference</code></p>
    <p className="break-words text-xs">Tracking <code>awb, status, event_at, note</code></p>
    <Result state={state}/><Button type="submit" loading={pending}>{headers.length ? "Validate file" : "Read columns"}</Button>
    {ready && <Button type="button" loading={pending} onClick={() => run(true)}>Confirm import</Button>}
  </form>;
}

export function ConfirmRequest({ requestId }: { requestId: string }) {
  return <ActionForm action={confirmManagedRequestAction} label="Confirm booking"><input type="hidden" name="requestId" value={requestId}/><Field label="Imported DTDC AWB"><Input name="awb" required/></Field></ActionForm>;
}
export function ReviewManagedGoods({ requestId }: { requestId: string }) {
  return <ActionForm action={reviewManagedGoodsAction} label="Record contents review"><input type="hidden" name="requestId" value={requestId}/>
    <label className="text-sm"><input type="checkbox" name="reviewed" value="yes" required/> I checked the contents, recipient, documents and DTDC restrictions before booking.</label>
  </ActionForm>;
}
export function ShareDocument({ customerId }: { customerId: string }) {
  return <ActionForm action={uploadManagedDocumentAction} label="Share document"><CustomerId id={customerId}/><Field label="Shipment AWB"><Input name="awb" required/></Field><Field label="PDF, PNG or JPEG, up to 4 MB"><Input name="file" type="file" accept="application/pdf,image/png,image/jpeg" required/></Field></ActionForm>;
}

export function BookingDocuments({ customerId, awb, documents }: { customerId: string; awb: string; documents: { id: string; name: string }[] }) {
  const channel = <Field label="Send to client via"><Select name="delivery" required><option value="EMAIL">Email attachment</option><option value="TELEGRAM">Telegram attachment</option></Select></Field>;
  const target = <Field label="Telegram destination (when using Telegram)"><Select name="telegramTarget" defaultValue="MAIN">
    <option value="MAIN">Main admin chat</option><option value="PICKUP">Pickup location chat</option><option value="DELIVERY">Delivery location chat</option>
  </Select></Field>;
  return <div className="space-y-3 rounded-card border border-border p-3">
    <h3 className="font-semibold">Share documents · {awb}</h3>
    <ActionForm action={uploadManagedDocumentAction} label="Upload and send"><CustomerId id={customerId}/><input type="hidden" name="awb" value={awb}/>
      <Field label="PDF, PNG or JPEG, up to 4 MB"><Input name="file" type="file" accept="application/pdf,image/png,image/jpeg" required/></Field>{channel}{target}
    </ActionForm>
    {!!documents.length && <ActionForm action={sendSavedManagedDocumentAction} label="Send saved document"><CustomerId id={customerId}/>
      <Field label="Saved document"><Select name="documentId" required>{documents.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>{channel}{target}
    </ActionForm>}
    <p className="text-xs text-ink-2">Email uses the saved client address. Telegram requires a linked client chat.</p>
  </div>;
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
    {([ ["pickupContactName", "Pickup contact name", "text"], ["pickupContactPhone", "Pickup mobile", "tel"],
      ["deliveryContactName", "Recipient name", "text"], ["deliveryContactPhone", "Recipient mobile", "tel"],
      ["pickupDate", "Preferred pickup date", "date"] ] as const).map(([name, label, type]) => <Field key={name} label={label}><Input name={name} type={type} required/></Field>)}
    <Field label="Invoice number (if applicable)"><Input name="invoiceNumber"/></Field>
    <Field label="E-way bill number (if applicable)"><Input name="ewayBill" pattern="[0-9]{12}"/></Field>
    <Field label="Packed items, one per line as name | quantity"><textarea className="input" name="packedItems" required placeholder="Clothing | 2"/></Field>
    <Field label="Declared shipment value (₹)"><Input name="declaredValue" type="number" min="0.01" max="10000000" step="0.01" required/></Field>
    <Field label="Insurance required? (2.5% of declared value)"><Select name="insuranceRequired" defaultValue="" required><option value="">Select</option><option value="yes">Yes</option><option value="no">No</option></Select></Field>
    <p className="text-sm">Do not ship prohibited goods. Weight is billed using the higher of actual and volumetric weight, subject to the agreed rate and GST.</p>
    <label className="text-sm"><input type="checkbox" name="restrictedGoodsClear" value="yes" required/> I confirm the package contains no prohibited goods.</label>
    <Field label="Shipment details"><textarea className="rounded-control border border-border bg-surface p-3 text-sm" name="details" minLength={10} maxLength={5000} required placeholder="Contents, package count and pickup instructions"/></Field></ActionForm>;
}
