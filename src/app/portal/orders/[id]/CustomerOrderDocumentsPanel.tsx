"use client";

import { useState, useTransition } from "react";
import { uploadCustomerOrderDocumentAction } from "@/lib/actions/customer-documents";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";

export function CustomerOrderDocumentsPanel({ orderId }: { orderId: string }) {
  const [pending, start] = useTransition();
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function upload() {
    if (!file) { setError("Choose a document first."); return; }
    setMessage(""); setError("");
    const form = new FormData();
    form.set("orderId", orderId);
    form.set("document", file);
    start(async () => {
      const result = await uploadCustomerOrderDocumentAction(form);
      if (!result.ok) setError(result.error ?? "Upload failed.");
      else { setFile(null); setMessage(`${result.fileName ?? "Document"} uploaded for operations review.`); }
    });
  }

  return <div className="flex flex-col gap-3">
    <p className="text-sm text-ink-2">Upload an invoice, e-way bill, packing list, or other shipment document for this booking. Operations will see it on the shipment.</p>
    <Input type="file" accept="image/*,.pdf,.txt,.csv,.doc,.docx,.xls,.xlsx" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
    <Button type="button" onClick={upload} loading={pending} disabled={!file}>Upload document</Button>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {message && <p role="status" className="text-sm text-success">{message}</p>}
  </div>;
}
