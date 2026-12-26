import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { syncAnyPay } from "@/lib/any-pay-accounting";

export const maxDuration = 120;
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const invoices = await prisma.managedInvoice.findMany({ where: { status: "ISSUED", accountingInvoiceId: { not: null } },
    orderBy: { accountingCheckedAt: { sort: "asc", nulls: "first" } }, select: { id: true }, take: 10 });
  const results = await Promise.all(invoices.map(async ({ id }) => {
    try { await syncAnyPay(id); return true; }
    catch {
      await prisma.managedInvoice.updateMany({ where: { id, status: "ISSUED" }, data: { accountingCheckedAt: new Date() } });
      return false;
    }
  }));
  return NextResponse.json({ checked: results.length, failed: results.filter(x => !x).length }, { status: results.includes(false) ? 503 : 200 });
}
