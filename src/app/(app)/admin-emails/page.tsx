import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { AdminEmailComposer } from "./AdminEmailComposer";

export default async function AdminEmailsPage() {
  await requireOnboardingAdmin();
  const history = await prisma.adminEmailMessage.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { id: true, recipient: true, recipientName: true, subject: true, template: true, status: true, sentAt: true, createdAt: true, error: true } });
  return <div className="flex flex-col gap-6"><PageHeader eyebrow="Commercial" title="Customer emails" description="Send a separate branded email to any recipient through the configured Resend sender. Review the complete message before sending." />
    <Card><CardHeader><h2 className="h-section">Compose an email</h2></CardHeader><CardBody><AdminEmailComposer /></CardBody></Card>
    <Card><CardHeader><h2 className="h-section">Send history</h2></CardHeader><CardBody><ul className="space-y-3 text-sm">{history.map(item => <li key={item.id} className="rounded-control border border-border p-3"><p className="font-semibold text-ink">{item.subject} · {item.status}</p><p className="text-ink-2">{item.recipientName} · {item.recipient} · {item.template.replaceAll("_", " ")} · {(item.sentAt ?? item.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</p>{item.error && <p className="text-danger">{item.error}</p>}</li>)}{!history.length && <li className="text-ink-3">No emails recorded yet.</li>}</ul></CardBody></Card>
  </div>;
}
