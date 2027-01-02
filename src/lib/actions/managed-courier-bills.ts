"use server";

import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { importBytesAsManagedFile } from "@/lib/managed-files";
import { readManagedImport } from "@/lib/managed-import";
import { defaultBillMapping, getManagedCourierBill, readManagedCourierBill, type ManagedCourierBill } from "@/lib/managed-courier-bill";

type Preview = { awb: string; bookedWeight: number | null; billedWeight: number; courierCharge: number; surcharge: number;
  customers: { id: string; name: string; logisticsId: string }[] };
type Result = { ok: boolean; error?: string; message?: string; headers?: string[]; mapping?: Record<string, string>; rows?: Preview[] };
function failure(e: unknown): Result {
  return { ok: false, error: e instanceof Error && !e.name.startsWith("Prisma") ? e.message : "Could not process the courier bill." };
}
function refresh() {
  revalidatePath("/billing/managed-courier-bills");
  revalidatePath("/client-operations");
}
function fileFrom(form: FormData) {
  const file = form.get("file");
  if (!(file instanceof File) || !file.size || file.size > 4 * 1024 * 1024) throw new Error("Choose a CSV or XLSX file up to 4 MB.");
  return file;
}
export async function inspectManagedCourierBill(form: FormData): Promise<Result> {
  await requireOnboardingAdmin();
  try {
    const file = fileFrom(form), rows = readManagedImport(file.name, Buffer.from(await file.arrayBuffer()));
    const headers = Object.keys(rows[0]);
    return { ok: true, headers, mapping: defaultBillMapping(headers) };
  } catch (e) { return failure(e); }
}
export async function importManagedCourierBill(form: FormData): Promise<Result> {
  await requireOnboardingAdmin();
  try {
    const file = fileFrom(form), bytes = await file.arrayBuffer();
    const customerId = String(form.get("customerId") ?? ""), courierId = String(form.get("courierId") ?? "");
    const multi = form.get("multi") === "yes";
    const [customer, courier] = await Promise.all([
      multi ? Promise.resolve(null) : prisma.customer.findFirst({ where: { id: customerId, managedOperations: true, isActive: true } }),
      prisma.courierPartner.findFirst({ where: { id: courierId, status: "ACTIVE" } }),
    ]);
    if ((!multi && !customer) || !courier) throw new Error("Select an active managed customer and courier.");
    const rows = readManagedCourierBill(file.name, Buffer.from(bytes), String(form.get("mapping") ?? ""));
    const shipments = await prisma.managedShipment.findMany({ where: { ...(multi ? {} : { customerId }),
      customer: { managedOperations: true, isActive: true }, awb: { in: rows.map(r => r.awb) } },
      include: { invoiceLine: { select: { id: true } }, customer: { select: { id: true, name: true, logisticsId: true } } } });
    const byAwb = new Map<string, typeof shipments>();
    for (const s of shipments) byAwb.set(s.awb, [...(byAwb.get(s.awb) ?? []), s]);
    let mapping: Record<string, string> = {};
    if (form.get("commit") === "yes" && multi) {
      try { mapping = JSON.parse(String(form.get("customerMap") ?? "{}")); } catch { throw new Error("Invalid customer mapping."); }
      if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) throw new Error("Invalid customer mapping.");
    }
    const matched = new Map<string, typeof shipments[number]>();
    const hash = createHash("sha256").update(Buffer.from(bytes)).update(String(form.get("mapping") ?? "")).digest("hex");
    for (const row of rows) {
      const options = byAwb.get(row.awb) ?? [];
      if (!options.length) throw new Error(`${row.awb} has no matching managed customer.`);
      const s = multi && form.get("commit") === "yes" ? options.find(o => o.customerId === mapping[row.awb]) : options.length === 1 ? options[0] : undefined;
      if (!s && form.get("commit") === "yes") throw new Error(`Confirm the customer mapping for ${row.awb}.`);
      if (!s) continue;
      matched.set(row.awb, s);
      if (s.invoiceLine) throw new Error(`${row.awb} already belongs to an invoice.`);
      const old = getManagedCourierBill(s.billingReview);
      if (old && old.sourceHash === hash) throw new Error(`${row.awb} already has this file imported.`);
    }
    const preview = rows.map(r => ({ awb: r.awb, bookedWeight: matched.get(r.awb)?.weightKg ?? null,
      billedWeight: r.billedWeightKg, courierCharge: r.courierChargePaisa / 100, surcharge: r.surchargePaisa / 100,
      customers: (byAwb.get(r.awb) ?? []).map(s => s.customer) }));
    if (form.get("commit") !== "yes") return { ok: true, rows: preview };
    const source = await importBytesAsManagedFile({ name: `courier-bill-${file.name}`, customerId: multi ? undefined : customerId, category: "OTHER",
      mimeType: file.name.toLowerCase().endsWith(".csv") ? "text/csv" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", bytes });
    await prisma.$transaction(async tx => {
      for (const row of rows) {
        const s = matched.get(row.awb)!;
        const current = await tx.managedShipment.findFirst({ where: { id: s.id, invoiceLine: null } });
        if (!current || JSON.stringify(current.billingReview) !== JSON.stringify(s.billingReview))
          throw new Error(`${row.awb} changed during import. Preview again.`);
        const review = current.billingReview && typeof current.billingReview === "object" && !Array.isArray(current.billingReview) ? current.billingReview : {};
        const bill: ManagedCourierBill = { status: "PENDING", sourceFile: file.name, sourceHash: hash, sourceFileId: source.id,
          courier: courier.name, billedWeightKg: row.billedWeightKg, courierChargePaisa: row.courierChargePaisa,
          surchargePaisa: row.surchargePaisa, billedAt: row.billedAt, note: row.note };
        const changed = await tx.managedShipment.updateMany({ where: { id: s.id, invoiceLine: null },
          data: { billingReview: { ...review, courierBill: bill } as unknown as Prisma.InputJsonObject } });
        if (!changed.count) throw new Error(`${row.awb} was invoiced during import.`);
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120000 });
    refresh(); return { ok: true, message: "Imported for review. No invoices were issued.", rows: preview };
  } catch (e) { return failure(e); }
}
export async function approveManagedCourierBill(_: Result, form: FormData): Promise<Result> {
  await requireOnboardingAdmin();
  try {
    const id = String(form.get("shipmentId") ?? ""), amount = String(form.get("surcharge") ?? ""), note = String(form.get("note") ?? "").trim();
    if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(amount) || !note || note.length > 300 || form.get("confirmed") !== "yes")
      throw new Error("Enter the customer surcharge, a reason and confirm the review.");
    await prisma.$transaction(async tx => {
      const s = await tx.managedShipment.findFirst({ where: { id, invoiceLine: null } });
      const bill = getManagedCourierBill(s?.billingReview);
      if (!s || !bill) throw new Error("Unbilled courier review not found.");
      if (bill.sourceHash !== String(form.get("sourceHash") ?? "")) throw new Error("The imported file changed. Reload before approving.");
      const approvedSurchargePaisa = Math.round(Number(amount) * 100);
      if (approvedSurchargePaisa > bill.surchargePaisa) throw new Error("Pass-through cannot exceed the courier surcharge. Use separate agreed extras for other charges.");
      const review = s.billingReview as Record<string, unknown>;
      await tx.managedShipment.update({ where: { id }, data: { billingReview: { ...review, courierBill: {
        ...bill, status: "APPROVED", approvedSurchargePaisa, approvalNote: note, approvedAt: new Date().toISOString(),
      } } as unknown as Prisma.InputJsonObject } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    refresh(); return { ok: true, message: "Courier bill review approved." };
  } catch (e) { return failure(e); }
}
