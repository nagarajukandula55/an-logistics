import Link from "next/link";
import { requireCustomerSession } from "@/lib/customer-session";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Pagination, parsePage } from "@/components/ui/Pagination";

const tone: Record<string, "success" | "warning" | "danger" | "neutral"> = { DRAFT: "neutral", SENT: "warning", PAID: "success", OVERDUE: "danger", VOID: "neutral" };

const PAGE_SIZE = 25;
export default async function PortalInvoicesPage({ searchParams }: { searchParams: Promise<{ page?: string; status?: string }> }) {
  const { customerId } = await requireCustomerSession();
  const params = await searchParams;
  const status = Object.keys(tone).includes(params.status ?? "") ? params.status : undefined;
  const where = { customerId, ...(status ? { status: status as "DRAFT" | "SENT" | "PAID" | "OVERDUE" | "VOID" } : {}) };
  const total = await prisma.invoice.count({ where });
  const page = Math.min(parsePage(params.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const invoices = await prisma.invoice.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE });
  return <div className="flex flex-col gap-6">
    <PageHeader eyebrow="Billing" title="My invoices" description="AN Logistics B2B invoices for your shipment bookings." />
    <form action="/portal/invoices" className="flex items-center gap-2 text-sm"><label htmlFor="invoice-status">Status</label><select id="invoice-status" name="status" defaultValue={status ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All</option>{Object.keys(tone).map(item => <option key={item} value={item}>{item}</option>)}</select><button className="rounded-control border border-border px-3 py-2 text-accent">Apply filter</button></form>
    {invoices.length === 0 ? <EmptyState kind="empty" title="No invoices match" description="Try another status or check back after your bookings are processed." /> : <Card><CardBody className="p-0"><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-border text-left text-ink-3"><th className="px-4 py-3">Invoice</th><th className="px-4 py-3">Date</th><th className="px-4 py-3 text-right">Total</th><th className="px-4 py-3">Status</th><th className="px-4 py-3" /></tr></thead><tbody>{invoices.map((invoice) => <tr key={invoice.id} className="border-b border-border last:border-0"><td className="px-4 py-3 font-medium tabular">{invoice.invoiceNumber}</td><td className="px-4 py-3 text-ink-2">{(invoice.issuedAt || invoice.createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</td><td className="px-4 py-3 text-right tabular">₹{invoice.totalAmount.toFixed(2)}</td><td className="px-4 py-3"><Badge tone={tone[invoice.status] ?? "neutral"}>{invoice.status}</Badge></td><td className="px-4 py-3 text-right"><Link href={`/portal/invoices/${invoice.id}/print`} target="_blank" className="text-accent">View / print</Link></td></tr>)}</tbody></table></div></CardBody></Card>}
    <Pagination basePath="/portal/invoices" page={page} total={total} pageSize={PAGE_SIZE} params={{ status }} />
  </div>;
}
