import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireManagedOperations } from "@/lib/managed-access";
import { TelegramInboxReply } from "@/components/TelegramInboxReply";
import { Pagination, parsePage } from "@/components/ui/Pagination";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 50;
export default async function TelegramInbox({ searchParams }: { searchParams: Promise<{ customer?: string; page?: string; q?: string; direction?: string; status?: string }> }) {
  await requireManagedOperations();
  const params = await searchParams, customer = params.customer?.slice(0, 80);
  const q = params.q?.trim().slice(0, 100);
  const direction = ["IN", "OUT"].includes(params.direction ?? "") ? params.direction : undefined;
  const status = ["RECEIVED", "SENDING", "SENT", "UNCERTAIN", "FAILED"].includes(params.status ?? "") ? params.status : undefined;
  const where: Prisma.ManagedTelegramMessageWhereInput = { ...(customer ? { customerId: customer } : {}), ...(direction ? { direction } : {}), ...(status ? { deliveryStatus: status } : {}), ...(q ? { OR: [{ text: { contains: q, mode: "insensitive" } }, { customer: { name: { contains: q, mode: "insensitive" } } }, { customer: { logisticsId: { contains: q, mode: "insensitive" } } }] } : {}) };
  const total = await prisma.managedTelegramMessage.count({ where });
  const page = Math.min(parsePage(params.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const messages = await prisma.managedTelegramMessage.findMany({ where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
    select: { id: true, direction: true, text: true, deliveryStatus: true, createdAt: true,
      customer: { select: { id: true, name: true, logisticsId: true } } } });
  return <div className="mx-auto max-w-4xl space-y-4"><header><p className="eyebrow">Operations</p><h1 className="h-page">Telegram inbox</h1>
    <p className="text-sm text-ink-2">Read customer messages and reply to their linked Telegram chat.</p></header>
    {customer && <Link href="/telegram-inbox" className="text-accent underline text-sm">All clients</Link>}
    <form action="/telegram-inbox" className="flex flex-wrap gap-2 text-sm">{customer && <input type="hidden" name="customer" value={customer}/>}<input name="q" aria-label="Search Telegram messages" defaultValue={q} placeholder="Message, client or Logistics ID" className="rounded-control border border-border px-3 py-2"/><select name="direction" aria-label="Message direction" defaultValue={direction ?? ""} className="rounded-control border border-border px-3 py-2"><option value="">Both directions</option><option value="IN">Incoming</option><option value="OUT">Outgoing</option></select><select name="status" aria-label="Delivery status" defaultValue={status ?? ""} className="rounded-control border border-border px-3 py-2"><option value="">All statuses</option><option value="RECEIVED">Received</option><option value="SENDING">Sending</option><option value="SENT">Sent</option><option value="UNCERTAIN">Uncertain</option><option value="FAILED">Failed</option></select><button className="rounded-control border border-border px-3 py-2 text-accent">Filter</button></form>
    {!messages.length && <p>{q || direction || status || customer ? "No messages match these filters." : "No Telegram messages yet."}</p>}
    {messages.map(m => <article key={m.id} className="space-y-3 rounded-card border border-border bg-surface p-5">
      <Link className="text-accent underline font-semibold" href={`/telegram-inbox?customer=${encodeURIComponent(m.customer.id)}`}>{m.customer.name} · {m.customer.logisticsId}</Link>
      <p className="text-xs text-ink-2">{m.direction === "IN" ? "Customer" : "Operations"} · {m.deliveryStatus} · {m.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</p>
      <p className="whitespace-pre-wrap text-sm">{m.text}</p>{m.direction === "IN" && <TelegramInboxReply messageId={m.id}/>}
    </article>)}
    <Pagination basePath="/telegram-inbox" page={page} total={total} pageSize={PAGE_SIZE} params={{ customer, q, direction, status }}/>
  </div>;
}
