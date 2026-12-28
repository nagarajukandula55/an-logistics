import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireCustomerSession } from "@/lib/customer-session";
import { ManagedInvoiceView } from "@/components/ManagedInvoiceView";
import { syncAnyPay } from "@/lib/any-pay-accounting";
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { customerId } = await requireCustomerSession();
  const { id } = await params;
  const where = { id, customerId, status: { in: ["ISSUED", "PAID"] }, customer: { managedOperations: true, isActive: true } };
  let invoice = await prisma.managedInvoice.findFirst({ where, include: { lines: true } });
  if (!invoice) notFound();
  if (invoice.status === "ISSUED" && invoice.accountingInvoiceId) {
    try { await syncAnyPay(id); invoice = await prisma.managedInvoice.findFirst({ where, include: { lines: true } }) ?? invoice; } catch {}
  }
  return <><a href="/portal/managed" className="text-accent print:hidden">Back to portal</a>
    {invoice.invoicePdfDriveFileId && <a href={`/api/managed-invoice-pdf/${invoice.id}`} className="ml-4 text-accent print:hidden">Download invoice PDF</a>}
    {invoice.status === "PAID" ? <p className="print:hidden">Payment verified</p> : invoice.accountingCheckoutUrl
      ? <a className="ml-4 text-accent underline print:hidden" href={invoice.accountingCheckoutUrl} target="_blank" rel="noopener noreferrer">Pay with ANy Pay</a>
      : <p className="print:hidden">Payment link pending. Contact AN Logistics.</p>}
    <ManagedInvoiceView invoice={invoice}/></>;
}
