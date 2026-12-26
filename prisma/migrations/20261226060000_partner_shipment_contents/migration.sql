ALTER TABLE "ManagedBookingRequest" ADD COLUMN "packedItems" JSONB,
  ADD COLUMN "declaredValuePaisa" INTEGER, ADD COLUMN "insuranceRequired" BOOLEAN,
  ADD COLUMN "insurancePremiumPaisa" INTEGER;
ALTER TABLE "BizFlowRequest" ADD COLUMN "approvedInsurancePaisa" INTEGER;
ALTER TABLE "ManagedInvoiceLine" ADD COLUMN "insurancePaisa" INTEGER;
ALTER TABLE "CustomerLocation" ADD COLUMN "state" TEXT;
ALTER TABLE "ManagedBookingRequest" ADD COLUMN "restrictedGoodsClear" BOOLEAN;
ALTER TABLE "BizFlowRequest" ADD COLUMN "approvedDivisor" INTEGER;
ALTER TABLE "ManagedBookingRequest" ADD COLUMN "goodsReviewedAt" TIMESTAMP(3);
ALTER TABLE "ManagedBookingRequest" ADD COLUMN "bookingMeta" JSONB;
ALTER TABLE "ManagedInvoiceLine" ADD COLUMN "extrasPaisa" INTEGER;
ALTER TABLE "BizFlowRequest" ADD COLUMN "approvedExtrasPaisa" INTEGER;
ALTER TABLE "BizFlowRequest" ADD COLUMN "approvedRtoPaisa" INTEGER;
