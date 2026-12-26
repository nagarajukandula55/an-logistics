"use server";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAccountingReviewer } from "@/lib/accounting-invoice-review";
import type { ManagedState } from "@/lib/actions/managed-operations";

export async function setEInvoiceRequirementAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  const { session } = await requireAccountingReviewer();
  const id = String(form.get("invoiceId") ?? "");
  const required = form.get("required");
  const reason = String(form.get("reason") ?? "").trim();
  if (!id || !["yes", "no"].includes(String(required)) || form.get("verified") !== "yes" || !reason || reason.length > 500)
    return { ok: false, error: "Confirm the decision and provide a reason." };
  try {
    await prisma.$transaction(async tx => {
      const invoice = await tx.managedInvoice.findUnique({ where: { id } });
      if (!invoice || invoice.status !== "REVIEW" || !invoice.taxDetails || typeof invoice.taxDetails !== "object" || Array.isArray(invoice.taxDetails))
        throw new Error("Only prepared invoices can be reviewed.");
      const changed = await tx.managedInvoice.updateMany({ where: { id, status: "REVIEW" }, data: { taxDetails: {
        ...invoice.taxDetails, eInvoice: required === "yes" ? "required" : "not-required",
        eInvoiceDecisionBy: session.user.id, eInvoiceDecisionAt: new Date().toISOString(), eInvoiceDecisionReason: reason,
      } as Prisma.InputJsonValue } });
      if (!changed.count) throw new Error("Invoice was already changed.");
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    revalidatePath("/accounting-invoice-review");
    revalidatePath("/client-operations");
    return { ok: true, message: "Accounting decision saved." };
  } catch (error) {
    return { ok: false, error: error instanceof Error && !error.name.startsWith("Prisma") ? error.message : "Could not save the decision. Try again." };
  }
}
