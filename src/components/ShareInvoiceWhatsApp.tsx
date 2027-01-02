"use client";

import { useState } from "react";

export function ShareInvoiceWhatsApp({ id, hasPdf }: { id: string; hasPdf: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [prepared, setPrepared] = useState<File | null>(null);
  const [verified, setVerified] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function share() {
    setMessage("");
    if (!hasPdf && (!file || !verified)) { setMessage("Select and verify the matching invoice PDF first."); return; }
    if (!navigator.share) { setMessage("File sharing is unavailable in this browser. Use a supported mobile browser or send by email or Telegram."); return; }
    setBusy(true);
    try {
      const pdf = hasPdf ? prepared : file;
      if (hasPdf && !prepared) {
        const response = await fetch(`/api/managed-invoice-pdf/${encodeURIComponent(id)}`, { cache: "no-store" });
        if (!response.ok) throw new Error("Could not read the saved invoice PDF.");
        setPrepared(new File([await response.blob()], "invoice.pdf", { type: "application/pdf" }));
        setMessage("PDF ready. Open the share sheet to continue.");
        return;
      }
      if (!pdf || pdf.type !== "application/pdf" || pdf.size > 4 * 1024 * 1024) throw new Error("Select a PDF up to 4 MB.");
      if (!navigator.canShare?.({ files: [pdf] })) throw new Error("This browser cannot share PDF files. Use a supported mobile browser.");
      await navigator.share({ files: [pdf], title: "AN Logistics invoice" });
      setMessage("Share sheet closed. Confirm delivery in WhatsApp.");
    } catch (error) {
      setMessage(error instanceof Error && error.name !== "AbortError" ? error.message : "Sharing cancelled.");
    } finally { setBusy(false); }
  }
  return <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
    <p className="text-sm font-medium">Share PDF using WhatsApp</p>
    {!hasPdf && <><input type="file" accept="application/pdf" aria-label="Invoice PDF to share"
      onChange={e => { setFile(e.target.files?.[0] ?? null); setVerified(false); }}/>
      <label className="text-xs"><input type="checkbox" checked={verified} onChange={e => setVerified(e.target.checked)}/> I verified this PDF matches the issued invoice.</label></>}
    <button type="button" className="rounded-control border border-border px-3 py-2 text-sm" disabled={busy} onClick={share}>{hasPdf && !prepared ? "Prepare saved PDF" : "Open device share sheet"}</button>
    <p className="text-xs text-ink-3">Choose WhatsApp in the device share sheet. Delivery is completed in WhatsApp.</p>
    {message && <p role="status" className="text-xs">{message}</p>}
  </div>;
}
