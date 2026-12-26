ALTER TABLE "BizFlowConnection" ADD COLUMN "billingStateCode" TEXT;
ALTER TABLE "ManagedInvoice" ADD COLUMN "taxDetails" JSONB;
ALTER TABLE "ManagedInvoiceLine" ADD COLUMN "deliveryAddress" TEXT;
CREATE TABLE "ManagedInvoiceSequence" (
  "financialYear" TEXT NOT NULL,
  "lastNumber" INTEGER NOT NULL,
  CONSTRAINT "ManagedInvoiceSequence_pkey" PRIMARY KEY ("financialYear")
);
