import { prisma } from "@/lib/prisma";
import { requireTenantSession } from "@/lib/tenant";
import { PageHeader } from "@/components/ui/PageHeader";
import { NewOrderForm } from "./NewOrderForm";

export default async function NewOrderPage() {
  const { tenantId, isStaff } = await requireTenantSession();
  const customers = await prisma.customer.findMany({
    where: { isActive: true, tenantId },
    orderBy: [{ name: "asc" }, { id: "asc" }], take: 26,
    select: { id: true, name: true, phone: true, tenantId: true },
  });
  const tenants = isStaff
    ? await prisma.tenant.findMany({ orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true }, take: 26 })
    : [];
  const tenantNext = tenants.length > 25;
  tenants.splice(25);
  if (isStaff && !tenants.some(t => t.id === tenantId)) {
    const current = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, name: true } });
    if (current) tenants.unshift(current);
  }

  return (
    <div>
      <PageHeader eyebrow="Orders" title="New order" description="Capture pickup and delivery details to create a shipment." />
    <NewOrderForm customers={customers.slice(0, 25)} tenants={tenants} defaultTenantId={tenantId} isStaff={isStaff}
      initialCustomerNext={customers.length > 25} initialTenantNext={tenantNext} />
    </div>
  );
}

// Deployment marker: keep admin order form and server actions released together.
