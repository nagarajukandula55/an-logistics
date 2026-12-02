"use client";

import { useState, useTransition } from "react";
import { createProposalAction } from "@/lib/actions/proposals";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";

type Schedule = { id: string; name: string; matrixType: string; customerSegment: string; serviceCode: string; courierName: string; sourceFile: string | null };
const category = (matrix: Schedule) => matrix.matrixType === "CPDP_ECOM" ? "E-commerce B2B (NEL0)" : matrix.matrixType === "DOMESTIC_TS_BASE" ? "Branch" : matrix.customerSegment.startsWith("B2C_ECOM") ? "E-commerce B2C" : "MLB / Dox / Non-dox";

export function ProposalBuilder({ applications, schedules }: { applications: { id: string; name: string; email: string; basePincode: string | null }[]; schedules: Schedule[] }) {
  const [applicationId, setApplicationId] = useState("");
  const [group, setGroup] = useState("E-commerce B2B (NEL0)");
  const [selected, setSelected] = useState<string[]>([]);
  const [lanes, setLanes] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const applicant = applications.find(a => a.id === applicationId);

  return <div>
    <p className="mb-4 text-sm text-ink-2">Select up to four imported schedules and the lanes to include. The draft shows 2× the adjusted source cost as an indicative selling rate; review it before sending.</p>
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); setError(""); setMessage(""); const fd = new FormData(event.currentTarget); startTransition(async () => { try { const result = await createProposalAction(fd); setMessage(`Draft created: ${result.rateCount} rate rows, ${result.tatCount} TAT rows${result.missingTatCount ? `, ${result.missingTatCount} pincodes need TAT confirmation` : ""}. Open the register below to preview and send.`); } catch (e) { setError(e instanceof Error ? e.message : "Could not prepare proposal"); } }); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Applicant" htmlFor="proposal-applicant"><Select id="proposal-applicant" name="applicationId" value={applicationId} onChange={event => setApplicationId(event.target.value)} required><option value="">Select applicant</option>{applications.map(a => <option key={a.id} value={a.id}>{a.name} · {a.email}</option>)}</Select></Field>
        <Field label="Proposal title" htmlFor="proposal-title"><Input id="proposal-title" name="title" defaultValue="Indicative AN Logistics shipping proposal" required /></Field>
        <Field label="Valid until (optional)" htmlFor="proposal-valid"><Input id="proposal-valid" name="validUntil" type="date" /></Field>
        <Field label="Origin pincode for TAT" htmlFor="proposal-origin"><Input key={applicationId} id="proposal-origin" name="originPincode" inputMode="numeric" maxLength={6} defaultValue={applicant?.basePincode || ""} placeholder="Optional" /></Field>
      </div>
      <Field label="Destination pincodes for TAT (optional, up to 20)" htmlFor="proposal-destinations" hint="Separate with commas, spaces or new lines"><textarea id="proposal-destinations" name="destinationPincodes" rows={2} className="w-full rounded-control border border-border bg-surface px-3 py-2 text-sm" placeholder="535001, 530001" /></Field>
      <div className="rounded-control border border-border p-4">
        <Field label="Browse schedule category" htmlFor="proposal-category"><Select id="proposal-category" value={group} onChange={event => setGroup(event.target.value)}>{[...new Set(schedules.map(category))].map(value => <option key={value}>{value}</option>)}</Select></Field>
        <div className="mt-3 grid max-h-48 gap-2 overflow-auto sm:grid-cols-2">{schedules.filter(s => category(s) === group).map(s => <label key={s.id} className="flex gap-2 rounded-control border border-border p-2 text-xs"><input type="checkbox" name="matrixIds" value={s.id} checked={selected.includes(s.id)} onChange={() => setSelected(prev => prev.includes(s.id) ? prev.filter(id => id !== s.id) : prev.length < 4 ? [...prev, s.id] : prev)} /><span>{s.courierName} · {s.name} · {s.customerSegment} · {s.serviceCode}</span></label>)}</div>
        <p className="mt-2 text-xs text-ink-3">{selected.length}/4 schedules selected. Source files and effective dates are checked on the server.</p>
      </div>
      <div className="rounded-control border border-border p-4"><p className="mb-2 text-sm font-medium">Destination lanes (optional)</p><div className="flex flex-wrap gap-3">{["CITY", "LOCAL", "REGION", "ZONE", "METRO", "ROI", "ROI_A", "ROI_B", "SPECIAL_DESTINATION"].map(lane => <label key={lane} className="flex items-center gap-1 text-xs"><input name="lanes" type="checkbox" value={lane} checked={lanes.includes(lane)} onChange={() => setLanes(prev => prev.includes(lane) ? prev.filter(x => x !== lane) : [...prev, lane])} />{lane.replaceAll("_", " ")}</label>)}</div><p className="mt-2 text-xs text-ink-3">Leave blank to include all lanes. The server limits the proposal to 250 rows.</p></div>
      <Button type="submit" loading={pending} disabled={!applicationId || selected.length === 0}>Create proposal draft</Button>
      {error && <p className="text-sm text-danger">{error}</p>}{message && <p className="text-sm text-success">{message}</p>}
    </form>
  </div>;
}
