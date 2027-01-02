"use client";

import { useState, useTransition } from "react";
import { importCourierTrackingAction } from "@/lib/actions/courier-tracking-import";
import { Button } from "@/components/ui/Button";

export function TrackingImportForm() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ count: number; skipped: number; samples: string[] } | null>(null);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  function run(commit: boolean) {
    if (!file) return;
    const form = new FormData();
    form.set("file", file);
    if (commit) form.set("commit", "yes");
    startTransition(async () => {
      const result = await importCourierTrackingAction(form);
      if (!result.ok) { setPreview(null); setMessage(result.error ?? "Import failed."); return; }
      if (commit) { setPreview(null); setFile(null); setMessage(`Imported ${result.count ?? 0} status updates; skipped ${result.skipped ?? 0} unchanged rows.`); }
      else { setPreview({ count: result.count ?? 0, skipped: result.skipped ?? 0, samples: result.samples ?? [] }); setMessage(""); }
    });
  }
  return <div className="flex flex-col gap-4 rounded-card border border-border bg-surface p-5">
    <label htmlFor="tracking-file" className="font-medium text-ink">Daily courier tracking file</label>
    <input id="tracking-file" type="file" accept=".csv,.xlsx" onChange={event => { setFile(event.target.files?.[0] ?? null); setPreview(null); setMessage(""); }} />
    <p className="text-sm text-ink-2">CSV or XLSX, up to 1,000 rows. Required columns: <code>tracking_code,status,event_at</code>. Optional: <code>note</code>. Use an ISO date or timestamp with timezone for event_at.</p>
    <a href="/templates/courier-tracking.csv" download className="text-sm text-accent underline">Download template</a>
    <Button type="button" onClick={() => run(false)} loading={pending} disabled={!file || pending}>Preview updates</Button>
    {preview && <div className="flex flex-col gap-2 rounded-control border border-border p-3 text-sm">
      <p>{preview.count} updates ready; {preview.skipped} unchanged rows.</p>
      <ul className="list-disc pl-5">{preview.samples.map(sample => <li key={sample}>{sample}</li>)}</ul>
      <Button type="button" onClick={() => run(true)} loading={pending} disabled={pending || preview.count === 0}>Import tracking updates</Button>
    </div>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </div>;
}
