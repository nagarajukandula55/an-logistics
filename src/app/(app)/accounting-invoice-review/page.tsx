import { requireAccountingReviewer } from "@/lib/accounting-invoice-review";
import { prisma } from "@/lib/prisma";
import { formatPaisa } from "@/lib/managed-pricing";
import { AccountingEInvoiceControls } from "@/components/AccountingEInvoiceControls";

export default async function AccountingInvoiceReviewPage() {
  await requireAccountingReviewer();
  const invoices = await prisma.managedInvoice.findMany({ where: { status: "REVIEW" }, orderBy: { createdAt: "desc" } });
  return <div className="space-y-5"><header><h1 className="h-page">Accounting invoice review</h1>
    <p>Regular invoices are the default. Record an e-invoice requirement here only after checking applicability. If required, obtain the IRN and signed QR from the authorized portal before issuing.</p></header>
    {!invoices.length && <p>No prepared invoices awaiting issue.</p>}
    {invoices.map(invoice => {
      const buyer = invoice.billTo as Record<string, unknown>;
      const details = invoice.taxDetails as Record<string, unknown> | null;
      const required = details?.eInvoice === "required";
      return <section key={invoice.id} className="rounded-card border border-border bg-surface p-5 space-y-3">
        <h2 className="h-section">{invoice.number} · {String(buyer?.name ?? "Buyer")}</h2>
        <p>Total ₹{formatPaisa(invoice.totalPaisa)} · {required ? "E-invoice required" : "Regular invoice"}</p>
        <AccountingEInvoiceControls id={invoice.id} required={required}/>
      </section>;
    })}
  </div>;
}
