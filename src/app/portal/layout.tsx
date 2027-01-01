import { requireCustomerSession } from "@/lib/customer-session";
import { prisma } from "@/lib/prisma";
import { PortalNav } from "./PortalNav";

export const dynamic = "force-dynamic";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const { session } = await requireCustomerSession();
  const managed = await prisma.customer.findUnique({ where: { id: session.user.customerId! }, select: { managedOperations: true } });

  return <div className="min-h-screen bg-bg flex flex-col lg:flex-row">
    <PortalNav userName={session.user.name ?? session.user.email ?? "Customer"} managed={Boolean(managed?.managedOperations)} />
    <main className="flex-1 min-w-0 mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">{children}</main>
  </div>;
}
