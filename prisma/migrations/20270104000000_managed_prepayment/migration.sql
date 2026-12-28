ALTER TABLE "Customer" ADD COLUMN "managedBillingCycle" "BillingCycle" NOT NULL DEFAULT 'MONTHLY';
ALTER TABLE "ManagedInvoiceLine" ALTER COLUMN "shipmentId" DROP NOT NULL;
ALTER TABLE "ManagedInvoiceLine" ADD COLUMN "bookingRequestId" TEXT;
CREATE UNIQUE INDEX "ManagedInvoiceLine_bookingRequestId_key" ON "ManagedInvoiceLine"("bookingRequestId");
ALTER TABLE "ManagedInvoiceLine" ADD CONSTRAINT "ManagedInvoiceLine_bookingRequestId_fkey" FOREIGN KEY ("bookingRequestId") REFERENCES "ManagedBookingRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
