ALTER TABLE "ManagedInvoice" ADD COLUMN "paymentClaimRef" TEXT,
  ADD COLUMN "paymentClaimMethod" TEXT, ADD COLUMN "paymentClaimAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "ManagedInvoice_paymentClaimRef_key" ON "ManagedInvoice"("paymentClaimRef");
