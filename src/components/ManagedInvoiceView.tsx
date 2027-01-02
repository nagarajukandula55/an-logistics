import type { ManagedInvoice, ManagedInvoiceLine } from "@prisma/client";
import { PrintInvoice } from "@/components/ManagedLaunchForms";
import { LogisticsInvoiceDocument } from "@/components/LogisticsInvoiceDocument";
import { amountInWords, invoiceDisplayDetails, invoiceShipmentSnapshots } from "@/lib/invoice-particulars";
import { invoiceLocalDate } from "@/lib/gst-state-codes";
import { hydrateInvoiceDriveAssets } from "@/lib/managed-document-storage";

function fields(value: unknown): Record<string, string | null> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([, v]) => typeof v === "string" || v === null));
}
function bankDetails(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const b = value as Record<string, unknown>;
  return typeof b.bankName === "string" && typeof b.accountNumber === "string" ? { bankName: b.bankName, accountNumber: b.accountNumber,
    accountHolderName: typeof b.accountHolderName === "string" ? b.accountHolderName : null, ifsc: typeof b.ifsc === "string" ? b.ifsc : null } : null;
}
export async function ManagedInvoiceView({ invoice, allowPrint = false }: { invoice: ManagedInvoice & { lines: ManagedInvoiceLine[] }; allowPrint?: boolean }) {
  let taxDetails;
  try { taxDetails = await hydrateInvoiceDriveAssets(invoice.taxDetails); }
  catch { return <p role="alert">Invoice document storage is unavailable. Retry before printing.</p>; }
  const details = invoiceDisplayDetails(taxDetails, invoice.seller, invoice.taxPaisa, invoice.lines);
  return <LogisticsInvoiceDocument printControl={allowPrint ? <PrintInvoice/> : undefined} data={{
    number: invoice.number, status: invoice.status, issued: invoice.issuedAt ? invoiceLocalDate(invoice.issuedAt) : "",
    due: invoice.dueAt ? invoiceLocalDate(invoice.dueAt) : "", paymentDays: invoice.paymentDays, paymentRef: invoice.paymentRef,
    billingPeriod: details?.billingPeriod ?? undefined,
    seller: fields(invoice.seller), buyer: fields(invoice.billTo), bankDetails: bankDetails((invoice.seller as Record<string, unknown> | null)?.bankDetails),
    details: details ? { ...details, amountInWords: amountInWords(invoice.totalPaisa) } : null,
    subtotal: invoice.subtotalPaisa, tax: invoice.taxPaisa, total: invoice.totalPaisa, lines: invoice.lines, shipments: invoiceShipmentSnapshots(taxDetails),
  }}/>;
}
