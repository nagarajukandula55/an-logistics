ALTER TABLE "ManagedInvoice" ADD COLUMN "accountingInvoiceId" TEXT,
ADD COLUMN "accountingCheckoutUrl" TEXT, ADD COLUMN "accountingSyncStarted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "accountingCheckedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "ManagedInvoice_accountingInvoiceId_key" ON "ManagedInvoice"("accountingInvoiceId");
