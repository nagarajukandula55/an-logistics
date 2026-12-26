import { PrismaClient, TenantType, TenantStatus, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import { DTDC_AGREEMENT_TEMPLATE, DTDC_QUOTATION_TEMPLATE, DTDC_REFERENCE_TERMS } from "@/lib/dtdc-template-presets";

const prisma = new PrismaClient();

// Seeds the two baseline tenants and backfills any existing rows onto the
// internal "angroup" tenant, so single-tenant data created before the
// Tenant model existed doesn't become orphaned/invisible once tenant
// scoping is enforced in the server actions.
async function seedTenantsAndBackfill() {
  const internal = await prisma.tenant.upsert({
    where: { slug: "angroup" },
    update: {},
    create: { slug: "angroup", name: "AN Group", type: TenantType.INTERNAL, status: TenantStatus.ACTIVE },
  });

  await prisma.tenant.upsert({
    where: { slug: "marketplace" },
    update: {},
    create: { slug: "marketplace", name: "Public Marketplace", type: TenantType.MARKETPLACE, status: TenantStatus.ACTIVE },
  });

  const [users, orders, vehicles, drivers, warehouses, customers] = await Promise.all([
    prisma.user.updateMany({ where: { tenantId: null }, data: { tenantId: internal.id } }),
    prisma.order.updateMany({ where: { tenantId: null }, data: { tenantId: internal.id } }),
    prisma.vehicle.updateMany({ where: { tenantId: null }, data: { tenantId: internal.id } }),
    prisma.driver.updateMany({ where: { tenantId: null }, data: { tenantId: internal.id } }),
    prisma.warehouse.updateMany({ where: { tenantId: null }, data: { tenantId: internal.id } }),
    prisma.customer.updateMany({ where: { tenantId: null }, data: { tenantId: internal.id } }),
  ]);

  console.log(
    `Backfilled onto "angroup" tenant — users: ${users.count}, orders: ${orders.count}, vehicles: ${vehicles.count}, drivers: ${drivers.count}, warehouses: ${warehouses.count}, customers: ${customers.count}`
  );
}

async function seedAdmin() {
  const email = process.env.SEED_ADMIN_USERNAME;
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password || password.length < 12) {
    throw new Error("Set SEED_ADMIN_USERNAME and SEED_ADMIN_PASSWORD (at least 12 characters) before seeding.");
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`Admin user ${email} already exists — skipping.`);
    return;
  }

  const internal = await prisma.tenant.findUnique({ where: { slug: "angroup" } });
  const passwordHash = await bcrypt.hash(password, 10);

  await prisma.user.create({
    data: {
      name: "AN Logistics Admin",
      email,
      passwordHash,
      role: UserRole.ADMIN,
      mustChangePassword: true,
      tenantId: internal?.id,
    },
  });

  console.log("Seeded admin user:");
  console.log(`  username: ${email}`);
  console.log("Change the temporary password at first sign-in.");
}

async function seedDemoData() {
  if (process.env.SEED_DEMO_DATA !== "true") return;
  const internal = await prisma.tenant.findUniqueOrThrow({ where: { slug: "angroup" } });
  const marketplace = await prisma.tenant.findUniqueOrThrow({ where: { slug: "marketplace" } });
  const courier = await prisma.courierPartner.findFirst({ where: { name: "DTDC Demo" } }) ?? await prisma.courierPartner.create({ data: { name: "DTDC Demo", legalName: "DTDC Express Limited", contactName: "DTDC Operations", contactPhone: "9999999999", contactEmail: "operations@dtdc.in", status: "ACTIVE", integrationType: "API", commissionType: "PERCENT", commissionValue: 8, priority: 10 } });
  const card = await prisma.rateCard.create({ data: { courierPartnerId: courier.id, name: "DTDC Demo Domestic 2026", effectiveFrom: new Date(), slabs: { create: [{ zone: "LOCAL", minWeightKg: 0, maxWeightKg: 0.5, price: 45 }, { zone: "REGIONAL", minWeightKg: 0, maxWeightKg: 0.5, price: 65 }, { zone: "NATIONAL", minWeightKg: 0, maxWeightKg: 0.5, price: 85 }] } } });
  const customer = await prisma.customer.findFirst({ where: { email: "demo@angroup.in" } }) ?? await prisma.customer.create({ data: { name: "Demo Commerce Brand", billingName: "Demo Commerce Brand", email: "demo@angroup.in", phone: "9876543210", address: "Demo address, Vizianagaram", tenantId: internal.id, kind: "BUSINESS" } });
  await prisma.sellRateCard.create({ data: { customerId: customer.id, tenantId: internal.id, name: "Demo Commerce Negotiated Rates", effectiveFrom: new Date(), minMarginPercent: 20, slabs: { create: [{ zone: "LOCAL", minWeightKg: 0, maxWeightKg: 0.5, price: 65 }, { zone: "REGIONAL", minWeightKg: 0, maxWeightKg: 0.5, price: 95 }, { zone: "NATIONAL", minWeightKg: 0, maxWeightKg: 0.5, price: 125 }] } } });
  console.log(`Seeded demo DTDC cost card ${card.id} and customer ${customer.email}. Marketplace tenant: ${marketplace.id}`);
}

async function seedDtdcReferenceTemplates() {
  const courier = (await prisma.courierPartner.findMany({ orderBy: { createdAt: "asc" } })).find((partner) =>
    partner.name.toLowerCase().includes("dtdc") || partner.legalName?.toLowerCase().includes("dtdc")
  );

  if (!courier) {
    console.log("DTDC reference templates skipped: create the DTDC courier partner first.");
    return;
  }

  await prisma.documentTemplate.upsert({
    where: { name_version_kind_courierPartnerId: { name: "DTDC commercial quotation", version: "2026-09", kind: "QUOTATION", courierPartnerId: courier.id } },
    update: { html: DTDC_QUOTATION_TEMPLATE, isActive: true },
    create: { name: "DTDC commercial quotation", version: "2026-09", kind: "QUOTATION", courierPartnerId: courier.id, html: DTDC_QUOTATION_TEMPLATE },
  });

  await prisma.documentTemplate.upsert({
    where: { name_version_kind_courierPartnerId: { name: "DTDC service agreement", version: "2026-09", kind: "AGREEMENT", courierPartnerId: courier.id } },
    update: { html: DTDC_AGREEMENT_TEMPLATE, isActive: true },
    create: { name: "DTDC service agreement", version: "2026-09", kind: "AGREEMENT", courierPartnerId: courier.id, html: DTDC_AGREEMENT_TEMPLATE },
  });

  console.log(`Seeded DTDC quotation/agreement formats. Terms reference: ${DTDC_REFERENCE_TERMS.length} characters.`);
}

async function main() {
  if (!process.env.SEED_ADMIN_USERNAME || !process.env.SEED_ADMIN_PASSWORD || process.env.SEED_ADMIN_PASSWORD.length < 12) {
    throw new Error("Set SEED_ADMIN_USERNAME and SEED_ADMIN_PASSWORD (at least 12 characters) before seeding.");
  }
  await seedTenantsAndBackfill();
  await seedAdmin();
  await seedDtdcReferenceTemplates();
  await seedDemoData();
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
