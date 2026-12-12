import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getIntegrationStatus } from "@/lib/integration-settings";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { IntegrationSettingsPanel } from "./IntegrationSettingsPanel";

export default async function IntegrationsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/orders");
  const webhookBaseUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://logistics.angroup.in").replace(/\/$/, "");
  const webhookUrl = `${webhookBaseUrl}/api/telegram/webhook`;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Settings" title="Email & Telegram setup" description="Manage provider credentials and connection tests here. Event-by-event Telegram destinations are configured separately under Telegram event routing." actions={<Link href="/settings/telegram-notifications" className="rounded-control border border-border bg-surface px-3.5 py-2 text-sm font-medium text-ink hover:bg-surface-2">Configure event routing →</Link>} />
      <Card><CardHeader><h2 className="h-section">Connection status</h2></CardHeader><CardBody><IntegrationSettingsPanel status={await getIntegrationStatus()} webhookUrl={webhookUrl} /></CardBody></Card>
    </div>
  );
}
