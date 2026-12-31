import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { NewTenantForm } from "./NewTenantForm";
import { Pagination, parsePage } from "@/components/ui/Pagination";
import type { Prisma } from "@prisma/client";

const STATUS_TONE: Record<string, "success" | "warning" | "neutral"> = {
  ACTIVE: "success",
  ONBOARDING: "warning",
  SUSPENDED: "neutral",
};

const TYPE_LABEL: Record<string, string> = {
  INTERNAL: "Internal",
  CLIENT: "Client",
  MARKETPLACE: "Marketplace",
};

const PAGE_SIZE = 25;
export default async function TenantsPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string; status?: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/orders");

  const params = await searchParams;
  const q = params.q?.trim().slice(0, 100);
  const status = Object.keys(STATUS_TONE).includes(params.status ?? "") ? params.status : undefined;
  const where: Prisma.TenantWhereInput = { ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { slug: { contains: q, mode: "insensitive" } }] } : {}), ...(status ? { status: status as "ACTIVE" | "ONBOARDING" | "SUSPENDED" } : {}) };
  const total = await prisma.tenant.count({ where });
  const page = Math.min(parsePage(params.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const tenants = await prisma.tenant.findMany({
    where, orderBy: [{ createdAt: "asc" }, { id: "asc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
    include: { _count: { select: { orders: true, users: true, apiKeys: true } } },
  });

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Tenants"
        description="Businesses running on this platform — our own operation, client businesses, and the public marketplace bucket."
      />
      <form action="/tenants" className="mb-4 flex flex-wrap items-center gap-2 text-sm"><input name="q" aria-label="Search client accounts" defaultValue={q} placeholder="Name or slug" className="rounded-control border border-border px-3 py-2"/><select name="status" aria-label="Account status" defaultValue={status ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All statuses</option>{Object.keys(STATUS_TONE).map(item => <option key={item} value={item}>{item}</option>)}</select><button className="rounded-control border border-border px-3 py-2 text-accent">Apply filters</button></form>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          {tenants.length === 0 ? (
            <EmptyState kind="empty" title={q || status ? "No accounts match" : "No tenants yet"} />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-ink-3">
                      <th className="px-4 py-3 font-medium">Name</th>
                      <th className="px-4 py-3 font-medium">Type</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Orders</th>
                      <th className="px-4 py-3 font-medium">Users</th>
                      <th className="px-4 py-3 font-medium">API keys</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tenants.map((t) => (
                      <tr key={t.id} className="border-b border-border last:border-0 hover:bg-surface-2">
                        <td className="px-4 py-3">
                          <Link href={`/tenants/${t.id}`} className="text-accent font-medium">
                            {t.name}
                          </Link>
                          <p className="text-xs text-ink-3">{t.slug}</p>
                        </td>
                        <td className="px-4 py-3 text-ink-2">{TYPE_LABEL[t.type] ?? t.type}</td>
                        <td className="px-4 py-3">
                          <Badge tone={STATUS_TONE[t.status] ?? "neutral"}>{t.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-ink tabular">{t._count.orders}</td>
                        <td className="px-4 py-3 text-ink tabular">{t._count.users}</td>
                        <td className="px-4 py-3 text-ink tabular">{t._count.apiKeys}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          <div className="mt-4"><Pagination basePath="/tenants" page={page} total={total} pageSize={PAGE_SIZE} params={{ q, status }} /></div>
        </div>

        <NewTenantForm />
      </div>
    </div>
  );
}
