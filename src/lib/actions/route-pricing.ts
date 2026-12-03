"use server";

import { z } from "zod";
import { requireTenantSession } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { pincodeSchema } from "@/lib/validation";
import { calculateVolumetricWeight } from "@/lib/volumetric-weight";
import { findServiceableBranches } from "@/lib/courier-queries";
import { priorityCost, priorityPickupCost } from "@/lib/walkin-source-rate";
import { getPincodeCoverage, hasDeliveryCoverage } from "@/lib/pincode-coverage";

const inputSchema = z.object({
  pickupPincode: pincodeSchema,
  deliveryPincode: pincodeSchema,
  shipmentType: z.enum(["DOC", "NON_DOC"]),
  lane: z.enum(["AUTO_SAFE", "LOCAL", "REGION", "ZONE", "METRO", "ROI_A", "ROI_B", "SPECIAL_DESTINATION"]),
  weightKg: z.coerce.number().positive().max(1000),
  lengthCm: z.coerce.number().positive().max(500).optional(),
  widthCm: z.coerce.number().positive().max(500).optional(),
  heightCm: z.coerce.number().positive().max(500).optional(),
  discountPercent: z.coerce.number().min(0).max(100),
  additionalCharge: z.coerce.number().nonnegative().max(100000).default(0),
  dtdcPickup: z.enum(["YES", "NO"]).default("YES"),
  taxPercent: z.coerce.number().min(0).max(100).default(18),
}).superRefine((data, context) => {
  if (data.shipmentType === "NON_DOC") {
    for (const field of ["lengthCm", "widthCm", "heightCm"] as const) {
      if (data[field] == null) context.addIssue({ code: "custom", path: [field], message: "Enter all three dimensions for non-document material" });
    }
  }
});

export type RoutePrice = {
  courierName: string;
  source: string;
  lane: string;
  standardPrice: number;
  discountedPrice: number | null;
  additionalCharge: number;
  taxAmount: number | null;
  customerTotal: number | null;
  courierCost: number | null;
  maximumSafeDiscountPercent: number | null;
  reason: string | null;
};

