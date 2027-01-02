"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireTenantSession } from "@/lib/tenant";
import {
  CommissionType,
  CourierAgreementStatus,
  CourierIntegrationType,
  CourierPartnerStatus,
  OrderAssignmentMethod,
  OrderFulfillmentType,
  OrderStatus,
} from "@prisma/client";
import { getCourierProvider } from "@/lib/courier-providers/registry";
import { determineZone } from "@/lib/zone";
import { findServiceableBranches, computePlatformFee, getEffectiveCommission } from "@/lib/courier-queries";
import { getSellPrice, getSignedCustomerSellPrice, hasSignedCustomerRateAgreement, isBelowMarginFloor } from "@/lib/sell-pricing";
import { pincodeSchema } from "@/lib/validation";
import { encryptApiKey } from "@/lib/crypto";
import { debitWalletForOrder } from "@/lib/wallet";

export type ActionState = { ok: boolean; error?: string };

// CourierPartner/branch/rate-card data is a shared routable-provider pool,
// not tenant-scoped (see Tenant model doc comment in schema.prisma) — any
// authenticated staff user can manage it. Only Order lookups within this
// file need tenant scoping.
async function requireSession() {
  const { session, isStaff } = await requireTenantSession();
  return { session, isStaff };
}

async function requireCourierOperator() {
  const context = await requireSession();
  if (!context.isStaff) throw new Error("Internal courier access required.");
  return context;
}

async function requireCourierCostManager() {
  const context = await requireSession();
  if (!context.isStaff) throw new Error("Internal access required.");
  if (context.session.user.role === "ADMIN") return context;
  const user = await prisma.user.findUnique({ where: { id: context.session.user.id }, select: { canManageCourierCosts: true } });
  if (!user?.canManageCourierCosts) throw new Error("You do not have permission to manage courier cost cards");
  return context;
}

// ---------- Courier partner ----------

const createCourierPartnerSchema = z.object({
  name: z.string().min(1, "Name is required"),
  legalName: z.string().optional(),
  contactName: z.string().min(1, "Contact name is required"),
  contactPhone: z.string().min(1, "Contact phone is required"),
  contactEmail: z.string().email().optional().or(z.literal("")),
  integrationType: z.nativeEnum(CourierIntegrationType).default(CourierIntegrationType.MANUAL),
  commissionType: z.nativeEnum(CommissionType).default(CommissionType.PERCENT),
  commissionValue: z.coerce.number().nonnegative("Commission value must be 0 or more"),
  notes: z.string().optional(),
});

export async function createCourierPartnerAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireCourierOperator();

  const parsed = createCourierPartnerSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const data = parsed.data;

  const partner = await prisma.courierPartner.create({
    data: {
      name: data.name,
      legalName: data.legalName || null,
      contactName: data.contactName,
      contactPhone: data.contactPhone,
      contactEmail: data.contactEmail || null,
      integrationType: data.integrationType,
      commissionType: data.commissionType,
      commissionValue: data.commissionValue,
      notes: data.notes || null,
    },
  });

  revalidatePath("/couriers");
  redirect(`/couriers/${partner.id}`);
}

const updateStatusSchema = z.object({
  courierPartnerId: z.string().min(1),
  status: z.nativeEnum(CourierPartnerStatus),
});

export async function updateCourierPartnerStatusAction(formData: FormData) {
  await requireCourierOperator();

  const parsed = updateStatusSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }
  const { courierPartnerId, status } = parsed.data;

  await prisma.courierPartner.update({
    where: { id: courierPartnerId },
    data: { status },
  });

  revalidatePath(`/couriers/${courierPartnerId}`);
  revalidatePath("/couriers");
}

// ---------- Branch ----------

const createBranchSchema = z.object({
  courierPartnerId: z.string().min(1),
  name: z.string().min(1, "Branch name is required"),
  address: z.string().min(1, "Address is required"),
  city: z.string().min(1, "City is required"),
  contactPhone: z.string().min(1, "Contact phone is required"),
});

export async function createCourierBranchAction(formData: FormData) {
  await requireCourierOperator();

  const parsed = createBranchSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }
  const { courierPartnerId, ...rest } = parsed.data;

  await prisma.courierBranch.create({
    data: { courierPartnerId, ...rest },
  });

  revalidatePath(`/couriers/${courierPartnerId}`);
}

