"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { openEmbeddedSigning, refreshEmbeddedSigning } from "@/lib/actions/embedded-signing";

export function EmbeddedAgreementSigning({ id }: { id: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  function open() {
    start(async () => {
      setError("");
      const result = await openEmbeddedSigning(id);
      if (result.url) setUrl(result.url);
      else setError(result.error || "Signing could not be opened.");
    });
  }
  function refresh() {
    start(async () => {
      setError("");
      const result = await refreshEmbeddedSigning(id);
      if (result.error) setError(result.error);
      else { setUrl(null); router.refresh(); }
    });
  }
  return <div className="space-y-3">
    {!url && <button type="button" disabled={pending} onClick={open} className="rounded-control border border-border px-3 py-2">Sign agreement</button>}
    {url && <><iframe title="Zoho Sign agreement" src={url} referrerPolicy="no-referrer" className="h-[75vh] min-h-[480px] w-full rounded-control border border-border"/>
      <button type="button" onClick={() => setUrl(null)} className="rounded-control border border-border px-3 py-2">Close signing</button></>}
    <button type="button" disabled={pending} onClick={refresh} className="ml-2 rounded-control border border-border px-3 py-2">Refresh signed status</button>
    {error && <p role="status" className="text-sm">{error}</p>}
  </div>;
}
