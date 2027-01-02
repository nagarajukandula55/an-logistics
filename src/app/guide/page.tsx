import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { requireCustomerSession } from "@/lib/customer-session";
import { requireTenantSession } from "@/lib/tenant";
import { canManageClientOperations } from "@/lib/managed-roles";
import { operationGuide } from "@/lib/operation-guide";
import { GuideExplorer } from "@/components/GuideExplorer";

export const dynamic = "force-dynamic";
export default async function GuidePage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role === "CUSTOMER") {
    await requireCustomerSession();
    return <GuideExplorer sections={operationGuide.filter(s => s.audience === "CUSTOMER")} home="/portal"/>;
  }
  const { session: staff, isStaff } = await requireTenantSession();
  const admin = isStaff && staff.user.role === "ADMIN";
  const operations = isStaff && canManageClientOperations(staff.user.role);
  const sections = operationGuide.filter(s => s.audience === "ALL_STAFF" ||
    (s.audience === "ADMIN" && admin) || (s.audience === "OPERATIONS" && operations));
  return <GuideExplorer sections={sections} home="/dashboard"/>;
}
