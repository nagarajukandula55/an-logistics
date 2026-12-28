import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireManagedOperations } from "@/lib/managed-access";
import { TelegramInboxReply } from "@/components/TelegramInboxReply";

export const dynamic = "force-dynamic";
export default async function TelegramInbox({ searchParams }: { searchParams: Promise<{ customer?: string; page?: string }> }) {
  await requireManagedOperations();
  const params = await searchParams, customer = params.customer?.slice(0, 80);
  const page = Math.max(1, Math.min(100000, Number.parseInt(params.page ?? "1", 10) || 1));
  const where = customer ? { customerId: customer } : {};
  const [total, messages] = await Promise.all([prisma.managedTelegramMessage.count({ where }), prisma.managedTelegramMessage.findMany({ where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * 50, take: 50,
    select: { id: true, direction: true, text: true, deliveryStatus: true, createdAt: true,
      customer: { select: { id: true, name: true, logisticsId: true } } } })]);
  const href = (n: number) => `/telegram-inbox?${new URLSearchParams({ ...(customer ? { customer } : {}), page: String(n) })}`;
  return <div className="mx-auto max-w-4xl space-y-4"><header><p className="eyebrow">Operations</p><h1 className="h-page">Telegram inbox</h1>
    <p className="text-sm text-ink-2">Read customer messages and reply to their linked Telegram chat.</p></header>
    {customer && <Link href="/telegram-inbox" className="text-accent underline text-sm">All clients</Link>}
    {!messages.length && <p>No Telegram messages yet.</p>}
    {messages.map(m => <article key={m.id} className="space-y-3 rounded-card border border-border bg-surface p-5">
      <Link className="text-accent underline font-semibold" href={`/telegram-inbox?customer=${encodeURIComponent(m.customer.id)}`}>{m.customer.name} · {m.customer.logisticsId}</Link>
      <p className="text-xs text-ink-2">{m.direction === "IN" ? "Customer" : "Operations"} · {m.deliveryStatus} · {m.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</p>
      <p className="whitespace-pre-wrap text-sm">{m.text}</p>{m.direction === "IN" && <TelegramInboxReply messageId={m.id}/>}
    </article>)}
    <div className="flex gap-4 text-sm">{page > 1 && <Link className="text-accent underline" href={href(page - 1)}>Previous</Link>}
      <span>Page {page} · {total} messages</span>{page * 50 < total && <Link className="text-accent underline" href={href(page + 1)}>Next</Link>}</div>
  </div>;
}
