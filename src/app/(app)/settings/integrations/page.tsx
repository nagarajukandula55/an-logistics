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
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Settings" title="Integrations" description="Configure Resend email and Telegram from the admin portal. Secrets are encrypted before they are stored; environment variables remain a fallback." />
      <Card><CardHeader><h2 className="h-section">Connection status</h2></CardHeader><CardBody><IntegrationSettingsPanel status={await getIntegrationStatus()} /></CardBody></Card>
    </div>
  );
}
