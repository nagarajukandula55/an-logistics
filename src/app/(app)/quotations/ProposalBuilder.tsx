"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createProposalAction } from "@/lib/actions/proposals";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";
import { INDIA_STATES_AND_UTS } from "@/lib/india-states";
import { scheduleOriginZone } from "@/lib/schedule-origin-zone";

type Schedule = { id: string; name: string; matrixType: string; customerSegment: string; serviceCode: string; courierPartnerId: string; courierName: string; sourceFile: string | null; sourceSheet: string | null; lanes: string[]; rows: Array<{ lane: string; minWeightKg: number; maxWeightKg: number; weightBasis: string; price: number }> };
type Applicant = { id: string; name: string; email: string; basePincode: string | null };
type Template = { id: string; name: string; version: string; courierPartnerId: string | null };
const groupOf = (matrix: Schedule) => matrix.matrixType === "CPDP_ECOM" ? "E-commerce B2B (NEL0)" : matrix.matrixType === "DOMESTIC_TS_BASE" ? "Branch" : matrix.customerSegment.startsWith("B2C_ECOM") ? "E-commerce B2C" : "MLB";
const initialTerms = "These are indicative discussion rates, not final or binding rates. Services, destination lanes, chargeable weight, coverage, applicable GST, COD, insurance, additional charges and full route TAT will be confirmed after discussion and recorded in the agreed commercial schedule.";

