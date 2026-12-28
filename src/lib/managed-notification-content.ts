import { prisma } from "@/lib/prisma";

function bizFlowOrigin() {
  try {
    const url = new URL(process.env.MY_BIZ_FLOW_PUBLIC_URL || "");
    return url.protocol === "https:" && !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash ? url.origin : null;
  } catch { return null; }
}

export async function managedNotificationContent(item: { customerId: string; eventKey: string; message: string; audience: string }, origin: string) {
  const [event, id, state] = item.eventKey.split(":");
  if (event === "telegram-inbound" && item.audience === "OPS") {
    const entry = await prisma.managedTelegramMessage.findFirst({ where: { id, customerId: item.customerId }, select: { customer: { select: { name: true, logisticsId: true } } } });
    return { subject: "AN Logistics Telegram message", message: entry ? `New Telegram message from ${entry.customer.name} (${entry.customer.logisticsId}).` : item.message,
      url: `${origin}/telegram-inbox?customer=${encodeURIComponent(item.customerId)}` };
  }
  if (item.audience === "OPS" && event === "request") {
    const request = await prisma.managedBookingRequest.findFirst({ where: { id, customerId: item.customerId }, select: { customer: { select: { name: true, logisticsId: true } } } });
    return { subject: "AN Logistics booking request", message: request ? `New booking request from ${request.customer.name} (${request.customer.logisticsId}).` : item.message,
      url: `${origin}/client-operations?customer=${encodeURIComponent(item.customerId)}#request-${encodeURIComponent(id || "")}` };
  }
  let awb: string | undefined, message = item.message, subject = "AN Logistics portal update", invoiceId: string | undefined;
  if (event === "confirmed") {
    const request = await prisma.managedBookingRequest.findFirst({ where: { id, customerId: item.customerId }, select: { shipment: { select: { awb: true } } } });
    awb = request?.shipment?.awb; subject = "AN Logistics booking confirmed";
    if (awb) message = `Your booking is confirmed. DTDC AWB ${awb}.`;
  } else if (event === "quote") {
    const quote = await prisma.bizFlowRequest.findFirst({ where: { requestId: id, request: { customerId: item.customerId } },
      select: { approvedAmountPaisa: true, approvedTaxBasisPoints: true, request: { select: { shipment: { select: { awb: true } } } } } });
    awb = quote?.request.shipment?.awb; subject = "AN Logistics shipment price approved";
    if (awb && quote?.approvedAmountPaisa != null && quote.approvedTaxBasisPoints != null) {
      const tax = Math.round(quote.approvedAmountPaisa * quote.approvedTaxBasisPoints / 10000);
      const rupees = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
      message = `AWB ${awb}: approved charges ${rupees(quote.approvedAmountPaisa)}, GST ${rupees(tax)}, total ${rupees(quote.approvedAmountPaisa + tax)}.`;
    }
  } else if (event === "document" || event === "document-attachment") {
    const doc = await prisma.managedShipmentDocument.findFirst({ where: { id, shipment: { customerId: item.customerId } }, select: { name: true, shipment: { select: { awb: true, status: true, destination: true } } } });
    awb = doc?.shipment.awb; subject = "AN Logistics shipment document";
    if (doc) message = `Document: ${doc.name}\nDTDC AWB: ${awb}\nStatus: ${doc.shipment.status}\nDestination: ${doc.shipment.destination}`;
  } else if (event === "tracking") {
    const shipment = await prisma.managedShipment.findFirst({ where: { id, customerId: item.customerId }, select: { awb: true } });
    awb = shipment?.awb; subject = "AN Logistics tracking update";
    if (awb && state) message = `AWB ${awb} · ${state.replaceAll("_", " ")}.`;
  } else if (event === "tracking-batch") {
    subject = "AN Logistics daily tracking updates";
  } else if (event === "payment") {
    const invoice = await prisma.managedInvoice.findFirst({ where: { id, customerId: item.customerId, status: "PAID" }, select: { id: true, number: true, totalPaisa: true } });
    invoiceId = invoice?.id; subject = "AN Logistics payment receipt";
    if (invoice) message = `Payment verified for invoice ${invoice.number} · INR ${(invoice.totalPaisa / 100).toFixed(2)}.`;
  } else if (event === "invoice" || event === "invoice-pdf") {
    const invoice = await prisma.managedInvoice.findFirst({ where: { id, customerId: item.customerId, status: { in: ["ISSUED", "PAID"] } }, select: { id: true, number: true, totalPaisa: true, dueAt: true } });
    invoiceId = invoice?.id; subject = "AN Logistics invoice available";
    if (invoice) message = `Invoice ${invoice.number} · Total INR ${(invoice.totalPaisa / 100).toFixed(2)}${invoice.dueAt ? ` · Due ${invoice.dueAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}` : ""}. `;
  }
  const connection = bizFlowOrigin() ? await prisma.bizFlowConnection.findFirst({ where: { customerId: item.customerId, status: "ACTIVE" }, select: { partnerRef: true } }) : null;
  const mbf = bizFlowOrigin();
  const base = connection && mbf ? `${mbf}/partner/${encodeURIComponent(connection.partnerRef)}/logistics-service` : null;
  const url = base ? (invoiceId ? `${base}/invoices/${encodeURIComponent(invoiceId)}` : `${base}${awb ? `?awb=${encodeURIComponent(awb)}` : ""}`)
    : invoiceId ? `${origin}/portal/managed/invoices/${encodeURIComponent(invoiceId)}` : `${origin}/portal/managed${awb ? `?awb=${encodeURIComponent(awb)}` : ""}`;
  return { subject, message, url };
}

export function escapeNotificationHtml(value: string) {
  return value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] || c);
}