const branchActiveSchema = z.object({
  branchId: z.string().min(1),
  courierPartnerId: z.string().min(1),
  // z.coerce.boolean() would coerce the string "false" to true (non-empty
  // string), so compare explicitly instead of coercing.
  isActive: z.string().transform((v) => v === "true"),
});

export async function setCourierBranchActiveAction(formData: FormData) {
  await requireCourierOperator();
  const parsed = branchActiveSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }
  const { branchId, courierPartnerId, isActive } = parsed.data;

  await prisma.courierBranch.update({ where: { id: branchId }, data: { isActive } });
  revalidatePath(`/couriers/${courierPartnerId}`);
}

// ---------- Service area ----------

const createServiceAreaSchema = z.object({
  courierBranchId: z.string().min(1),
  courierPartnerId: z.string().min(1),
  pincode: pincodeSchema,
  city: z.string().optional(),
});

export async function createServiceAreaAction(formData: FormData) {
  await requireCourierOperator();

  const parsed = createServiceAreaSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }
  const { courierBranchId, courierPartnerId, pincode, city } = parsed.data;

  await prisma.serviceArea.create({
    data: { courierBranchId, pincode, city: city || null },
  });

  revalidatePath(`/couriers/${courierPartnerId}`);
}

// ---------- Agreement ----------

const agreementSchema = z.object({
  courierPartnerId: z.string().min(1),
  effectiveFrom: z.string().min(1, "Effective-from date is required"),
  effectiveTo: z.string().optional(),
  commissionType: z.nativeEnum(CommissionType),
  commissionValue: z.coerce.number().nonnegative(),
  documentUrl: z.string().optional(),
  status: z.nativeEnum(CourierAgreementStatus).default(CourierAgreementStatus.DRAFT),
});

export async function createOrUpdateAgreementAction(formData: FormData) {
  await requireCourierOperator();

  const parsed = agreementSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }
  const data = parsed.data;

  await prisma.$transaction(async (tx) => {
    // Only one agreement per partner should be ACTIVE at a time — creating
    // a new active agreement supersedes (expires) any prior active one.
    if (data.status === CourierAgreementStatus.ACTIVE) {
      await tx.courierAgreement.updateMany({
        where: { courierPartnerId: data.courierPartnerId, status: CourierAgreementStatus.ACTIVE },
        data: { status: CourierAgreementStatus.EXPIRED },
      });
    }

    await tx.courierAgreement.create({
      data: {
        courierPartnerId: data.courierPartnerId,
        effectiveFrom: new Date(data.effectiveFrom),
        effectiveTo: data.effectiveTo ? new Date(data.effectiveTo) : null,
        commissionType: data.commissionType,
        commissionValue: data.commissionValue,
        documentUrl: data.documentUrl || null,
        status: data.status,
      },
    });
  });

  revalidatePath(`/couriers/${data.courierPartnerId}`);
}

// ---------- API config ----------

const apiConfigSchema = z.object({
  courierPartnerId: z.string().min(1),
  provider: z.string().min(1, "Provider name is required"),
  baseUrl: z.string().optional(),
  apiKeyEncrypted: z.string().optional(),
  // DTDC authenticates with a static API key plus a customer_code that must
  // accompany most request bodies — when provider is DTDC these are
  // combined into the encrypted JSON blob stored in apiKeyEncrypted instead
  // (see dtdc-provider.ts).
  dtdcApiKey: z.string().optional(),
  dtdcCustomerCode: z.string().optional(),
  dtdcHubCode: z.string().optional(),
  dtdcServiceTypeId: z.string().optional(),
  clearApiKey: z.coerce.boolean().default(false),
  webhookUrl: z.string().optional(),
  isActive: z.coerce.boolean().default(false),
});

