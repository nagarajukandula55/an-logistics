-- AlterTable
ALTER TABLE "ManagedInvoiceLine" ADD COLUMN     "pricingNote" TEXT;

-- AlterTable
ALTER TABLE "BizFlowConnection" ADD COLUMN     "mlbZoneOverrides" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "paymentDays" INTEGER,
ADD COLUMN     "taxBasisPoints" INTEGER;

-- AlterTable
ALTER TABLE "BizFlowRequest" ADD COLUMN     "approvedAmountPaisa" INTEGER,
ADD COLUMN     "approvedChargeableKg" DOUBLE PRECISION,
ADD COLUMN     "approvedTaxBasisPoints" INTEGER,
ADD COLUMN     "quoteApprovedAt" TIMESTAMP(3),
ADD COLUMN     "quoteNote" TEXT;
