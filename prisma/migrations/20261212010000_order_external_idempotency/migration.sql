ALTER TABLE "Order" ADD COLUMN "externalOrderId" TEXT;

CREATE UNIQUE INDEX "Order_tenantId_externalOrderId_key"
ON "Order"("tenantId", "externalOrderId");
