import { redirect } from "next/navigation";
import { requireTenantSession } from "@/lib/tenant";
import { PageHeader } from "@/components/ui/PageHeader";
import { TatLookup, TatUpload } from "./TatPanel";
import { prisma } from "@/lib/prisma";

export default async function TatPage() {
  const { session } = await requireTenantSession();
  const hasActiveSchedule = Boolean(await prisma.tatMatrix.findFirst({ where: { isActive: true, effectiveFrom: { lte: new Date() }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date() } }] }, select: { id: true } }));
  if (session.user.role === "CUSTOMER") return <div className="flex flex-col gap-6"><PageHeader eyebrow="Planning" title="Delivery TAT planner" description="Check indicative delivery time by pincode before planning shipments." /><TatLookup hasActiveSchedule={hasActiveSchedule} /></div>;
  if (session.user.role !== "ADMIN") redirect("/orders");
  return <div className="flex flex-col gap-6"><PageHeader eyebrow="Planning" title="Delivery TAT" description="Upload a full route schedule and check destination end-mile data separately." /><TatUpload /><TatLookup hasActiveSchedule={hasActiveSchedule} /></div>;
}
