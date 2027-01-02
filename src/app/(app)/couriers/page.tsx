import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge, courierPartnerStatusTone, enumLabel } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Plus, BookOpen } from "lucide-react";
import { Pagination, parsePage } from "@/components/ui/Pagination";
import { CourierPartnerStatus, Prisma } from "@prisma/client";

const PAGE_SIZE = 25;
export default async function CouriersPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string; status?: string }> }) {
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 100);
  const status = Object.values(CourierPartnerStatus).includes(params.status as CourierPartnerStatus) ? params.status as CourierPartnerStatus : undefined;
  const where: Prisma.CourierPartnerWhereInput = { ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { contactName: { contains: q, mode: "insensitive" } }] } : {}), ...(status ? { status } : {}) };
  const total = await prisma.courierPartner.count({ where });
  const page = Math.min(parsePage(params.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const partners = await prisma.courierPartner.findMany({
    where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
    include: { _count: { select: { branches: true } } },
  });

  return (
    <div>
      <PageHeader
        eyebrow="Marketplace"
        title="Courier partners"
        description="Onboard and manage the courier companies and franchises that fulfill orders on your behalf."
        actions={
          <div className="flex items-center gap-2">
            <Link href="/couriers/guide">
              <Button variant="secondary">
                <BookOpen className="size-4" /> How to connect a courier
              </Button>
            </Link>
            <Link href="/couriers/new">
              <Button>
                <Plus className="size-4" /> Onboard courier
              </Button>
            </Link>
          </div>
        }
      />

      <form action="/couriers" className="mb-4 flex flex-wrap items-center gap-2 text-sm"><input name="q" aria-label="Search couriers" defaultValue={q} placeholder="Courier or contact" className="rounded-control border border-border px-3 py-2"/><select name="status" aria-label="Courier status" defaultValue={status ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All statuses</option>{Object.values(CourierPartnerStatus).map(item => <option key={item} value={item}>{enumLabel(item)}</option>)}</select><button className="rounded-control border border-border px-3 py-2 text-accent">Apply filters</button></form>

      {partners.length === 0 ? (
        <EmptyState
          kind="empty"
          title={q || status ? "No courier partners match" : "No courier partners yet"}
          description={q || status ? "Try another name or status." : "Onboard your first courier partner to start routing orders to them."}
          action={
            <Link href="/couriers/new">
              <Button size="sm">
                <Plus className="size-4" /> Onboard courier
              </Button>
            </Link>
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-ink-3">
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Contact</th>
                  <th className="px-4 py-3 font-medium">Integration</th>
                  <th className="px-4 py-3 font-medium">Commission</th>
                  <th className="px-4 py-3 font-medium">Branches</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {partners.map((partner) => (
                  <tr key={partner.id} className="border-b border-border last:border-0 hover:bg-surface-2 cursor-pointer">
                    <td className="px-4 py-3">
                      <Link href={`/couriers/${partner.id}`} className="text-accent font-medium">
                        {partner.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-ink-2">
                      {partner.contactName} · {partner.contactPhone}
                    </td>
                    <td className="px-4 py-3 text-ink-2">{enumLabel(partner.integrationType)}</td>
                    <td className="px-4 py-3 text-ink tabular">
                      {partner.commissionType === "PERCENT" ? `${partner.commissionValue}%` : `₹${partner.commissionValue.toFixed(2)}`}
                    </td>
                    <td className="px-4 py-3 text-ink-2 tabular">{partner._count.branches}</td>
                    <td className="px-4 py-3">
                      <Badge tone={courierPartnerStatusTone(partner.status)}>{enumLabel(partner.status)}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <div className="mt-4"><Pagination basePath="/couriers" page={page} total={total} pageSize={PAGE_SIZE} params={{ q, status }} /></div>
    </div>
  );
}
