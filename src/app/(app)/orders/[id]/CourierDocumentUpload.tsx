"use client";

import { useState, useTransition } from "react";
import { uploadCourierDocumentAction } from "@/lib/actions/courier-documents";
import { Button } from "@/components/ui/Button";

export function CourierDocumentUpload({ orderId }: { orderId: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  function submit() {
    if (!file) return;
    const form = new FormData();
    form.set("orderId", orderId);
    form.set("document", file);
    startTransition(async () => {
      const result = await uploadCourierDocumentAction(form);
      setMessage(result.ok ? "Courier document uploaded and available to the customer." : result.error ?? "Upload failed.");
      if (result.ok) setFile(null);
    });
  }
  return <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4 text-sm">
    <label htmlFor="courier-document" className="font-medium text-ink">Courier label or booking copy</label>
    <input id="courier-document" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={event => { setFile(event.target.files?.[0] ?? null); setMessage(""); }} />
    <p className="text-xs text-ink-2">PDF or image, up to 25 MB. Stored in Google Drive and shown in the customer portal.</p>
    <Button type="button" onClick={submit} loading={pending} disabled={!file || pending}>Upload courier document</Button>
    {message && <p role="status" className="text-sm">{message}</p>}
  </div>;
}
