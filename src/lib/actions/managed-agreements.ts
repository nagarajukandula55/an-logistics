"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { storeShipmentDocument } from "@/lib/managed-document-storage";
import { completeManagedAgreement, reconcileManagedAgreement, sendManagedAgreement } from "@/lib/managed-agreements";
import type { ManagedState } from "@/lib/actions/managed-operations";

const email = z.string().trim().email().max(254);
function refresh() { revalidatePath("/client-operations"); revalidatePath("/portal/managed"); }
function failure(e: unknown): ManagedState {
  return { ok: false, error: e instanceof Error && !e.name.startsWith("Prisma") ? e.message : "Agreement operation failed." };
}
export async function createManagedAgreementAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const d = z.object({ customerId: z.string().min(1), title: z.string().trim().min(1).max(160),
      signerName: z.string().trim().min(1).max(100), signerEmail: email,
      countersignName: z.string().trim().max(100), countersignEmail: z.string().trim().max(254) }).parse(Object.fromEntries(form));
    if (form.get("reviewed") !== "yes") throw new Error("Confirm the document and signatories have been reviewed.");
    if (!!d.countersignName !== !!d.countersignEmail) throw new Error("Enter both countersigner name and email.");
    if (d.countersignEmail) email.parse(d.countersignEmail);
    const customer = await prisma.customer.findFirst({ where: { id: d.customerId, managedOperations: true, isActive: true } });
    if (!customer) throw new Error("Managed client not found.");
    const embeddedClient = form.get("embeddedClient") === "yes";
    if (embeddedClient && !await prisma.user.findFirst({ where: { customerId: d.customerId, role: "CUSTOMER", isActive: true,
      email: { equals: d.signerEmail, mode: "insensitive" } }, select: { id: true } })) {
      throw new Error("Embedded signing requires an active client portal user with the signatory email.");
    }
    const file = form.get("file");
    if (!(file instanceof File) || !file.size || file.size > 4 * 1024 * 1024) throw new Error("Upload a reviewed PDF up to 4 MB.");
    const bytes = await file.arrayBuffer();
    if (Buffer.from(bytes).subarray(0, 5).toString() !== "%PDF-") throw new Error("Upload a valid PDF.");
    const sourceDriveId = await storeShipmentDocument(`managed-agreement-${d.customerId}-draft.pdf`, "application/pdf", bytes);
    await prisma.managedAgreement.create({ data: { ...d, embeddedClient, countersignName: d.countersignName || null,
      countersignEmail: d.countersignEmail || null, sourceDriveId } });
    refresh(); return { ok: true, message: "Agreement draft saved." };
  } catch (e) { return failure(e); }
}
export async function manageManagedAgreementAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const id = z.string().min(1).parse(form.get("id"));
    const op = z.enum(["SEND", "RECONCILE", "CHECK"]).parse(form.get("operation"));
    if (op === "SEND") {
      if (form.get("confirm") !== "yes") throw new Error("Confirm sending to the listed signatories.");
      const notice = await sendManagedAgreement(id);
      if (notice) { refresh(); return { ok: true, message: notice }; }
    } else if (op === "RECONCILE") await reconcileManagedAgreement(id, String(form.get("envelope") || "").trim());
    else await completeManagedAgreement(id);
    refresh(); return { ok: true, message: op === "SEND" ? "Agreement sent for online signing." : "Agreement status updated." };
  } catch (e) { refresh(); return failure(e); }
}
