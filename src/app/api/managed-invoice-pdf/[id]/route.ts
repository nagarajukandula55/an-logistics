import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { canManageClientOperations } from "@/lib/managed-roles";
import { downloadFileFromGoogleDrive } from "@/lib/google-drive";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return new Response("Unauthorized", { status: 401 });
  const user = await prisma.user.findUnique({ where: { id: session.user.id }, include: { tenant: true, customer: { include: { onboardingApplication: true } } } });
  if (!user?.isActive || user.mustChangePassword) return new Response("Forbidden", { status: 403 });
  const admin = canManageClientOperations(user.role) && user.tenant?.type === "INTERNAL" && session.user.role === user.role && session.user.tenantId === user.tenantId;
  const customer = user.role === "CUSTOMER" && user.customerId && user.customerId === session.user.customerId && user.customer?.isActive && user.customer.managedOperations && (!user.customer.onboardingApplication || user.customer.onboardingApplication.status === "ACTIVE");
  if (!admin && !customer) return new Response("Forbidden", { status: 403 });
  const { id } = await params;
  const invoice = await prisma.managedInvoice.findFirst({ where: { id, status: { in: ["ISSUED", "PAID"] }, ...(admin ? {} : { customerId: user.customerId! }) },
    select: { number: true, invoicePdfDriveFileId: true } });
  if (!invoice?.invoicePdfDriveFileId) return new Response("Not found", { status: 404 });
  try {
    const file = await downloadFileFromGoogleDrive(invoice.invoicePdfDriveFileId);
    return new Response(file.bytes, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${invoice.number}.pdf"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch { return new Response("Document storage unavailable", { status: 503 }); }
}
