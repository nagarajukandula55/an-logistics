import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Tabs } from "../Tabs";
import { NewInvoiceForm } from "./NewInvoiceForm";
import { NewCustomerInvoiceForm } from "./NewCustomerInvoiceForm";
import { Pagination, parsePage } from "@/components/ui/Pagination";
import { InvoiceStatus, type Prisma } from "@prisma/client";

const STATUS_TONE: Record<string, "success" | "warning" | "danger" | "neutral"> = {
  DRAFT: "neutral",
  SENT: "warning",
  PAID: "success",
  OVERDUE: "danger",
  VOID: "neutral",
};

const PAGE_SIZE = 25;
export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string; status?: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/orders");

  const params = await searchParams;
  const q = params.q?.trim().slice(0, 100);
  const status = Object.values(InvoiceStatus).includes(params.status as InvoiceStatus) ? params.status as InvoiceStatus : undefined;
  const where: Prisma.InvoiceWhereInput = { ...(status ? { status } : {}), ...(q ? { OR: [{ invoiceNumber: { contains: q, mode: "insensitive" } }, { customer: { name: { contains: q, mode: "insensitive" } } }, { tenant: { name: { contains: q, mode: "insensitive" } } }] } : {}) };
  const total = await prisma.invoice.count({ where });
  const page = Math.min(parsePage(params.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const [invoices, tenants, customers, unbilledOrders] = await Promise.all([
    prisma.invoice.findMany({ where, include: { tenant: true, customer: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.tenant.findMany({ orderBy: { name: "asc" } }),
    prisma.customer.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, accountType: true } }),
    prisma.order.findMany({ where: { status: "DELIVERED", chargedAmount: { not: null }, invoiceLineItems: { none: {} } }, orderBy: { createdAt: "desc" }, take: 500, select: { id: true, customerId: true, trackingCode: true, createdAt: true, chargedAmount: true } }),
  ]);

  return (
    <div>
      <PageHeader eyebrow="Billing" title="Invoices" description="AN Logistics B2B customer invoices and platform billing records." />
      <Tabs active="invoices" />
      <Link href="/billing/courier-bills" className="mt-3 inline-block text-sm text-accent underline">Analyze courier bill and approve customer amounts</Link>
      <form action="/billing/invoices" className="mt-4 flex flex-wrap items-center gap-2 text-sm"><input name="q" aria-label="Search invoices" defaultValue={q} placeholder="Invoice or account" className="rounded-control border border-border px-3 py-2"/><select name="status" aria-label="Invoice status" defaultValue={status ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All statuses</option>{Object.values(InvoiceStatus).map(item => <option key={item} value={item}>{item}</option>)}</select><button className="rounded-control border border-border px-3 py-2 text-accent">Apply filters</button></form>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-6">
        <div className="lg:col-span-2">
          {invoices.length === 0 ? (
            <EmptyState kind="empty" title={q || status ? "No invoices match" : "No invoices yet"} />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-ink-3">
                      <th className="px-4 py-3 font-medium">Invoice</th>
                      <th className="px-4 py-3 font-medium">Account</th>
                      <th className="px-4 py-3 font-medium">Period</th>
                      <th className="px-4 py-3 font-medium text-right">Total</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((inv) => (
                      <tr key={inv.id} className="border-b border-border last:border-0 hover:bg-surface-2">
                        <td className="px-4 py-3">
                          <Link href={`/billing/invoices/${inv.id}`} className="text-accent font-medium tabular">
                            {inv.invoiceNumber}
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-ink">{inv.customer?.name ?? inv.tenant.name}</td>
                        <td className="px-4 py-3 text-ink-2 text-xs">
                          {inv.periodStart.toLocaleDateString()} – {inv.periodEnd.toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3 text-right tabular text-ink">₹{inv.totalAmount.toFixed(2)}</td>
                        <td className="px-4 py-3">
                          <Badge tone={STATUS_TONE[inv.status] ?? "neutral"}>{inv.status}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          <div className="mt-4"><Pagination basePath="/billing/invoices" page={page} total={total} pageSize={PAGE_SIZE} params={{ q, status }} /></div>
        </div>

        <div className="space-y-6">
          <NewInvoiceForm tenants={tenants.map((t) => ({ id: t.id, name: t.name }))} />
          <NewCustomerInvoiceForm customers={customers.map((c) => ({ id: c.id, name: `${c.name} (${c.accountType === "RESELLER" ? "Reseller" : "Client"})` }))} orders={unbilledOrders} />
        </div>
      </div>
    </div>
  );
}
