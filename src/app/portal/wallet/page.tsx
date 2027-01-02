import { requireCustomerSession } from "@/lib/customer-session";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody } from "@/components/ui/Card";
import { Pagination, parsePage } from "@/components/ui/Pagination";
import { WalletTransactionType, type Prisma } from "@prisma/client";

const PAGE_SIZE = 25;
export default async function PortalWalletPage({ searchParams }: { searchParams: Promise<{ page?: string; type?: string }> }) {
  const { customerId } = await requireCustomerSession();
  const params = await searchParams;
  const type = Object.values(WalletTransactionType).includes(params.type as WalletTransactionType) ? params.type as WalletTransactionType : undefined;
  const wallet = await prisma.wallet.findUnique({
    where: { customerId },
  });
  const where: Prisma.WalletTransactionWhereInput = { walletId: wallet?.id ?? "", ...(type ? { type } : {}) };
  const total = wallet ? await prisma.walletTransaction.count({ where }) : 0;
  const page = Math.min(parsePage(params.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const transactions = wallet ? await prisma.walletTransaction.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }) : [];
  const customer = await prisma.customer.findUnique({ where: { id: customerId }, select: { accountType: true, taxRatePercent: true } });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Account wallet" title="Shipping wallet" />
      <Card>
        <CardBody className="space-y-2">
          <p className="text-sm text-ink-2">Account type: <strong>{customer?.accountType === "RESELLER" ? "Reseller" : "Client"}</strong></p>
          <p className="text-sm text-ink-2">GST applied to agreed shipping rates: <strong>{customer?.taxRatePercent ?? 18}%</strong></p>
          <p className="text-3xl font-semibold tabular">₹{(wallet?.balance ?? 0).toFixed(2)}</p>
          <p className="text-sm text-ink-2">Every shipment booking debits the agreed rate plus applicable GST from this balance.</p>
          {!wallet && <p className="text-sm text-warning">Add funds through operations before booking your first shipment.</p>}
        </CardBody>
      </Card>
      <Card>
        <CardBody className="p-0">
          <h2 className="p-4 font-medium">Wallet activity</h2>
          <form action="/portal/wallet" className="flex flex-wrap items-center gap-2 px-4 pb-4 text-sm"><label htmlFor="wallet-type">Transaction type</label><select id="wallet-type" name="type" defaultValue={type ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All</option><option value="CREDIT">Credits</option><option value="DEBIT">Debits</option></select><button className="rounded-control border border-border px-3 py-2 text-accent">Apply filter</button></form>
          {!transactions.length ? <p className="p-4 text-sm text-ink-2">No wallet transactions match this filter.</p> : <ul className="divide-y divide-border">{transactions.map((tx) => <li key={tx.id} className="p-4 flex items-center justify-between gap-4"><div><p className="text-sm">{tx.note || (tx.type === "CREDIT" ? "Wallet credit" : "Shipment purchase")}</p><p className="text-xs text-ink-3">{tx.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</p></div><span className={`tabular font-medium ${tx.type === "CREDIT" ? "text-success" : "text-ink"}`}>{tx.type === "CREDIT" ? "+" : "−"}₹{tx.amount.toFixed(2)}</span></li>)}</ul>}
        </CardBody>
      </Card>
      <Pagination basePath="/portal/wallet" page={page} total={total} pageSize={PAGE_SIZE} params={{ type }} />
    </div>
  );
}
