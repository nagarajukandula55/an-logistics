import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { requireManagedOperations } from "@/lib/managed-access";
import { downloadFileFromGoogleDrive } from "@/lib/google-drive";
export const dynamic = "force-dynamic";
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  let customerId: string | undefined;
  if (session.user.role === "CUSTOMER") {
    const { requireCustomerSession } = await import("@/lib/customer-session");
    customerId = (await requireCustomerSession()).customerId;
  } else {
    try { await requireManagedOperations(); } catch { return new Response("Forbidden", { status: 403 }); }
  }
  const a = await prisma.managedAgreement.findFirst({ where: { id, status: "SIGNED", ...(customerId ? { customerId } : {}) } });
  if (!a?.signedDriveId) return new Response("Not found", { status: 404 });
  try {
    const file = await downloadFileFromGoogleDrive(a.signedDriveId);
    return new Response(file.bytes, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="agreement-${a.id}.pdf"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  } catch { return new Response("Document unavailable", { status: 503 }); }
}
