import { redirect, notFound } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusControls } from "./StatusControls";
import { TenantManagementPanel } from "./TenantManagementPanel";
import { ApiKeyPanel } from "./ApiKeyPanel";
import { WebhookPanel } from "./WebhookPanel";
import { PickupDetailsPanel } from "./PickupDetailsPanel";
import { TenantTelegramPanel } from "./TenantTelegramPanel";
import { buildTenantTelegramConnectLink } from "@/lib/telegram";

export default async function TenantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/orders");

  const { id } = await params;

  const tenant = await prisma.tenant.findUnique({
    where: { id },
    include: {
      courierPartner: true,
      apiKeys: { orderBy: { createdAt: "desc" } },
      _count: { select: { orders: true, users: true, vehicles: true, drivers: true } },
      customers: { select: { id: true, name: true, wallet: { select: { balance: true } } }, take: 1 },
    },
  });
  if (!tenant) notFound();

  let connectLink: string | null = null;
  try {
    connectLink = await buildTenantTelegramConnectLink(tenant.id);
  } catch {
    connectLink = null;
  }

  return (
    <div>
      <PageHeader
        eyebrow="Tenant"
        title={tenant.name}
        description={tenant.slug}
        actions={<Badge tone={tenant.status === "ACTIVE" ? "success" : "warning"}>{tenant.status}</Badge>}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 flex flex-col gap-6">
          <Card>
            <CardHeader>
              <h2 className="h-section">Tenant details</h2>
            </CardHeader>
            <CardBody>
              <TenantManagementPanel tenant={{ id: tenant.id, name: tenant.name, slug: tenant.slug, type: tenant.type, billingEmail: tenant.billingEmail, customer: tenant.customers[0] ? { id: tenant.customers[0].id, name: tenant.customers[0].name, balance: tenant.customers[0].wallet?.balance ?? 0 } : null }} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="h-section">Overview</h2>
            </CardHeader>
            <CardBody className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
              <div>
                <p className="text-ink-3">Type</p>
                <p className="text-ink">{tenant.type}</p>
              </div>
              <div>
                <p className="text-ink-3">Orders</p>
                <p className="text-ink tabular">{tenant._count.orders}</p>
              </div>
              <div>
                <p className="text-ink-3">Users</p>
                <p className="text-ink tabular">{tenant._count.users}</p>
              </div>
              <div>
                <p className="text-ink-3">Fleet</p>
                <p className="text-ink tabular">
                  {tenant._count.vehicles} vehicles / {tenant._count.drivers} drivers
                </p>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="h-section">Fulfillment network</h2>
            </CardHeader>
            <CardBody>
              {tenant.courierPartner ? (
                <p className="text-sm text-ink">
                  Linked as courier partner <span className="font-medium">{tenant.courierPartner.name}</span> —
                  this tenant&apos;s own network can be routed to for other tenants&apos; orders. Manage its
                  branches, coverage, and rate cards from{" "}
                  <a href={`/couriers/${tenant.courierPartner.id}`} className="text-accent">
                    Couriers → {tenant.courierPartner.name}
                  </a>
                  .
                </p>
              ) : (
                <EmptyState
                  kind="empty"
                  title="Not linked to a fulfillment network"
                  description="This tenant only brings its own order volume today. To route other tenants' shipments through this tenant's own network (e.g. a direct courier-company deal), onboard them as a Courier Partner on the Couriers page, then link that partner to this tenant from the partner's API config — full self-service linking is a planned follow-up."
                />
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="h-section">API access</h2>
            </CardHeader>
            <CardBody>
              <ApiKeyPanel tenantId={tenant.id} apiKeys={tenant.apiKeys} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="h-section">Pickup details</h2>
            </CardHeader>
            <CardBody>
              <PickupDetailsPanel
                tenantId={tenant.id}
                pickupAddress={tenant.pickupAddress}
                pickupPincode={tenant.pickupPincode}
                pickupContactName={tenant.pickupContactName}
                pickupContactPhone={tenant.pickupContactPhone}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="h-section">Status webhook</h2>
            </CardHeader>
            <CardBody>
              <WebhookPanel
                tenantId={tenant.id}
                webhookUrl={tenant.webhookUrl}
                hasSecret={Boolean(tenant.webhookSecret)}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="h-section">Telegram notifications</h2>
            </CardHeader>
            <CardBody>
              <TenantTelegramPanel
                tenantId={tenant.id}
                connectLink={connectLink}
                groupChatId={tenant.telegramGroupChatId}
                groupTitle={tenant.telegramGroupTitle}
                enabled={tenant.telegramEnabled}
              />
            </CardBody>
          </Card>
        </div>

        <Card className="h-fit">
          <CardHeader>
            <h2 className="h-section">Status</h2>
          </CardHeader>
          <CardBody>
            <StatusControls tenantId={tenant.id} currentStatus={tenant.status} />
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
