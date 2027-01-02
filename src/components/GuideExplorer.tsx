"use client";

import Link from "next/link";
import { useState } from "react";
import type { GuideSection } from "@/lib/operation-guide";

export function GuideExplorer({ sections, home }: { sections: GuideSection[]; home: string }) {
  const [query, setQuery] = useState("");
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const visible = sections.filter(s => words.every(w => [s.title, s.group, ...s.steps].join(" ").toLowerCase().includes(w)));
  return <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
    <Link href={home} className="text-sm text-accent underline">Back to workspace</Link>
    <header><h1 className="text-3xl font-bold text-ink">Operations guide</h1>
      <p className="mt-2 text-sm text-ink-2">Step-by-step instructions for the operations available to your role.</p></header>
    <label className="block"><span className="text-sm font-medium text-ink">Search the guide</span>
      <input className="input mt-1 w-full" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search billing, shipments, Telegram…"/></label>
    <nav aria-label="Guide contents" className="rounded-card border border-border bg-surface p-4">
      <h2 className="mb-2 font-semibold text-ink">Contents</h2>
      <div className="grid gap-2 sm:grid-cols-2">{visible.map(s => <a key={s.id} href={`#${s.id}`} className="text-sm text-accent underline">{s.title}</a>)}</div>
      {!visible.length && <p className="text-sm text-ink-2">No matching instructions. Try another search.</p>}
    </nav>
    {visible.map(s => <section id={s.id} key={s.id} className="scroll-mt-4 rounded-card border border-border bg-surface p-5">
      <p className="text-xs uppercase tracking-wide text-ink-3">{s.group}</p>
      <h2 className="mt-1 text-xl font-semibold text-ink">{s.title}</h2>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-ink-2">{s.steps.map(step => <li key={step}>{step}</li>)}</ol>
      {s.href && <Link href={s.href} className="mt-4 inline-block text-sm text-accent underline">Open workspace page</Link>}
    </section>)}
  </main>;
}
