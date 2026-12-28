ALTER TABLE "Customer" ADD COLUMN "managedBillingCutoverAt" TIMESTAMP(3);
UPDATE "Customer" c
SET "managedBillingCycle" = 'PER_SHIPMENT', "managedBillingCutoverAt" = CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "BizFlowConnection" b WHERE b."customerId" = c."id");