export async function calculateRoutePricingAction(formData: FormData): Promise<{ lane: string; chargeableWeightKg: number; prices: RoutePrice[]; notice: string; endMileTatDays: number | null }> {
  const { session, isStaff } = await requireTenantSession();
  const isAdmin = isStaff && session.user.role === "ADMIN";
  if (!isStaff || !["ADMIN", "STAFF", "COLLABORATOR"].includes(session.user.role)) throw new Error("Internal access required");
  const values = Object.fromEntries(formData);
  for (const field of ["lengthCm", "widthCm", "heightCm"]) if (values[field] === "") delete values[field];
  const input = inputSchema.parse(values);
  if (!isAdmin && input.discountPercent > 0) throw new Error("Only an administrator can approve a walk-in discount");

  // Documents use their actual weight. Material needs dimensions and the
  // existing domestic volumetric rule before the source band's weight steps.
  const chargeableWeightKg = input.shipmentType === "DOC" ? input.weightKg : calculateVolumetricWeight({
    actualWeightKg: input.weightKg, lengthCm: input.lengthCm, widthCm: input.widthCm, heightCm: input.heightCm,
  }).chargeableWeightKg;

  const assigned = !isAdmin ? new Set((await prisma.userCourierAssignment.findMany({ where: { userId: session.user.id }, select: { courierPartnerId: true } })).map(a => a.courierPartnerId)) : null;
  const branches = await findServiceableBranches(input.deliveryPincode);
  const destination = getPincodeCoverage(input.deliveryPincode);
  const origin = getPincodeCoverage(input.pickupPincode);
  const endMileTatDays = hasDeliveryCoverage(destination) ? destination?.endMileTatDays ?? null : null;
  const noPrice = (notice: string) => ({ lane: input.lane, chargeableWeightKg, prices: [] as RoutePrice[], notice, endMileTatDays });
  if (!hasDeliveryCoverage(destination) && !branches.length) return noPrice("The destination is not marked deliverable in the current coverage data. Confirm with the courier before quoting.");
  const allowed = new Set(branches.filter(branch => !assigned || assigned.has(branch.courierPartnerId)).map(branch => branch.courierPartnerId));
  const matrix = await prisma.courierCostRateMatrix.findFirst({
    where: { ...(assigned ? { courierPartnerId: { in: [...assigned] } } : {}), courierPartner: { name: { contains: "DTDC", mode: "insensitive" }, status: "ACTIVE" }, matrixType: "MLB_REVERSE", customerSegment: input.shipmentType === "DOC" ? "DOX" : "NON_DOX", serviceCode: "PRIORITY", isActive: true, effectiveFrom: { lte: new Date() }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date() } }] },
    orderBy: { effectiveFrom: "desc" },
    include: { courierPartner: { select: { name: true } }, rows: { where: { isActive: true } } },
  });
  if (!matrix) return noPrice("No active DTDC Priority source rate is available for this shipment type or login.");

  const lanes = input.lane === "AUTO_SAFE" ? [...new Set(matrix.rows.map(row => row.lane))] : [input.lane];
  const candidates = lanes.map(lane => ({ lane, cost: priorityCost(matrix.rows, input.shipmentType, lane, chargeableWeightKg) }))
    .filter((item): item is { lane: string; cost: number } => item.cost != null);
  if (!candidates.length) return noPrice("The imported Priority schedule has no applicable weight band for this shipment. Confirm the rate with the courier.");
  // Without a source-provided pincode-to-lane mapping, quote the highest
  // applicable source lane by default. A chosen lane remains visible in the
  // result and must be confirmed before a final sale.
  const selected = candidates.sort((a, b) => b.cost - a.cost)[0];
  // The MLB +55% source-cost uplift is the agreed FSC allowance.
  const pickupCharge = input.dtdcPickup === "YES"
    ? priorityPickupCost(chargeableWeightKg, matrix.pickupChargePerKg, matrix.pickupMinimumCharge) : 0;
  const courierCost = Math.round((selected.cost + pickupCharge + (matrix.bookCost ?? 0)) * 100) / 100;
  const standardPrice = Math.ceil(courierCost * 2 * 100) / 100; // adjusted cost already carries the FSC allowance and pickup
  const floor = courierCost;
  const maximumSafeDiscountPercent = Math.max(0, Math.floor((1 - floor / standardPrice) * 10000) / 100);
  const requested = Math.round(standardPrice * (1 - input.discountPercent / 100) * 100) / 100;
  const reason = requested < floor ? "Requested discount is below the known source cost, fuel and pickup charges." : null;
  const discountedPrice = reason ? null : requested;
  const subtotal = discountedPrice == null ? null : Math.round((discountedPrice + input.additionalCharge) * 100) / 100;
  const taxAmount = subtotal == null ? null : Math.round(subtotal * input.taxPercent) / 100;
  const branchConfirmed = allowed.has(matrix.courierPartnerId);
  const notice = branchConfirmed
    ? "Indicative rate from the imported schedule. Confirm the destination lane and all additional charges before collection."
    : "Indicative source-rate estimate only: the destination appears in the coverage file, but a serviceable DTDC branch is not mapped in this portal. Confirm pickup, destination serviceability and lane before promising this price.";
  const pickupNotice = !origin || !/pickup service available/i.test(origin.pickupStatus) ? " Origin pickup has not been confirmed." : "";
  return { lane: input.lane, chargeableWeightKg, notice: notice + pickupNotice, endMileTatDays, prices: [{
    courierName: matrix.courierPartner.name,
    source: `${matrix.name} · ${matrix.sourceFile || "imported workbook"}`,
    lane: selected.lane,
    standardPrice, discountedPrice, additionalCharge: input.additionalCharge, taxAmount,
    customerTotal: subtotal == null || taxAmount == null ? null : Math.round((subtotal + taxAmount) * 100) / 100,
    courierCost: isAdmin ? courierCost : null,
    maximumSafeDiscountPercent: isAdmin ? maximumSafeDiscountPercent : null,
    reason,
  }] };
}
