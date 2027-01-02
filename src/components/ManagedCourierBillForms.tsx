"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { approveManagedCourierBill, importManagedCourierBill, inspectManagedCourierBill } from "@/lib/actions/managed-courier-bills";
import type { ManagedCourierBill } from "@/lib/managed-courier-bill";

const fields = ["awb", "billed_weight_kg", "courier_charge", "surcharge", "billed_at", "note"] as const;
const labels: Record<typeof fields[number], string> = {
  awb: "Shipment AWB", billed_weight_kg: "Courier billed weight (kg)", courier_charge: "Courier charge (₹)",
  surcharge: "Courier surcharge (₹)", billed_at: "Bill date", note: "Note",
};
export function ManagedCourierBillUpload({ customerId, couriers }: { customerId: string; couriers: { id: string; name: string }[] }) {
  const form = useRef<HTMLFormElement>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [rows, setRows] = useState<{ awb: string; bookedWeight: number | null; billedWeight: number; courierCharge: number; surcharge: number }[]>([]);
  const [ready, setReady] = useState(false);
  const [pending, start] = useTransition();
  function run(mode: "inspect" | "preview" | "commit") {
    if (!form.current?.reportValidity()) return;
    const data = new FormData(form.current);
    data.set("mapping", JSON.stringify(mapping));
    if (mode === "commit") data.set("commit", "yes");
    start(async () => {
      const result = await (mode === "inspect" ? inspectManagedCourierBill(data) : importManagedCourierBill(data));
      setMessage(result.error ?? result.message ?? (mode === "inspect" ? "Check the column mapping." : "Review the matched shipments before confirming."));
      if (mode === "inspect") { setHeaders(result.headers ?? []); setMapping(result.mapping ?? {}); }
      setRows(result.rows ?? []); setReady(mode === "preview" && result.ok);
    });
  }
  function reset() { setReady(false); setRows([]); setMessage(""); }
  return <form ref={form} className="space-y-3" onSubmit={e => { e.preventDefault(); run(headers.length ? "preview" : "inspect"); }}>
    <input type="hidden" name="customerId" value={customerId}/>
    <label className="block">Courier partner<select className="input" name="courierId" required onChange={reset}><option value="">Select courier</option>{couriers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <label className="block">CSV or Excel file<input className="input" type="file" name="file" accept=".csv,.xlsx" required onChange={() => { reset(); setHeaders([]); setMapping({}); }}/></label>
    <p className="text-sm text-ink-2">Up to 4 MB and 1,000 rows. Use one customer per upload. The first worksheet is read.</p>
    {!!headers.length && <div className="grid gap-3 sm:grid-cols-2">{fields.map(field => <label key={field}>{labels[field]}
      <select className="input" value={mapping[field] ?? ""} onChange={e => { reset(); setMapping(m => ({ ...m, [field]: e.target.value })); }}>
        <option value="">Not mapped</option>{headers.map(h => <option key={h} value={h}>{h}</option>)}
      </select></label>)}</div>}
    {message && <p role="status">{message}</p>}
    {!!rows.length && <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th>AWB</th><th>Booked kg</th><th>Billed kg</th><th>Courier ₹</th><th>Surcharge ₹</th></tr></thead>
      <tbody>{rows.slice(0, 100).map(r => <tr key={r.awb}><td>{r.awb}</td><td>{r.bookedWeight ?? "—"}</td><td>{r.billedWeight}</td><td>{r.courierCharge}</td><td>{r.surcharge}</td></tr>)}</tbody></table>
      {rows.length > 100 && <p>Showing 100 of {rows.length} rows.</p>}</div>}
    <button disabled={pending} className="rounded-control bg-accent px-4 py-2 text-white">{headers.length ? "Preview matches" : "Read columns"}</button>
    {ready && <button type="button" disabled={pending} onClick={() => run("commit")} className="ml-3 rounded-control border border-border px-4 py-2 text-accent">Confirm import for review</button>}
  </form>;
}
export function ManagedCourierBillApproval({ shipmentId, bill }: { shipmentId: string; bill: ManagedCourierBill }) {
  const [state, action, pending] = useActionState(approveManagedCourierBill, { ok: false });
  return <form action={action} className="space-y-2">
    <input type="hidden" name="shipmentId" value={shipmentId}/>
    <input type="hidden" name="sourceHash" value={bill.sourceHash}/>
    <label className="block">Surcharge to charge customer (₹)<input className="input" name="surcharge" type="number" min="0" max={bill.surchargePaisa / 100} step="0.01" required
      defaultValue={(bill.approvedSurchargePaisa ?? bill.surchargePaisa) / 100}/></label>
    <label className="block">Approval reason<input className="input" name="note" maxLength={300} defaultValue={bill.approvalNote ?? ""} required/></label>
    <label><input name="confirmed" type="checkbox" value="yes" required/> I checked the agreement and billed weight.</label>
    {state.error && <p role="alert">{state.error}</p>}{state.message && <p role="status">{state.message}</p>}
    <button disabled={pending} className="rounded-control border border-border px-3 py-2 text-accent">Approve review</button>
  </form>;
}
