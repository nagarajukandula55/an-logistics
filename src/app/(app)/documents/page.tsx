import { prisma } from "@/lib/prisma";
import { requireOnboardingAdminPage } from "@/lib/onboarding";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody } from "@/components/ui/Card";
import { DocumentTemplatesPanel } from "./DocumentTemplatesPanel";
import { DocumentTemplateKind, type Prisma } from "@prisma/client";
import { Pagination, parsePage } from "@/components/ui/Pagination";

const PAGE_SIZE = 20;
export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string; kind?: string; state?: string }> }) {
  await requireOnboardingAdminPage();
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 100);
  const kind = Object.values(DocumentTemplateKind).includes(params.kind as DocumentTemplateKind) ? params.kind as DocumentTemplateKind : undefined;
  const state = params.state === "active" || params.state === "inactive" ? params.state : undefined;
  const where: Prisma.DocumentTemplateWhereInput = { ...(kind ? { kind } : {}), ...(state ? { isActive: state === "active" } : {}), ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { version: { contains: q, mode: "insensitive" } }] } : {}) };
  const total = await prisma.documentTemplate.count({ where });
  const page = Math.min(parsePage(params.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const [templates, couriers] = await Promise.all([
    prisma.documentTemplate.findMany({ where, include: { courierPartner: { select: { name: true } } }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.courierPartner.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return <div className="flex flex-col gap-6"><PageHeader eyebrow="Document studio" title="Quotation & agreement templates" description="Edit HTML formats, assign them globally or to a courier, and reuse them while rates remain dynamically loaded into each draft." /><form action="/documents" className="flex flex-wrap items-center gap-2 text-sm"><input name="q" aria-label="Search templates" defaultValue={q} placeholder="Name or version" className="rounded-control border border-border px-3 py-2"/><select name="kind" aria-label="Template kind" defaultValue={kind ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All kinds</option>{Object.values(DocumentTemplateKind).map(item => <option key={item} value={item}>{item}</option>)}</select><select name="state" aria-label="Template state" defaultValue={state ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All states</option><option value="active">Active</option><option value="inactive">Inactive</option></select><button className="rounded-control border border-border px-3 py-2 text-accent">Apply filters</button></form><Card><CardBody><DocumentTemplatesPanel templates={templates} couriers={couriers} /></CardBody></Card><Pagination basePath="/documents" page={page} total={total} pageSize={PAGE_SIZE} params={{ q, kind, state }} /></div>;
}