// Returns { error } instead of throwing for any expected/validation-type
// failure. Next.js redacts the message of anything *thrown* from a Server
// Action once the app is built for production — the client only ever sees
// a generic "Minified React error #441" digest, no matter how friendly the
// original throw new Error(...) text was (dev mode shows the real message,
// which is why this class of bug is easy to miss locally). Returning a
// plain serializable result instead means the real message reaches the
// admin in both dev and prod. Genuinely unexpected failures (e.g. the
// prisma call itself failing) still propagate as a thrown error — those
// are Next.js/ops/database problems, not something the form should try to
// explain to the user anyway.
export async function createOrUpdateApiConfigAction(
  formData: FormData
): Promise<{ error: string } | { error?: undefined }> {
  const context = await requireCourierOperator();
  if (context.session.user.role !== "ADMIN") throw new Error("Internal administrator access required to change courier credentials.");

  const parsed = apiConfigSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const data = parsed.data;

  // A blank key field means "leave the stored key untouched" — the form
  // never pre-fills the key input with the stored (encrypted) value, so a
  // non-empty submission always means the admin actually typed a new key.
  // The explicit "clear" checkbox is the only way to wipe a stored key.
  const isDtdc = data.provider.toUpperCase() === "DTDC";
  const rawSecret =
    isDtdc && data.dtdcApiKey && data.dtdcCustomerCode && data.dtdcHubCode
      ? JSON.stringify({ apiKey: data.dtdcApiKey, customerCode: data.dtdcCustomerCode, hubCode: data.dtdcHubCode, serviceTypeId: data.dtdcServiceTypeId })
      : data.apiKeyEncrypted;

  let newEncryptedKey: string | undefined;
  try {
    newEncryptedKey = rawSecret ? encryptApiKey(rawSecret) : undefined;
  } catch (err) {
    console.error("Failed to encrypt courier API key:", err);
    return { error: "Could not save the API key — encryption is not configured correctly. Contact an administrator." };
  }
  const shouldClearKey = data.clearApiKey && !data.apiKeyEncrypted;

  await prisma.courierApiConfig.upsert({
    where: { courierPartnerId: data.courierPartnerId },
    create: {
      courierPartnerId: data.courierPartnerId,
      provider: data.provider,
      baseUrl: data.baseUrl || null,
      apiKeyEncrypted: newEncryptedKey ?? null,
      webhookUrl: data.webhookUrl || null,
      isActive: data.isActive,
    },
    update: {
      provider: data.provider,
      baseUrl: data.baseUrl || null,
      ...(shouldClearKey
        ? { apiKeyEncrypted: null }
        : newEncryptedKey !== undefined
          ? { apiKeyEncrypted: newEncryptedKey }
          : {}),
      webhookUrl: data.webhookUrl || null,
      isActive: data.isActive,
    },
  });

  revalidatePath(`/couriers/${data.courierPartnerId}`);
  return {};
}

// ---------- Routing / dispatch ----------

/**
 * Finds courier branches that service a given pincode, restricted to
 * ACTIVE partners with ACTIVE (isActive) branches. Used to offer
 * courier-partner options alongside self-fleet dispatch on an order.
 */

const assignCourierSchema = z.object({
  orderId: z.string().min(1),
  courierBranchId: z.string().min(1, "Select a courier branch"),
  // Which specific option within the provider was picked (e.g. one of
  // Shiprocket's bundled couriers) — optional since MANUAL partners only
  // ever have one option and don't need to disambiguate.
  providerCourierId: z.string().optional(),
});

/**
 * Assigns an order to a courier partner branch: sets fulfillmentType to
 * COURIER_PARTNER, links courierPartnerId/courierBranchId, moves status to
 * ASSIGNED, records assignmentMethod=MANUAL, writes an OrderStatusEvent,
 * and computes platformFeeAmount from the partner's commission settings
 * against codAmount (left null when there is no COD amount to compute against).
 */
