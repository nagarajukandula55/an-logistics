import { prisma } from "@/lib/prisma";
import { requireOnboardingAdminPage } from "@/lib/onboarding";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { AdminEmailComposer } from "./AdminEmailComposer";
import { Pagination, parsePage } from "@/components/ui/Pagination";

const PAGE_SIZE = 25;
export default async function AdminEmailsPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string; status?: string }> }) {
  await requireOnboardingAdminPage();
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 100);
  const status = ["PENDING", "SENT", "FAILED", "UNCERTAIN"].includes(params.status ?? "") ? params.status : undefined;
  const where = { ...(q ? { OR: [{ recipient: { contains: q, mode: "insensitive" as const } }, { recipientName: { contains: q, mode: "insensitive" as const } }, { subject: { contains: q, mode: "insensitive" as const } }] } : {}), ...(status ? { status } : {}) };
  const total = await prisma.adminEmailMessage.count({ where });
  const page = Math.min(parsePage(params.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const history = await prisma.adminEmailMessage.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, select: { id: true, recipient: true, recipientName: true, subject: true, template: true, status: true, sentAt: true, createdAt: true, error: true } });
  return <div className="flex flex-col gap-6"><PageHeader eyebrow="Commercial" title="Customer emails" description="Send a separate branded email to any recipient through the configured Resend sender. Review the complete message before sending." />
    <Card><CardHeader><h2 className="h-section">Compose an email</h2></CardHeader><CardBody><AdminEmailComposer /></CardBody></Card>
    <Card><CardHeader><h2 className="h-section">Send history</h2></CardHeader><CardBody><form action="/admin-emails" className="mb-4 flex flex-wrap items-center gap-2 text-sm"><input name="q" aria-label="Search email history" defaultValue={q} placeholder="Recipient or subject" className="rounded-control border border-border px-3 py-2"/><select name="status" aria-label="Email status" defaultValue={status ?? ""} className="rounded-control border border-border bg-surface px-3 py-2"><option value="">All statuses</option><option value="PENDING">Pending</option><option value="SENT">Sent</option><option value="FAILED">Failed</option><option value="UNCERTAIN">Uncertain</option></select><button className="rounded-control border border-border px-3 py-2 text-accent">Apply filters</button></form><ul className="space-y-3 text-sm">{history.map(item => <li key={item.id} className="rounded-control border border-border p-3"><p className="font-semibold text-ink">{item.subject} · {item.status}</p><p className="text-ink-2">{item.recipientName} · {item.recipient} · {item.template.replaceAll("_", " ")} · {(item.sentAt ?? item.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</p>{item.error && <p className="text-danger">{item.error}</p>}</li>)}{!history.length && <li className="text-ink-3">No emails match these filters.</li>}</ul></CardBody></Card>
    <Pagination basePath="/admin-emails" page={page} total={total} pageSize={PAGE_SIZE} params={{ q, status }} />
  </div>;
}
