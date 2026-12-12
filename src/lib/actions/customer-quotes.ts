"use server";
import { checkPublicServiceabilityAction, type CheckServiceabilityState } from "./public-booking";
import { requireCustomerSession } from "@/lib/customer-session";
import { prisma } from "@/lib/prisma";
import { getSellPrice, getSignedCustomerSellPrice } from "@/lib/sell-pricing";
import { determineZone } from "@/lib/zone";
import { calculateVolumetricWeight } from "@/lib/volumetric-weight";
export async function checkCustomerServiceabilityAction(prev: CheckServiceabilityState, fd: FormData): Promise<CheckServiceabilityState> {
    const { customerId, tenantId } = await requireCustomerSession();
    const result = await checkPublicServiceabilityAction(prev, fd);
    if (!result.ok)
        return result;
    const customer = await prisma.customer.findUnique({ where: { id: customerId }, include: { allowedCouriers: true, onboardingApplication: true } });
    const directProposal = await prisma.quotation.findFirst({ where: { customerId, applicationId: null, status: "ACCEPTED" }, select: { id: true } });
    const weight = calculateVolumetricWeight({ actualWeightKg: Number(fd.get("weightKg")), lengthCm: Number(fd.get("lengthCm")) || undefined, widthCm: Number(fd.get("widthCm")) || undefined, heightCm: Number(fd.get("heightCm")) || undefined });
    const zone = determineZone(String(fd.get("pickupPincode")), String(fd.get("deliveryPincode")));
    const signed = await getSignedCustomerSellPrice(customerId, zone, weight.chargeableWeightKg);
    const quotes = await Promise.all((result.quotes ?? [])
        .filter(q => !(customer?.onboardingApplication || directProposal) || customer?.allowedCouriers.some(c => c.courierPartnerId === q.courierPartnerId))
        .map(async (q) => {
            const sell = signed?.hasSignedAgreement
                ? signed.price > 0 ? signed : null
                : await getSellPrice(tenantId, zone, weight.chargeableWeightKg, customerId, null, q.courierPartnerId);
            if (!sell || !customer) return null;\n            const marginAmount = customer.accountType === "RESELLER"\n                ? customer.resellerMarginType === "PERCENT"\n                    ? Math.round(sell.price * (customer.resellerMarginValue / 100) * 100) / 100\n                    : Math.round(customer.resellerMarginValue * 100) / 100\n                : 0;\n            const subtotal = Math.round((sell.price + marginAmount) * 100) / 100;\n            const taxRatePercent = Number.isFinite(customer.taxRatePercent) ? Math.max(0, customer.taxRatePercent) : 18;\n            const taxAmount = Math.round(subtotal * (taxRatePercent / 100) * 100) / 100;\n            return { ...q, rate: sell.price, totalRate: Math.round((subtotal + taxAmount) * 100) / 100, taxAmount };
        }));
    if (quotes.length > 0 && quotes.every((q) => q === null))
        return { ok: false, error: "No agreed rate covers this route and weight. Please contact your account manager." };
    return { ok: true, quotes: quotes.filter((q): q is NonNullable<typeof q> => q !== null) };
}
