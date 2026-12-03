"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createQuotationAction } from "@/lib/actions/quotations";
import { previewProposalEmailAction, sendProposalEmailAction, type ProposalEmailType } from "@/lib/actions/proposal-emails";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";
import { PROPOSAL_DISCUSSION_TERMS } from "@/lib/proposal-terms";
import { PROPOSAL_EMAIL_COPY } from "@/lib/proposal-email-copy";

type Band = { zone: string; minWeightKg: string; maxWeightKg: string; price: string };
const emptyBand = (): Band => ({ zone: "", minWeightKg: "", maxWeightKg: "", price: "" });

export function QuotationsPanel({ quotations, applications, couriers, templates, rateCards }: { quotations: { id: string; quoteNumber: string; title: string; status: string; sentAt: Date | null; validUntil: Date | null; customerName: string; recipientEmail: string | null; courierName: string; applicationStatus: string | null; customerId: string | null; customerActive: boolean; agreementStatus: string | null; agreementSentAt: Date | null; renewalReminderSentAt: Date | null; hasTat: boolean; emailEvents: { id: string; source: string; triggerType: string; sentAt: Date }[] }[]; applications: { id: string; name: string; company: string | null; email: string }[]; couriers: { id: string; name: string }[]; templates: { id: string; name: string; version: string; courierPartnerId: string | null }[]; rateCards: { id: string; name: string; courierPartnerId: string; slabs: { zone: string; minWeightKg: number; maxWeightKg: number; price: number }[] }[] }) {
  const router = useRouter();
  const [applicationId, setApplicationId] = useState("");
  const [recipientMode, setRecipientMode] = useState<"DIRECT" | "APPLICATION">("DIRECT");
  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [courierPartnerId, setCourierPartnerId] = useState("");
  const [bands, setBands] = useState<Band[]>([emptyBand()]);
  const [title, setTitle] = useState("Courier shipping quotation");
  const [validUntil, setValidUntil] = useState("");
  const [documentTemplateId, setDocumentTemplateId] = useState("");
  const [rateCardId, setRateCardId] = useState("");
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [terms, setTerms] = useState(PROPOSAL_DISCUSSION_TERMS);
  function applyCourierDefaults(nextCourierPartnerId: string) {
    void nextCourierPartnerId;
    setRateCardId("");
    setBands([emptyBand()]);
    setDocumentTemplateId("");
  }

  function create() {
    setError(null); setMessage(null);
    const fd = new FormData();
    fd.set("recipientMode", recipientMode); fd.set("applicationId", applicationId); fd.set("recipientName", recipientName); fd.set("recipientEmail", recipientEmail); fd.set("courierPartnerId", courierPartnerId); fd.set("title", title); fd.set("terms", terms); fd.set("templateSource", "AN_LOGISTICS"); fd.set("documentTemplateId", documentTemplateId); fd.set("rateCardId", rateCardId); if (validUntil) fd.set("validUntil", validUntil);
    fd.set("ratesJson", JSON.stringify(bands.map(b => ({ zone: b.zone, minWeightKg: Number(b.minWeightKg), maxWeightKg: Number(b.maxWeightKg), price: Number(b.price) }))));
    startTransition(async () => { try { await createQuotationAction(fd); setMessage("Quotation draft created. Review it in the register below."); router.refresh(); } catch (e) { setError(e instanceof Error ? e.message : "Could not create quotation"); } });
  }

  return <div className="flex flex-col gap-5">
    <details className="order-2 rounded-control border border-border p-4"><summary className="cursor-pointer font-semibold text-ink">Advanced: create a manual single-courier quotation</summary>
      <div className="mt-3 flex flex-wrap gap-4 text-sm"><label className="flex items-center gap-2"><input type="radio" checked={recipientMode === "DIRECT"} onChange={() => setRecipientMode("DIRECT")} />New prospect or walk-in</label><label className="flex items-center gap-2"><input type="radio" checked={recipientMode === "APPLICATION"} onChange={() => setRecipientMode("APPLICATION")} />Existing applicant</label></div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {recipientMode === "APPLICATION" ? <Field label="Applicant (default email recipient)" htmlFor="quotation-application"><Select id="quotation-application" value={applicationId} onChange={e => setApplicationId(e.target.value)}><option value="">Select applicant</option>{applications.map(a => <option key={a.id} value={a.id}>{a.company || a.name} - {a.email}</option>)}</Select></Field> : <><Field label="Prospect / company name" htmlFor="quotation-name"><Input id="quotation-name" value={recipientName} onChange={e => setRecipientName(e.target.value)} placeholder="Name shown on quotation" /></Field><Field label="Recipient email" htmlFor="quotation-email"><Input id="quotation-email" type="email" value={recipientEmail} onChange={e => setRecipientEmail(e.target.value)} placeholder="name@company.com" /></Field></>}
        <Field label="Courier" htmlFor="quotation-courier"><Select id="quotation-courier" value={courierPartnerId} onChange={e => { setCourierPartnerId(e.target.value); applyCourierDefaults(e.target.value); }}><option value="">Select courier</option>{couriers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Quotation title" htmlFor="quotation-title"><Input id="quotation-title" value={title} onChange={e => setTitle(e.target.value)} /></Field>
        <Field label="Quotation document format (preview/print)" htmlFor="quotation-template"><Select id="quotation-template" value={documentTemplateId} onChange={e => setDocumentTemplateId(e.target.value)}><option value="">Built-in format</option>{templates.filter(t => !t.courierPartnerId || t.courierPartnerId === courierPartnerId).map(t => <option key={t.id} value={t.id}>{t.name} / {t.version}</option>)}</Select></Field>
        <Field label="Rate card" htmlFor="quotation-rate-card"><Select id="quotation-rate-card" value={rateCardId} onChange={e => { setRateCardId(e.target.value); const card = rateCards.find(c => c.id === e.target.value); if (card) setBands(card.slabs.map(s => ({ zone: s.zone, minWeightKg: String(s.minWeightKg), maxWeightKg: String(s.maxWeightKg), price: String(s.price) }))); }}><option value="">Manual rates</option>{rateCards.filter(c => c.courierPartnerId === courierPartnerId).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Valid until" htmlFor="quotation-valid"><Input id="quotation-valid" type="date" value={validUntil} onChange={e => setValidUntil(e.target.value)} /></Field>
      </div>
      <Field label="Commercial terms" htmlFor="quotation-terms"><textarea id="quotation-terms" value={terms} onChange={e => setTerms(e.target.value)} rows={4} className="w-full rounded-control border border-border bg-surface px-3 py-2 text-sm" /></Field>
      <p className="mt-3 text-sm font-medium text-ink-2">Rate bands</p>
      <div className="mt-2 flex flex-col gap-2">{bands.map((b, i) => <div key={i} className="grid grid-cols-4 gap-2"><Input aria-label="Zone" value={b.zone} onChange={e => setBands(prev => prev.map((x, j) => j === i ? { ...x, zone: e.target.value } : x))} /><Input aria-label="From kg" type="number" value={b.minWeightKg} onChange={e => setBands(prev => prev.map((x, j) => j === i ? { ...x, minWeightKg: e.target.value } : x))} /><Input aria-label="To kg" type="number" value={b.maxWeightKg} onChange={e => setBands(prev => prev.map((x, j) => j === i ? { ...x, maxWeightKg: e.target.value } : x))} /><Input aria-label="Price" type="number" value={b.price} onChange={e => setBands(prev => prev.map((x, j) => j === i ? { ...x, price: e.target.value } : x))} /></div>)}</div>
      <div className="mt-3 flex flex-wrap gap-2"><Button type="button" variant="secondary" onClick={() => setBands(prev => [...prev, emptyBand()])}>Add band</Button><Button type="button" loading={pending} disabled={!(recipientMode === "APPLICATION" ? applicationId : recipientName.trim().length >= 2 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail.trim())) || !courierPartnerId} onClick={create}>Create draft</Button></div>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}{message && <p className="mt-2 text-sm text-success">{message}</p>}
    </details>
    <ul className="order-1 flex flex-col gap-3">{quotations.map(q => { const events = q.emailEvents.length ? q.emailEvents : q.sentAt ? [{ id: "legacy", source: q.title.startsWith("Applied indicative rates") ? "AUTOMATION" : "ADMIN", triggerType: "PROPOSAL", sentAt: q.sentAt }] : []; const progress = q.customerActive || q.applicationStatus === "ACTIVE" ? 100 : q.agreementStatus === "SIGNED" ? 90 : q.agreementStatus === "SENT" || q.agreementStatus === "SENDING" ? 80 : q.agreementStatus === "DRAFT" || q.applicationStatus === "AGREEMENT" ? 70 : q.status === "ACCEPTED" || q.applicationStatus === "NEGOTIATING" ? 60 : q.customerId ? 40 : q.status === "SENT" ? 25 : 10; const stage = q.customerActive ? "Active" : q.agreementStatus ? `Agreement ${q.agreementStatus.toLowerCase()}` : q.status === "ACCEPTED" ? "Rates confirmed" : q.customerId ? "Customer linked" : q.applicationStatus || q.status; return <li key={q.id} className="rounded-control border border-border p-4 text-sm"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold text-ink">{q.quoteNumber} · {q.customerName}</p><p className="text-ink-3">{q.title} · {q.courierName} · {q.status} · {q.recipientEmail || "No email"}</p></div><div className="flex flex-wrap gap-2"><a className="rounded-control border border-border px-3 py-2 text-accent" href={`/api/quotations/${q.id}`} target="_blank" rel="noreferrer">Review proposal</a>{["DRAFT", "REVISION_REQUESTED", "SENT"].includes(q.status) && <SendButton id={q.id} quoteNumber={q.quoteNumber} status={q.status} hasTat={q.hasTat} defaultRecipient={q.recipientEmail ?? ""} />}</div></div><div className="mt-3"><div className="flex justify-between text-xs text-ink-2"><span>Client progress</span><span>{progress}% · {stage}</span></div><div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={`${q.customerName} proposal progress`}><div className="h-full rounded-full bg-accent" style={{ width: `${progress}%` }} /></div></div><div className="mt-3 text-xs text-ink-3">{events.length ? events.map(e => <p key={e.id}>{e.triggerType.replaceAll("_", " ")} · {e.source === "AUTOMATION" ? "automated" : "admin"} · {new Date(e.sentAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</p>) : "No proposal email sent yet"}{q.agreementSentAt && <p>AGREEMENT · admin · {new Date(q.agreementSentAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</p>}{q.renewalReminderSentAt && <p>RENEWAL REMINDER · automated · {new Date(q.renewalReminderSentAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</p>}</div></li>; })}</ul>
  </div>;
}

function SendButton({ id, quoteNumber, status, hasTat, defaultRecipient }: { id: string; quoteNumber: string; status: string; hasTat: boolean; defaultRecipient: string }) {
  const [pending, startTransition] = useTransition();
  const [type, setType] = useState<ProposalEmailType>(status === "SENT" ? "FOLLOW_UP" : "PROPOSAL");
  const [recipient, setRecipient] = useState(defaultRecipient);
  const [subject, setSubject] = useState(`${PROPOSAL_EMAIL_COPY[status === "SENT" ? "FOLLOW_UP" : "PROPOSAL"].subject} ${quoteNumber} | AN Logistics`);
  const [body, setBody] = useState<string>(PROPOSAL_EMAIL_COPY[status === "SENT" ? "FOLLOW_UP" : "PROPOSAL"].body);
  const [preview, setPreview] = useState<{ recipient: string; subject: string; html: string; previewDigest: string; sender: string; senderConfigured: boolean } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reset = () => { setPreview(null); setConfirmed(false); setError(null); };
  return <div className="w-full max-w-3xl space-y-3 rounded-control border border-border p-3">
    <div className="flex flex-wrap gap-2">
      <select aria-label="Email template" className="rounded-control border border-border bg-surface px-2 py-2 text-xs" value={type} onChange={event => { const next = event.target.value as ProposalEmailType; setType(next); setSubject(`${PROPOSAL_EMAIL_COPY[next].subject} ${quoteNumber} | AN Logistics`); setBody(PROPOSAL_EMAIL_COPY[next].body); reset(); }}>
        {status !== "SENT" ? <option value="PROPOSAL">Indicative proposal</option> : <><option value="FOLLOW_UP">Follow-up</option>{hasTat && <option value="TAT_UPDATE">Pincode TAT update</option>}<option value="DISCUSSION_REMINDER">Discussion reminder</option></>}
      </select>
      <input aria-label="Recipient email" type="email" required value={recipient} onChange={event => { setRecipient(event.target.value); reset(); }} placeholder="Client email address" className="min-w-52 flex-1 rounded-control border border-border bg-surface px-3 py-2 text-xs" />
      <Button type="button" size="sm" variant="secondary" disabled={!recipient || !subject.trim() || !body.trim() || pending} onClick={() => startTransition(async () => { try { setPreview(await previewProposalEmailAction(id, type, recipient, "", subject, body)); setError(null); } catch (e) { setError(e instanceof Error ? e.message : "Could not preview email"); } })}>Review email</Button>
    </div>
    <label className="block text-xs font-medium text-ink-2">Subject<input value={subject} maxLength={180} onChange={event => { setSubject(event.target.value); reset(); }} className="mt-1 w-full rounded-control border border-border bg-surface px-3 py-2 text-sm" /></label>
    <label className="block text-xs font-medium text-ink-2">Message<textarea value={body} maxLength={1500} rows={3} onChange={event => { setBody(event.target.value); reset(); }} className="mt-1 w-full rounded-control border border-border bg-surface px-3 py-2 text-sm" /></label>
    <p className="text-xs text-ink-3">Rates, selected routes, GST note and proposal terms are added below this message. Review the full email before sending.</p>
    {preview && <div className="space-y-2"><p className="text-xs text-ink-2"><strong>From:</strong> {preview.sender}<br /><strong>To:</strong> {preview.recipient}<br /><strong>Subject:</strong> {preview.subject}</p><iframe title="Email preview" sandbox="" srcDoc={preview.html} className="h-[520px] w-full rounded-control border border-border bg-white" />{!preview.senderConfigured && <p className="text-xs text-danger">Email sending is not configured. Set EMAIL_FROM and RESEND_API_KEY on the server.</p>}<label className="flex items-start gap-2 text-xs text-ink-2"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />I checked the sender, recipient, rates and content and approve sending this email.</label><Button type="button" size="sm" loading={pending} disabled={!confirmed || !preview.senderConfigured || pending} onClick={() => startTransition(async () => { try { setError(null); const result = await sendProposalEmailAction(id, type, preview.recipient, confirmed, preview.previewDigest, "", subject, body); if (!result.ok) { setError(result.error); return; } window.location.reload(); } catch (e) { setError(e instanceof Error ? e.message : "Could not send email"); } })}>Send reviewed email</Button></div>}
    {error && <p className="text-xs text-danger">{error}</p>}
  </div>;
}