export async function assignOrderToCourierAction(formData: FormData) {
  const { session, isStaff } = await requireSession();

  const parsed = assignCourierSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }
  const { orderId, courierBranchId, providerCourierId } = parsed.data;

  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || (!isStaff && order.tenantId !== session.user.tenantId)) throw new Error("Order not found");
  if (order.status !== OrderStatus.CREATED || order.driverId || order.courierPartnerId) throw new Error("Only an unassigned, created order can be dispatched.");

  const branch = await prisma.courierBranch.findUnique({
    where: { id: courierBranchId },
    include: { courierPartner: true },
  });
  if (!branch) throw new Error("Courier branch not found");
  if (!branch.isActive || branch.courierPartner.status !== CourierPartnerStatus.ACTIVE) {
    throw new Error("Courier branch is not currently active");
  }

  const partner = branch.courierPartner;
  const commercialCustomer = order.customerId ? await prisma.customer.findUnique({ where: { id: order.customerId }, select: { onboardingApplication: { select: { id: true } }, allowedCouriers: { select: { courierPartnerId: true } } } }) : null;
  const directProposal = order.customerId ? await prisma.quotation.findFirst({ where: { customerId: order.customerId, applicationId: null, status: "ACCEPTED" }, select: { id: true } }) : null;
  if ((commercialCustomer?.onboardingApplication || directProposal) && !commercialCustomer?.allowedCouriers.some(c => c.courierPartnerId === partner.id)) throw new Error("This courier is not allocated to the customer.");
  if (session.user.role === "STAFF" || session.user.role === "COLLABORATOR") {
    const allowed = await prisma.userCourierAssignment.findUnique({ where: { userId_courierPartnerId: { userId: session.user.id, courierPartnerId: partner.id } }, select: { userId: true } });
    if (!allowed) throw new Error("This courier is not assigned to your account");
  }

  // Confirm serviceability through the pluggable provider adapter rather
  // than querying ServiceArea directly, so MANUAL vs. future API partners
  // go through one code path.
  if (order.deliveryPincode) {
    const provider = await getCourierProvider(partner);
    const serviceability = await provider.checkServiceability(partner, order.deliveryPincode);
    if (!serviceability.serviceable) {
      throw new Error("Courier branch does not service the delivery pincode");
    }
  }

  // Prefer the partner's currently-ACTIVE agreement's commission terms over
  // the partner's own defaults, per real onboarding/agreement lifecycle.
  const commission = await getEffectiveCommission(partner.id, partner);

  // Platform fee is computed against codAmount as a stand-in for real order
  // value — there is no separate declared-value field yet. If codAmount is
  // null we deliberately leave the fee null rather than fabricate a number;
  // real order-value modeling is a planned next-phase gap (see README).
  const platformFeeAmount = computePlatformFee(commission, order.codAmount);

  // A signed customer's agreement is the billing authority. Never preserve a
  // manually entered amount or fall through to a staff/default card for that
  // customer. If the agreed card has no matching slab, leave the order
  // unassigned and make operations fix the rate card first.
  let chargedAmount = order.chargedAmount;
  const chargeableWeight = (order.shipmentDetails as { chargeableWeightKg?: number } | null)?.chargeableWeightKg ?? order.weightKg;
  const rawShipmentType = (order.shipmentDetails as { shipmentType?: string } | null)?.shipmentType;
  const shipmentType = rawShipmentType === "DOC" || rawShipmentType === "NON_DOC" ? rawShipmentType : null;
  const signedAgreement = await hasSignedCustomerRateAgreement(order.customerId);
  if (directProposal && !signedAgreement) throw new Error("A current signed rate agreement is required before dispatching this customer's shipment.");
  if (signedAgreement && (!order.pickupPincode || !order.deliveryPincode || !chargeableWeight)) throw new Error("A signed agreement requires both pincodes and a chargeable weight before dispatch.");
  const signedRate = order.pickupPincode && order.deliveryPincode && chargeableWeight
    ? await getSignedCustomerSellPrice(order.customerId, determineZone(order.pickupPincode, order.deliveryPincode), chargeableWeight, shipmentType)
    : null;
  if (signedRate?.hasSignedAgreement) {
    if (signedRate.price <= 0) throw new Error("The signed rate card has no matching zone and weight slab for this shipment");
    chargedAmount = signedRate.price;
  } else if (chargedAmount == null && order.pickupPincode && order.deliveryPincode) {
    const zone = determineZone(order.pickupPincode, order.deliveryPincode);
    const sell = await getSellPrice(order.tenantId, zone, chargeableWeight ?? 0, order.customerId, session.user.role, partner.id, shipmentType);
    chargedAmount = sell?.price ?? null;
  }
  if (chargedAmount == null || chargedAmount <= 0) {
    throw new Error("Set an active customer sell rate for this zone and weight before assigning a courier.");
  }

  // Invoice tax must follow the exact price frozen on the dispatched order.
  const customerTax = chargedAmount != null ? await prisma.customer.findUnique({ where: { id: order.customerId }, select: { taxRatePercent: true } }) : null;
  const taxRate = customerTax && Number.isFinite(customerTax.taxRatePercent) ? Math.max(0, customerTax.taxRatePercent) : 18;
  const taxAmount = chargedAmount == null ? null : Math.round(chargedAmount * taxRate) / 100;
  const totalChargedAmount = chargedAmount == null || taxAmount == null ? null : Math.round((chargedAmount + taxAmount) * 100) / 100;

  await prisma.$transaction(async (tx) => {
    // Wallet is debited here — the moment the order actually ships to a
    // courier — not at order creation. Throws (aborting the transaction,
    // so the order stays unassigned) if the Customer's balance can't cover
    // it; see lib/wallet.ts.
    if (chargedAmount != null) {
      await debitWalletForOrder(tx, order.customerId, orderId, chargedAmount);
    }

    await tx.order.update({
      where: { id: orderId, status: OrderStatus.CREATED, driverId: null, courierPartnerId: null },
      data: {
        fulfillmentType: OrderFulfillmentType.COURIER_PARTNER,
        courierPartnerId: partner.id,
        courierBranchId: branch.id,
        selectedProviderCourierId: providerCourierId || null,
        assignmentMethod: OrderAssignmentMethod.MANUAL,
        bookingState: partner.integrationType === CourierIntegrationType.MANUAL ? "MANUAL_REVIEW" : null,
        platformFeeAmount,
        chargedAmount,
        taxAmount,
        totalChargedAmount,
        status: OrderStatus.ASSIGNED,
        statusEvents: {
          create: {
            status: OrderStatus.ASSIGNED,
            note: `Routed to courier partner ${partner.name} (${branch.name})`,
          },
        },
      },
    });
  });

  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/orders");
  revalidatePath("/dispatch");
}

