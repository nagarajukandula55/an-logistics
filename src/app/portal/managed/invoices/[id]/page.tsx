import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireCustomerSession } from "@/lib/customer-session";
import { ManagedInvoiceView } from "@/components/ManagedInvoiceView";
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { customerId } = await requireCustomerSession();
  const { id } = await params;
  const invoice = await prisma.managedInvoice.findFirst({ where: { id, customerId, status: { in: ["ISSUED", "PAID"] }, customer: { managedOperations: true, isActive: true } }, include: { lines: true } });
  if (!invoice) notFound();
  return <><a href="/portal/managed" className="text-accent print:hidden">Back to portal</a>
    {invoice.invoicePdfDriveFileId && <a href={`/api/managed-invoice-pdf/${invoice.id}`} className="ml-4 text-accent print:hidden">Download invoice PDF</a>}
    <ManagedInvoiceView invoice={invoice}/></>;
}
