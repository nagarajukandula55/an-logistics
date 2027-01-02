import { requireTenantSession } from "@/lib/tenant";
import { PageHeader } from "@/components/ui/PageHeader";
import { TatLookup, TatUpload } from "./TatPanel";
import { prisma } from "@/lib/prisma";

export default async function TatPage() {
  const { session } = await requireTenantSession();
  const hasActiveSchedule = Boolean(await prisma.tatMatrix.findFirst({ where: { isActive: true, effectiveFrom: { lte: new Date() }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date() } }] }, select: { id: true } }));
  const isAdmin = session.user.role === "ADMIN";
  return <div className="flex flex-col gap-6"><PageHeader eyebrow="Planning" title="Delivery TAT" description="Check indicative delivery time by pincode before planning shipments." />{isAdmin && <TatUpload />}<TatLookup hasActiveSchedule={hasActiveSchedule} /></div>;
}