// ---------- Quote comparison ----------

export type CourierQuoteOption = {
  price: number;
  etaDays?: number;
  providerCourierId?: string;
  label?: string;
  platformFee: number | null;
  netCourierPayout: number | null;
  // What we'd charge for this order (from SellRateCard, distinct from
  // `price` = what this courier charges us) and the margin that leaves
  // against this specific option — same sellPrice across all options/
  // providers for one order, repeated per-option so the UI can show
  // per-option margin without a second lookup.
  sellPrice: number | null;
  margin: number | null;
  belowMarginFloor: boolean;
};

// One entry per connected provider (Shiprocket, a directly-onboarded DTDC,
// Bluedart, ...) servicing the delivery pincode — each with every bookable
// option that provider offers, so the dispatch UI can show a tab per
// provider and let staff compare options within it, rather than flattening
// everything (and Shiprocket's own bundled couriers) into one undifferentiated list.
export type ProviderQuoteGroup = {
  partnerId: string;
  partnerName: string;
  branchId: string;
  branchName: string;
  zone: string;
  options: CourierQuoteOption[];
};

/**
 * Builds a live quote comparison for an order, grouped by connected
 * provider (one group per ACTIVE courier partner with a branch servicing
 * the delivery pincode). A provider with no usable quote (no active rate
 * card / no matching slab / API error) is still returned, with an empty
 * options list, so its tab exists and explains itself rather than
 * silently vanishing.
 */