export function ProposalBuilder({ applications, schedules, templates }: { applications: Applicant[]; schedules: Schedule[]; templates: Template[] }) {
  const router = useRouter();
  const [recipientMode, setRecipientMode] = useState<"DIRECT" | "APPLICATION">("DIRECT");
  const [applicationId, setApplicationId] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [category, setCategory] = useState("ALL");
  const [originZone, setOriginZone] = useState("");
  const [courier, setCourier] = useState("ALL");
  const [service, setService] = useState("ALL");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [lanes, setLanes] = useState<string[]>([]);
  const [coverageScope, setCoverageScope] = useState<"" | "WITHIN_STATE" | "PAN_INDIA" | "SELECTED_LANES">("");
  const [destinationState, setDestinationState] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const applicant = applications.find(a => a.id === applicationId);
  const chosen = schedules.filter(schedule => selected.includes(schedule.id));
  const availableLanes = [...new Set(chosen.flatMap(schedule => schedule.lanes))].sort();
  const activeLanes = lanes.filter(lane => availableLanes.includes(lane));
  const chosenCouriers = [...new Set(chosen.map(schedule => schedule.courierPartnerId))];
  const availableTemplates = templates.filter(template => !template.courierPartnerId || (chosenCouriers.length === 1 && template.courierPartnerId === chosenCouriers[0]));
  const activeTemplateId = availableTemplates.some(template => template.id === templateId) ? templateId : "";
  const shown = schedules.filter(schedule =>
    (originZone === "" || scheduleOriginZone(schedule.matrixType, schedule.name, schedule.sourceSheet) === originZone) &&
    (category === "ALL" || groupOf(schedule) === category) &&
    (courier === "ALL" || schedule.courierName === courier) &&
    (service === "ALL" || schedule.serviceCode === service) &&
    `${schedule.name} ${schedule.courierName} ${schedule.serviceCode} ${schedule.customerSegment}`.toLowerCase().includes(search.trim().toLowerCase())
  );
  const hasRecipient = recipientMode === "APPLICATION" ? Boolean(applicant) : recipientName.trim().length >= 2 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail.trim());

  return <div>
    <p className="mb-4 text-sm text-ink-2">Choose who receives the proposal, select imported schedules and lanes, then review the draft and email before sending. A draft does not send an email.</p>
    <form className="space-y-5" onSubmit={event => {
      event.preventDefault(); setError(""); setMessage("");
      const fd = new FormData(event.currentTarget);
      startTransition(async () => { try { const result = await createProposalAction(fd); setMessage(`Draft created with ${result.rateCount} rate rows and ${result.tatCount} full route TAT rows${result.missingTatCount ? `; ${result.missingTatCount} destination pincodes still need TAT confirmation` : ""}. Review it in the register below before sending.`); router.refresh(); } catch (e) { setError(e instanceof Error ? e.message : "Could not prepare proposal"); } });
    }}>
      <section className="rounded-control border border-border p-4">
        <h3 className="mb-3 font-semibold text-ink">1. Recipient</h3>
        <div className="mb-3 flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name="recipientMode" value="DIRECT" checked={recipientMode === "DIRECT"} onChange={() => setRecipientMode("DIRECT")} />New prospect or walk-in</label>
          <label className="flex items-center gap-2"><input type="radio" name="recipientMode" value="APPLICATION" checked={recipientMode === "APPLICATION"} onChange={() => setRecipientMode("APPLICATION")} />Existing applicant</label>
        </div>
        {recipientMode === "DIRECT" ? <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Prospect / company name" htmlFor="proposal-recipient-name"><Input id="proposal-recipient-name" name="recipientName" value={recipientName} onChange={event => setRecipientName(event.target.value)} required minLength={2} placeholder="Name shown in the proposal" /></Field>
          <Field label="Recipient email" htmlFor="proposal-recipient-email"><Input id="proposal-recipient-email" name="recipientEmail" type="email" value={recipientEmail} onChange={event => setRecipientEmail(event.target.value)} required placeholder="name@company.com" /></Field>
        </div> : <Field label="Applicant" htmlFor="proposal-applicant"><Select id="proposal-applicant" name="applicationId" value={applicationId} onChange={event => setApplicationId(event.target.value)} required><option value="">Select applicant</option>{applications.map(a => <option key={a.id} value={a.id}>{a.name} · {a.email}</option>)}</Select></Field>}
        <p className="mt-2 text-xs text-ink-3">This address is saved on the draft. You can review and correct the recipient again before sending.</p>
      </section>

      <section className="rounded-control border border-border p-4">
        <h3 className="mb-3 font-semibold text-ink">2. Proposal details and document</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Proposal title" htmlFor="proposal-title"><Input id="proposal-title" name="title" defaultValue="Indicative AN Logistics shipping proposal" required /></Field>
          <Field label="Valid until (optional)" htmlFor="proposal-valid"><Input id="proposal-valid" name="validUntil" type="date" /></Field>
          <Field label="Quotation document format" htmlFor="proposal-template"><Select id="proposal-template" name="documentTemplateId" value={activeTemplateId} onChange={event => setTemplateId(event.target.value)}><option value="">Built-in AN Logistics format</option>{availableTemplates.map(template => <option key={template.id} value={template.id}>{template.name} / {template.version}</option>)}</Select></Field>
        </div>
        <p className="mt-2 text-xs text-ink-3">Document templates control the printable proposal. Email template and a personal note are chosen when sending. <Link href="/documents" className="text-accent underline">Manage document templates</Link></p>
        <p className="text-xs text-ink-3">Choose workbook zones and lanes here. Route-specific pincode TAT can be confirmed separately after discussion.</p>
        <Field label="Client-specific discussion notes (editable)" htmlFor="proposal-terms"><textarea id="proposal-terms" name="terms" rows={4} required minLength={20} defaultValue={initialTerms} className="w-full rounded-control border border-border bg-surface px-3 py-2 text-sm" /></Field><p className="text-xs text-ink-3">Standard service and fortnightly billing terms are added to the draft after these notes.</p>
      </section>

      <section className="rounded-control border border-border p-4">
        <h3 className="mb-2 font-semibold text-ink">3. Imported rates</h3>
        <p className="mb-3 text-xs text-ink-3">Select up to six schedules. Rates use 2× the adjusted source cost; review the amounts before sending.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Origin workbook zone" htmlFor="proposal-origin-zone"><Select id="proposal-origin-zone" name="originZone" value={originZone} onChange={event => { setOriginZone(event.target.value); setSelected([]); setLanes([]); }} required><option value="">Choose source zone</option>{[...new Set(schedules.map(schedule => scheduleOriginZone(schedule.matrixType, schedule.name, schedule.sourceSheet)))].sort().map(zone => <option key={zone} value={zone}>{zone}</option>)}</Select></Field>
          <Field label="Category" htmlFor="proposal-category"><Select id="proposal-category" value={category} onChange={event => setCategory(event.target.value)}><option value="ALL">All categories</option>{[...new Set(schedules.map(groupOf))].map(value => <option key={value} value={value}>{value}</option>)}</Select></Field>
          <Field label="Courier" htmlFor="proposal-courier"><Select id="proposal-courier" value={courier} onChange={event => setCourier(event.target.value)}><option value="ALL">All couriers</option>{[...new Set(schedules.map(schedule => schedule.courierName))].map(value => <option key={value}>{value}</option>)}</Select></Field>
          <Field label="Service" htmlFor="proposal-service"><Select id="proposal-service" value={service} onChange={event => setService(event.target.value)}><option value="ALL">All services</option>{[...new Set(schedules.map(schedule => schedule.serviceCode))].map(value => <option key={value}>{value.replaceAll("_", " ")}</option>)}</Select></Field>
          <Field label="Search schedules" htmlFor="proposal-search"><Input id="proposal-search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Location, service, plan..." /></Field>
        </div>
        {selected.map(id => <input key={id} type="hidden" name="matrixIds" value={id} />)}
        <div className="mt-3 grid max-h-60 gap-2 overflow-auto sm:grid-cols-2">{shown.map(schedule => <label key={schedule.id} className="flex items-start gap-2 rounded-control border border-border p-3 text-xs"><input type="checkbox" checked={selected.includes(schedule.id)} disabled={!selected.includes(schedule.id) && selected.length >= 6} onChange={() => setSelected(previous => previous.includes(schedule.id) ? previous.filter(id => id !== schedule.id) : [...previous, schedule.id])} /><span><strong className="text-ink">{schedule.name}</strong><br /><span className="text-ink-3">{schedule.courierName} · {groupOf(schedule)} · {schedule.serviceCode.replaceAll("_", " ")} · {schedule.customerSegment.replaceAll("_", " ")}</span></span></label>)}</div>
        {shown.length === 0 && <p className="mt-3 text-sm text-ink-3">No schedules match these filters.</p>}
        <p className="mt-3 text-xs font-medium text-ink-2">Selected {selected.length}/6:</p>
        <div className="mt-2 flex flex-wrap gap-2">{chosen.map(schedule => <button key={schedule.id} type="button" onClick={() => setSelected(previous => previous.filter(id => id !== schedule.id))} className="rounded-control border border-accent/30 px-2 py-1 text-xs text-accent" title="Remove schedule">{schedule.name} ×</button>)}{!chosen.length && <span className="text-xs text-ink-3">Choose at least one schedule.</span>}</div>
      </section>

      <section className="rounded-control border border-border p-4"><h3 className="mb-2 font-semibold text-ink">4. Requested destination coverage</h3>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Client's shipping scope" htmlFor="proposal-scope"><Select id="proposal-scope" name="coverageScope" value={coverageScope} onChange={event => setCoverageScope(event.target.value as typeof coverageScope)} required><option value="">Choose coverage scope</option><option value="WITHIN_STATE">Within one state</option><option value="PAN_INDIA">Pan India (all selected schedule lanes)</option><option value="SELECTED_LANES">Selected destination lanes</option></Select></Field>{coverageScope === "WITHIN_STATE" && <Field label="Destination state" htmlFor="proposal-state"><Select id="proposal-state" name="destinationState" value={destinationState} onChange={event => setDestinationState(event.target.value)} required><option value="">Select state</option>{INDIA_STATES_AND_UTS.map(state => <option key={state} value={state}>{state}</option>)}</Select></Field>}</div>
        {coverageScope && <p className="mt-3 mb-2 text-xs text-ink-3">{coverageScope === "PAN_INDIA" ? "All lanes in selected schedules are shown. Pan India does not guarantee serviceability at every pincode." : "Select the applicable workbook lanes for this scope. A state is not automatically the same as a courier region; confirm each lane with the courier."} A draft is limited to 250 rate rows.</p>}
        {coverageScope !== "PAN_INDIA" && coverageScope !== "" && <div className="flex flex-wrap gap-3">{availableLanes.map(lane => <label key={lane} className="flex items-center gap-1 text-xs"><input name="lanes" type="checkbox" value={lane} checked={lanes.includes(lane)} onChange={() => setLanes(previous => previous.includes(lane) ? previous.filter(value => value !== lane) : [...previous, lane])} />{lane.replaceAll("_", " ")}</label>)}</div>}</section>
      {!!chosen.length && !!coverageScope && (coverageScope === "PAN_INDIA" || !!activeLanes.length) && <section className="rounded-control border border-border p-4"><h3 className="font-semibold text-ink">5. Review selected workbook tables</h3><p className="mt-1 text-xs text-ink-3">Destination lanes are rows; weight bands are columns. These indicative rates need discussion before final agreement.</p><div className="mt-4 space-y-5">{chosen.map(schedule => {
        const rows = schedule.rows.filter(row => coverageScope === "PAN_INDIA" || activeLanes.includes(row.lane));
        const bands = [...new Map(rows.map(row => [`${row.minWeightKg}|${row.maxWeightKg}|${row.weightBasis}`, row])).values()].sort((a, b) => a.minWeightKg - b.minWeightKg || a.maxWeightKg - b.maxWeightKg);
        return <div key={schedule.id}><h4 className="mb-2 text-sm font-semibold text-ink">{schedule.courierName} · {schedule.serviceCode.replaceAll("_", " ")} · {schedule.name}</h4><div className="overflow-x-auto"><table className="min-w-full border-collapse text-xs"><thead><tr><th className="border border-border p-2 text-left">Destination lane</th>{bands.map(band => <th key={`${band.minWeightKg}-${band.maxWeightKg}-${band.weightBasis}`} className="whitespace-nowrap border border-border p-2 text-right">{band.minWeightKg}–{band.maxWeightKg} kg<br /><span className="font-normal">{band.weightBasis.replaceAll("_", " ").toLowerCase()}</span></th>)}</tr></thead><tbody>{[...new Set(rows.map(row => row.lane))].map(lane => <tr key={lane}><th className="border border-border p-2 text-left">{lane.replaceAll("_", " ")}</th>{bands.map(band => { const rate = rows.find(row => row.lane === lane && row.minWeightKg === band.minWeightKg && row.maxWeightKg === band.maxWeightKg && row.weightBasis === band.weightBasis); return <td key={`${band.minWeightKg}-${band.maxWeightKg}-${band.weightBasis}`} className="whitespace-nowrap border border-border p-2 text-right">{rate ? `₹${rate.price.toFixed(2)}` : "—"}</td>; })}</tr>)}</tbody></table></div></div>;
      })}</div></section>}
      <Button type="submit" loading={pending} disabled={!hasRecipient || !originZone || !coverageScope || (coverageScope === "WITHIN_STATE" && !destinationState) || selected.length === 0 || (coverageScope !== "PAN_INDIA" && activeLanes.length === 0) || pending}>Create proposal draft</Button>
      {error && <p className="text-sm text-danger">{error}</p>}{message && <p className="text-sm text-success">{message}</p>}
    </form>
  </div>;
}
