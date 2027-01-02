"use client";

import { useState, useTransition } from "react";
import { analyzeCourierBillAction } from "@/lib/actions/courier-billing-review";
import { Button } from "@/components/ui/Button";

type Preview = { trackingCode: string; bookedWeightKg: number | null; billedWeightKg: number; bookedCustomerAmount: number | null; proposedCustomerAmount: number; courierCharge: number; surcharge: number; shipmentType: string; warning: string };
export function BillUploadForm() {
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<Preview[] | null>(null);
  const [page, setPage] = useState(1);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  function run(commit: boolean) {
    if (!file) return;
    const form = new FormData(); form.set("file", file); if (commit) form.set("commit", "yes");
    startTransition(async () => {
      const result = await analyzeCourierBillAction(form);
      if (!result.ok) { setRows(null); setMessage(result.error ?? "Analysis failed."); return; }
      if (commit) { setRows(null); setFile(null); setMessage(`${result.count ?? 0} courier bill lines saved for approval. No customer invoice was raised.`); }
      else { setRows(result.rows ?? []); setPage(1); setMessage(""); }
    });
  }
  const shown = rows?.slice((page - 1) * 25, page * 25) ?? [];
  return <div className="space-y-4 rounded-card border border-border bg-surface p-5">
    <h2 className="h-section">Analyze courier billing file</h2>
    <p className="text-sm text-ink-2">Compare billed weight and courier cost against each booked shipment. The proposed customer charge comes from its agreed rate card. Surcharges are shown for review and are never added automatically.</p>
    <input aria-label="Courier billing file" type="file" accept=".csv,.xlsx" onChange={event => { setFile(event.target.files?.[0] ?? null); setRows(null); setMessage(""); }} />
    <p className="text-xs text-ink-2">CSV/XLSX up to 1,000 lines. Required: tracking_code, billed_weight_kg, courier_charge, billed_at. Optional: provider_ref, surcharge, shipment_type, note.</p>
    <a href="/templates/courier-billing.csv" download className="text-sm text-accent underline">Download billing template</a>
    <Button type="button" onClick={() => run(false)} loading={pending} disabled={!file || pending}>Analyze differences</Button>
    {rows && <div className="space-y-3"><p className="text-sm">{rows.length} lines analyzed. Review every difference before saving.</p><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left"><th>Tracking</th><th>Type</th><th>Booked kg</th><th>Billed kg</th><th>Courier cost</th><th>Surcharge</th><th>Booked customer ₹</th><th>Proposed customer ₹</th><th>Difference</th></tr></thead><tbody>{shown.map(row => <tr key={row.trackingCode} className="border-t border-border"><td>{row.trackingCode}</td><td>{row.shipmentType}</td><td>{row.bookedWeightKg ?? "—"}</td><td>{row.billedWeightKg}</td><td>₹{row.courierCharge.toFixed(2)}</td><td>₹{row.surcharge.toFixed(2)}</td><td>{row.bookedCustomerAmount == null ? "—" : `₹${row.bookedCustomerAmount.toFixed(2)}`}</td><td>₹{row.proposedCustomerAmount.toFixed(2)}</td><td>{row.warning || (row.bookedCustomerAmount == null ? "New charge" : `₹${(row.proposedCustomerAmount - row.bookedCustomerAmount).toFixed(2)}`)}</td></tr>)}</tbody></table></div><div className="flex items-center gap-3 text-sm"><Button type="button" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>Page {page} of {Math.max(1, Math.ceil(rows.length / 25))}<Button type="button" variant="secondary" disabled={page * 25 >= rows.length} onClick={() => setPage(page + 1)}>Next</Button></div><Button type="button" onClick={() => run(true)} loading={pending} disabled={pending || !rows.length}>Save lines for approval</Button></div>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </div>;
}
