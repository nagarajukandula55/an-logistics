import { isAccountingReviewer } from "@/lib/accounting-invoice-review";
import { requireTenantSession } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { formatPaisa } from "@/lib/managed-pricing";
import { AccountingEInvoiceControls } from "@/components/AccountingEInvoiceControls";
import { Pagination, parsePage } from "@/components/ui/Pagination";

const PAGE_SIZE = 20;
export default async function AccountingInvoiceReviewPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string }> }) {
  const { session, isStaff } = await requireTenantSession();
  if (!isAccountingReviewer(session.user.id, isStaff)) {
    return <div className="space-y-3"><h1 className="h-page">Accounting invoice review</h1><p className="text-sm text-ink-2">This page is available to designated accounting reviewers. Ask an administrator to add your user ID to the reviewer configuration.</p></div>;
  }
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 100);
  const where = { status: "REVIEW", ...(q ? { number: { contains: q, mode: "insensitive" as const } } : {}) };
  const total = await prisma.managedInvoice.count({ where });
  const page = Math.min(parsePage(params.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const invoices = await prisma.managedInvoice.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE });
  return <div className="space-y-5"><header><h1 className="h-page">Accounting invoice review</h1>
    <p>Regular invoices are the default. Record an e-invoice requirement here only after checking applicability. If required, obtain the IRN and signed QR from the authorized portal before issuing.</p></header>
    <form action="/accounting-invoice-review" className="flex flex-wrap gap-2"><input name="q" aria-label="Search invoice number" defaultValue={q} placeholder="Invoice number" className="rounded-control border border-border px-3 py-2 text-sm"/><button className="rounded-control border border-border px-3 py-2 text-sm text-accent">Search</button></form>
    {!invoices.length && <p>No prepared invoices match.</p>}
    {invoices.map(invoice => {
      const buyer = invoice.billTo as Record<string, unknown>;
      const details = invoice.taxDetails as Record<string, unknown> | null;
      const required = details?.eInvoice === "required";
      return <section key={invoice.id} className="rounded-card border border-border bg-surface p-5 space-y-3">
        <h2 className="h-section">{invoice.number} · {String(buyer?.name ?? "Buyer")}</h2>
        <p>Total ₹{formatPaisa(invoice.totalPaisa)} · {required ? "E-invoice required" : "Regular invoice"}</p>
        <AccountingEInvoiceControls id={invoice.id} required={required}/>
      </section>;
    })}<Pagination basePath="/accounting-invoice-review" page={page} total={total} pageSize={PAGE_SIZE} params={{ q }} />
  </div>;
}
