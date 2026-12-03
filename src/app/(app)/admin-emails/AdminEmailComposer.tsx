"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { previewAdminEmailAction, sendAdminEmailAction } from "@/lib/actions/admin-emails";
import { Button } from "@/components/ui/Button";

type EmailType = "INTRODUCTION" | "FOLLOW_UP" | "SERVICE_UPDATE" | "CUSTOM";
const templates: Record<EmailType, { subject: string; body: string }> = {
  INTRODUCTION: { subject: "Introduction from AN Logistics", body: "Thank you for your interest in AN Logistics. Please share your shipping requirements so we can discuss the services and rates suitable for your routes.\n\nPlease suggest a convenient time for a call." },
  FOLLOW_UP: { subject: "Following up from AN Logistics", body: "Following up on our recent discussion. Please let us know if you would like to review any routes, services or rates.\n\nWe look forward to hearing from you." },
  SERVICE_UPDATE: { subject: "Service update from AN Logistics", body: "We are writing to share an update about your shipping services. Please reply if you have any questions." },
  CUSTOM: { subject: "", body: "" },
};
const inputStyle = "mt-1 w-full rounded-control border border-border bg-surface px-3 py-2 text-sm text-ink";

export function AdminEmailComposer() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [template, setTemplate] = useState<EmailType>("INTRODUCTION");
  const [recipient, setRecipient] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [subject, setSubject] = useState(templates.INTRODUCTION.subject);
  const [body, setBody] = useState(templates.INTRODUCTION.body);
  const [preview, setPreview] = useState<{ html: string; digest: string; sender: string; configured: boolean } | null>(null);
  const [approved, setApproved] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const data = () => ({ template, recipient: recipient.trim(), recipientName: recipientName.trim(), subject: subject.trim(), body: body.trim() });
  const changed = () => { setPreview(null); setApproved(false); setError(""); setMessage(""); };
  return <div className="max-w-3xl space-y-4">
    <label className="block text-sm">Template<select className={inputStyle} value={template} onChange={e => { const next = e.target.value as EmailType; setTemplate(next); setSubject(templates[next].subject); setBody(templates[next].body); changed(); }}><option value="INTRODUCTION">Introduction</option><option value="FOLLOW_UP">Follow-up</option><option value="SERVICE_UPDATE">Service update</option><option value="CUSTOM">Custom message</option></select></label>
    <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm">Recipient name<input className={inputStyle} value={recipientName} onChange={e => { setRecipientName(e.target.value); changed(); }} required /></label><label className="block text-sm">Recipient email<input className={inputStyle} type="email" value={recipient} onChange={e => { setRecipient(e.target.value); changed(); }} required /></label></div>
    <label className="block text-sm">Subject<input className={inputStyle} maxLength={180} value={subject} onChange={e => { setSubject(e.target.value); changed(); }} required /></label>
    <label className="block text-sm">Message<textarea className={inputStyle} rows={8} maxLength={5000} value={body} onChange={e => { setBody(e.target.value); changed(); }} required /></label>
    <p className="text-xs text-ink-3">Choose a template and edit the message. This screen sends a separate customer email; proposal rates and agreement documents are sent from their own workflows.</p>
    <Button type="button" variant="secondary" loading={pending} disabled={pending || !recipient || !recipientName || !subject || !body} onClick={() => start(async () => { try { const result = await previewAdminEmailAction(data()); if (!result.ok) { setError(result.error); return; } setPreview(result); setError(""); setApproved(false); } catch (e) { setError(e instanceof Error ? e.message : "Could not preview email"); } })}>Review email</Button>
    {preview && <div className="space-y-3"><p className="text-sm"><strong>From:</strong> {preview.sender}<br /><strong>To:</strong> {recipientName} &lt;{recipient}&gt;<br /><strong>Subject:</strong> {subject}</p><iframe title="Customer email preview" sandbox="" className="h-[440px] w-full rounded-control border border-border bg-white" srcDoc={preview.html} />{!preview.configured && <p className="text-danger">Email sending is not configured on this server.</p>}<label className="flex gap-2 text-sm"><input type="checkbox" checked={approved} onChange={e => setApproved(e.target.checked)} />I reviewed the recipient and complete email and approve sending it.</label><Button type="button" disabled={!approved || !preview.configured || pending} loading={pending} onClick={() => start(async () => { try { setError(""); const sent = await sendAdminEmailAction(data(), preview.digest, approved); if (!sent.ok) { setError(sent.error); return; } setMessage("Email submitted to Resend. Check the send history and Resend delivery status."); setPreview(null); setApproved(false); router.refresh(); } catch (e) { setError(e instanceof Error ? e.message : "Sending failed. Check Resend before trying again."); } })}>Send reviewed email</Button></div>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}{message && <p role="status" className="text-sm text-success">{message}</p>}
  </div>;
}
