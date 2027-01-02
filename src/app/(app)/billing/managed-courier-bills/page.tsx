import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { requireOnboardingAdminPage } from "@/lib/onboarding";
import { prisma } from "@/lib/prisma";
import { getManagedCourierBill } from "@/lib/managed-courier-bill";
import { ManagedCourierBillApproval, ManagedCourierBillUpload } from "@/components/ManagedCourierBillForms";
import { Pagination, parsePage } from "@/components/ui/Pagination";

const SIZE = 20;
export default async function ManagedCourierBillsPage({ searchParams }: { searchParams: Promise<{ customer?: string; q?: string; page?: string; multi?: string }> }) {
  await requireOnboardingAdminPage();
  const p = await searchParams, q = p.q?.trim().slice(0, 100);
  const [customers, selected, couriers] = await Promise.all([
    prisma.customer.findMany({ where: { managedOperations: true, isActive: true, ...(q ? { OR: [
      { name: { contains: q, mode: "insensitive" } }, { logisticsId: { contains: q, mode: "insensitive" } },
    ] } : {}) }, select: { id: true, name: true, logisticsId: true }, orderBy: { name: "asc" }, take: 50 }),
    p.customer ? prisma.customer.findFirst({ where: { id: p.customer, managedOperations: true, isActive: true }, select: { id: true, name: true, logisticsId: true } }) : null,
    prisma.courierPartner.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const where: Prisma.ManagedShipmentWhereInput = { ...(selected ? { customerId: selected.id } : {}),
    invoiceLine: null, OR: ["PENDING", "APPROVED"].map(status => ({ billingReview: { path: ["courierBill", "status"], equals: status } })) };
  const total = await prisma.managedShipment.count({ where });
  const page = Math.min(parsePage(p.page), Math.max(1, Math.ceil(total / SIZE)));
  const shipments = await prisma.managedShipment.findMany({ where, include: { customer: { select: { name: true, logisticsId: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * SIZE, take: SIZE });
  const options = selected && !customers.some(c => c.id === selected.id) ? [selected, ...customers] : customers;
  return <div className="mx-auto max-w-5xl space-y-6">
    <header><h1 className="h-page">Managed courier bills</h1><p className="text-sm text-ink-2">Match courier billing files to customer shipments, approve charges and prepare invoice drafts.</p></header>
    <section className="space-y-3 rounded-card border border-border bg-surface p-5">
      <h2 className="h-section">Select customer</h2>
      <Link className="text-accent underline" href="/billing/managed-courier-bills?multi=1">Upload a multi-customer bill</Link>
      <form action="/billing/managed-courier-bills" className="flex gap-2"><input className="input" name="q" placeholder="Customer name or Logistics ID" defaultValue={q}/><button className="text-accent">Search</button></form>
      <form action="/billing/managed-courier-bills" className="flex gap-2"><select className="input" name="customer" defaultValue={selected?.id ?? ""} required>
        <option value="">Select customer</option>{options.map(c => <option key={c.id} value={c.id}>{c.name} · {c.logisticsId}</option>)}</select><button className="text-accent">Open customer</button></form>
      <p className="text-xs text-ink-2">Search to find customers beyond the first 50.</p>
    </section>
    {p.multi === "1" && <section className="space-y-3 rounded-card border border-border bg-surface p-5"><h2 className="h-section">Multi-customer upload</h2>
      <ManagedCourierBillUpload customerId="" couriers={couriers} multi/></section>}
    {selected && <section className="space-y-3 rounded-card border border-border bg-surface p-5"><h2 className="h-section">Upload bill · {selected.name}</h2>
      <a className="text-accent underline" href="/templates/managed-courier-bill.csv" download>Download CSV example</a>
      <ManagedCourierBillUpload key={selected.id} customerId={selected.id} couriers={couriers}/></section>}
    <section className="space-y-4 rounded-card border border-border bg-surface p-5"><h2 className="h-section">Unbilled reviews</h2>
      {!shipments.length && <p>No imported reviews found.</p>}
      {shipments.map(s => { const b = getManagedCourierBill(s.billingReview); return b && <article key={s.id} className="space-y-2 border-t border-border pt-4">
        <h3 className="font-semibold">{s.awb} · {s.customer.name} · {b.status}</h3>
        <p className="text-sm">{b.courier} · {b.sourceFile} · Bill date {b.billedAt.slice(0, 10)}</p>
        <p className="text-sm">Booked actual {s.weightKg ?? "—"} kg · Courier billed {b.billedWeightKg} kg · Courier ₹{(b.courierChargePaisa / 100).toFixed(2)} · Surcharge ₹{(b.surchargePaisa / 100).toFixed(2)}</p>
        <ManagedCourierBillApproval shipmentId={s.id} bill={b}/>
        <Link className="text-accent underline" href={`/client-operations?customer=${s.customerId}#invoices`}>Open customer invoicing</Link>
      </article>; })}
      <Pagination basePath="/billing/managed-courier-bills" page={page} total={total} pageSize={SIZE} params={{ customer: selected?.id, q }}/>
    </section>
  </div>;
}
