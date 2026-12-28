export function isInstantRequest(customer: { managedBillingCycle: string; managedBillingCutoverAt: Date | null }, createdAt: Date) {
  return customer.managedBillingCycle === "PER_SHIPMENT" &&
    (!customer.managedBillingCutoverAt || createdAt >= customer.managedBillingCutoverAt);
}
