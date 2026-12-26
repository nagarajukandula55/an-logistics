import type { ManagedInvoice, ManagedInvoiceLine } from "@prisma/client";
import { formatPaisa } from "@/lib/managed-pricing";
import { PrintInvoice } from "@/components/ManagedLaunchForms";
function fields(value: unknown) {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}
export function ManagedInvoiceView({ invoice }: { invoice: ManagedInvoice & { lines: ManagedInvoiceLine[] } }) {
  const bill = fields(invoice.billTo), seller = fields(invoice.seller);
  return <article className="space-y-4 bg-surface p-4 text-sm print:bg-white print:text-black">
    <div className="flex flex-wrap justify-between gap-3"><div><h2 className="h-section">{invoice.number}</h2><p>{invoice.status} {invoice.dueAt && `· Due ${invoice.dueAt.toISOString().slice(0,10)}`}</p></div><PrintInvoice/></div>
    <div className="grid gap-4 sm:grid-cols-2"><div><strong>Seller</strong><p>{String(seller.name ?? "")}</p><p>{String(seller.address ?? "")}</p><p>GSTIN {String(seller.gstin ?? "")}</p></div>
      <div><strong>Bill to</strong><p>{String(bill.name ?? "")}</p><p>{String(bill.address ?? "")}</p>{!!bill.gstin && <p>GSTIN {String(bill.gstin)}</p>}</div></div>
    <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr><th>AWB</th><th>Charge kg</th><th>₹ / step</th><th>Step kg</th><th>Tax %</th><th>Amount ₹</th><th>Tax ₹</th></tr></thead><tbody>
      {invoice.lines.map(l => <tr key={l.id} className="border-t"><td>{l.awb}</td><td>{l.chargeableKg}</td><td>{formatPaisa(l.pricePerStepPaisa)}</td><td>{l.stepKg}</td><td>{l.taxBasisPoints / 100}</td><td>{formatPaisa(l.amountPaisa)}</td><td>{formatPaisa(l.taxPaisa)}</td></tr>)}</tbody></table></div>
    <div className="text-right"><p>Subtotal ₹{formatPaisa(invoice.subtotalPaisa)}</p><p>Tax ₹{formatPaisa(invoice.taxPaisa)}</p><strong>Total ₹{formatPaisa(invoice.totalPaisa)}</strong></div>
    {invoice.lines.filter(l => l.pricingNote).map(l => <p key={l.id} className="text-xs">{l.awb} · {l.pricingNote}</p>)}
  </article>;
}
