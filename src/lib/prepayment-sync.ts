import "server-only";
import { prisma } from "@/lib/prisma";
import { syncAnyPay } from "@/lib/any-pay-accounting";

export async function syncPendingPrepayments(customerId: string) {
  const invoices = await prisma.managedInvoice.findMany({ where: { customerId, status: "ISSUED", accountingInvoiceId: { not: null },
    lines: { some: { bookingRequestId: { not: null } } } }, select: { id: true }, take: 20 });
  await Promise.allSettled(invoices.map(i => syncAnyPay(i.id)));
}