export async function getProviderQuotesForOrder(orderId: string): Promise<ProviderQuoteGroup[]> {
  const { session, isStaff } = await requireSession();
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || (!isStaff && order.tenantId !== session.user.tenantId)) throw new Error("Order not found");
  if (!order.deliveryPincode) return [];

  let branches = await findServiceableBranches(order.deliveryPincode);
  if (session.user.role === "STAFF" || session.user.role === "COLLABORATOR") {
    const assignments = await prisma.userCourierAssignment.findMany({ where: { userId: session.user.id }, select: { courierPartnerId: true } });
    const allowed = new Set(assignments.map((a) => a.courierPartnerId));
    branches = branches.filter((branch) => allowed.has(branch.courierPartnerId));
  }
  if (order.customerId) {
    const customer = await prisma.customer.findUnique({ where: { id: order.customerId }, select: { onboardingApplication: { select: { id: true } }, allowedCouriers: { select: { courierPartnerId: true } } } });
    const direct = await prisma.quotation.findFirst({ where: { customerId: order.customerId, applicationId: null, status: "ACCEPTED" }, select: { id: true } });
    if (customer?.onboardingApplication || direct) {
      const allowed = new Set(customer?.allowedCouriers.map(c => c.courierPartnerId) ?? []);
      branches = branches.filter(branch => allowed.has(branch.courierPartnerId));
    }
  }
  const weightKg = order.weightKg ?? 0;
  const zone = determineZone(order.pickupPincode ?? "", order.deliveryPincode);
  const rawShipmentType = (order.shipmentDetails as { shipmentType?: string } | null)?.shipmentType;
  const shipmentType = rawShipmentType === "DOC" || rawShipmentType === "NON_DOC" ? rawShipmentType : null;
  // One sell-price lookup per order (not per provider/option) — what we'd
  // charge doesn't depend on which courier ends up fulfilling it.
  return Promise.all(
    branches.map(async (branch) => {
      const partner = branch.courierPartner;
      const chargeableWeight = (order.shipmentDetails as { chargeableWeightKg?: number } | null)?.chargeableWeightKg ?? weightKg;
      const agreed = await getSignedCustomerSellPrice(order.customerId, zone, chargeableWeight, shipmentType);
      const sell = agreed?.hasSignedAgreement ? agreed.price > 0 ? agreed : null : await getSellPrice(order.tenantId, zone, chargeableWeight, order.customerId, session.user.role, partner.id, shipmentType);
      const provider = await getCourierProvider(partner);
      const commission = await getEffectiveCommission(partner.id, partner);

      let rawOptions: { price: number; etaDays?: number; providerCourierId?: string; label?: string }[] = [];
      try {
        rawOptions = provider.getQuotes
          ? await provider.getQuotes(partner, {
              pickupPincode: order.pickupPincode ?? "",
              deliveryPincode: order.deliveryPincode!,
              weightKg,
            })
          : [];
        if (!provider.getQuotes) {
          const quote = await provider.getQuote(partner, {
            pickupPincode: order.pickupPincode ?? "",
            deliveryPincode: order.deliveryPincode!,
            weightKg,
          });
          if (quote) rawOptions = [quote];
        }
      } catch {
        // API integration not yet implemented, or provider lookup failed —
        // this provider's tab just shows no options, rather than failing
        // the whole comparison.
        rawOptions = [];
      }

      const options: CourierQuoteOption[] = rawOptions.map((o) => {
        const platformFee = computePlatformFee(commission, o.price);
        const netCourierPayout = platformFee != null ? Math.round((o.price - platformFee) * 100) / 100 : null;
        const margin = sell ? Math.round((sell.price - o.price) * 100) / 100 : null;
        return {
          ...o,
          platformFee,
          netCourierPayout,
          sellPrice: sell?.price ?? null,
          margin,
          belowMarginFloor: sell ? isBelowMarginFloor(sell.price, o.price, sell.minMarginPercent) : false,
        };
      });

      return {
        partnerId: partner.id,
        partnerName: partner.name,
        branchId: branch.id,
        branchName: branch.name,
        zone,
        options,
      };
    })
  );
}

// ---------- Rate cards ----------

const createRateCardSlabSchema = z.object({
  zone: z.string().min(1),
  minWeightKg: z.coerce.number().nonnegative(),
  maxWeightKg: z.coerce.number().positive(),
  price: z.coerce.number().nonnegative(),
});

const createRateCardSchema = z.object({
  courierPartnerId: z.string().min(1),
  name: z.string().min(1, "Rate card name is required"),
  effectiveFrom: z.string().min(1, "Effective-from date is required"),
  slabs: z.array(createRateCardSlabSchema).min(1, "Add at least one slab"),
});

/**
 * Creates a new rate card for a partner from a JSON-encoded payload
 * (slabs are a variable-length list, not flat form fields). Mirrors
 * createOrUpdateAgreementAction's supersede pattern: a new rate card
 * auto-deactivates the partner's prior active one.
 */
export async function createRateCardAction(formData: FormData) {
  await requireCourierCostManager();

  let slabs: unknown;
  try {
    slabs = JSON.parse(String(formData.get("slabsJson") ?? "[]"));
  } catch {
    throw new Error("Invalid slab data");
  }

  const parsed = createRateCardSchema.safeParse({
    courierPartnerId: formData.get("courierPartnerId"),
    name: formData.get("name"),
    effectiveFrom: formData.get("effectiveFrom"),
    slabs,
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }
  const data = parsed.data;

  await prisma.$transaction(async (tx) => {
    await tx.rateCard.updateMany({
      where: { courierPartnerId: data.courierPartnerId, isActive: true },
      data: { isActive: false },
    });

    await tx.rateCard.create({
      data: {
        courierPartnerId: data.courierPartnerId,
        name: data.name,
        effectiveFrom: new Date(data.effectiveFrom),
        isActive: true,
        slabs: {
          create: data.slabs.map((s) => ({
            zone: s.zone,
            minWeightKg: s.minWeightKg,
            maxWeightKg: s.maxWeightKg,
            price: s.price,
          })),
        },
      },
    });
  });

  revalidatePath(`/couriers/${data.courierPartnerId}`);
}
