"use client";

import { useState, useTransition } from "react";
import { lookupTatAction, uploadTatWorkbookAction } from "@/lib/actions/tat";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Field";

type TatResult = Awaited<ReturnType<typeof lookupTatAction>>;

export function TatLookup({ hasActiveSchedule = false }: { hasActiveSchedule?: boolean }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<TatResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  return <Card>
    <CardHeader><h2 className="h-section">Check delivery TAT</h2><p className="text-sm text-ink-2">A full route TAT is shown only when an active route schedule matches the destination and service.</p></CardHeader>
    <CardBody>
      {!hasActiveSchedule && <p className="mb-4 rounded-control border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-ink-2">No full route TAT schedule is active. Destination end-mile data is available for reference, but it is not a delivery commitment.</p>}
      <form className="grid gap-4 sm:grid-cols-3" onSubmit={event => {
        event.preventDefault(); setResult(null); setError(null);
        const form = new FormData(event.currentTarget);
        startTransition(async () => { try { setResult(await lookupTatAction(form)); } catch (e) { setError(e instanceof Error ? e.message : "Could not check TAT"); } });
      }}>
        <Field label="Origin pincode" htmlFor="tat-origin"><Input id="tat-origin" name="originPincode" inputMode="numeric" maxLength={6} placeholder="Optional" /></Field>
        <Field label="Destination pincode" htmlFor="tat-destination"><Input id="tat-destination" name="destinationPincode" inputMode="numeric" maxLength={6} required /></Field>
        <Field label="Service" htmlFor="tat-service"><Input id="tat-service" name="serviceCode" placeholder="Optional: 7V / 7D" /></Field>
        <div className="sm:col-span-3"><Button type="submit" loading={pending}>{pending ? "Checking..." : "Check TAT"}</Button></div>
      </form>
      {error && <p className="mt-3 text-sm text-danger">{error}</p>}
      {result?.found && <div className="mt-5 rounded-card border border-success/30 bg-success-soft p-4"><p className="text-sm text-ink-2">Indicative full route delivery time</p><p className="mt-1 text-2xl font-semibold text-ink">{result.tatDays} working day{result.tatDays === 1 ? "" : "s"}</p><p className="mt-1 text-xs text-ink-3">{result.originCity || "Origin"} to {result.destinationCity || "Destination"}{result.serviceCode ? ` · ${result.serviceCode}` : ""} · {result.matrixName}</p></div>}
      {result && !result.found && <p className="mt-4 text-sm text-ink-2">No full route TAT was found for this route. Confirm the delivery time with the courier before promising it to a customer.</p>}
      {result?.endMileTatDays != null && <p className="mt-3 text-sm text-ink-2">Destination end-mile component: {result.endMileTatDays} day{result.endMileTatDays === 1 ? "" : "s"}{result.destinationCity ? ` (${result.destinationCity})` : ""}. This excludes origin handling and transit.</p>}
    </CardBody>
  </Card>;
}

export function TatUpload() {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return <Card>
    <CardHeader><h2 className="h-section">Upload full route TAT schedule</h2><p className="text-sm text-ink-2">Use Destination Pincode and total TAT Days, with optional Origin Pincode and Service Code. The coverage workbook with End Mile TAT alone is not a full route schedule.</p></CardHeader>
    <CardBody><form className="grid gap-4 sm:grid-cols-3" onSubmit={event => {
      event.preventDefault(); setMessage(null); setError(null);
      const form = new FormData(event.currentTarget);
      startTransition(async () => { try { const response = await uploadTatWorkbookAction(form); setMessage(`${response.count} full route TAT rows imported. Refresh this page to see the active schedule.`); } catch (e) { setError(e instanceof Error ? e.message : "Could not import workbook"); } });
    }}>
      <Field label="Schedule name" htmlFor="tat-name"><Input id="tat-name" name="name" required placeholder="Domestic route TAT" /></Field>
      <Field label="Effective from" htmlFor="tat-effective"><Input id="tat-effective" name="effectiveFrom" type="date" required /></Field>
      <Field label="Excel workbook" htmlFor="tat-file"><Input id="tat-file" name="file" type="file" accept=".xlsx" required /></Field>
      <div className="sm:col-span-3"><Button type="submit" loading={pending}>{pending ? "Importing..." : "Import route TAT"}</Button></div>
    </form>{message && <p className="mt-3 text-sm text-success">{message}</p>}{error && <p className="mt-3 text-sm text-danger">{error}</p>}</CardBody>
  </Card>;
}
