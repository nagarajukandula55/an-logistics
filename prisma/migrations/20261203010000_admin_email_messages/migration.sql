CREATE TABLE "AdminEmailMessage" (
    "id" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "recipientName" TEXT NOT NULL,
    "sender" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AdminEmailMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AdminEmailMessage_createdAt_idx" ON "AdminEmailMessage"("createdAt");
CREATE INDEX "AdminEmailMessage_recipient_createdAt_idx" ON "AdminEmailMessage"("recipient", "createdAt");

ALTER TABLE "Agreement" ADD COLUMN "sourceQuotationId" TEXT;
CREATE INDEX "Agreement_sourceQuotationId_idx" ON "Agreement"("sourceQuotationId");
ALTER TABLE "Agreement" ADD CONSTRAINT "Agreement_sourceQuotationId_fkey" FOREIGN KEY ("sourceQuotationId") REFERENCES "Quotation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "SellRateCard" ADD COLUMN "sourceQuotationId" TEXT;
CREATE INDEX "SellRateCard_sourceQuotationId_idx" ON "SellRateCard"("sourceQuotationId");
ALTER TABLE "SellRateCard" ADD CONSTRAINT "SellRateCard_sourceQuotationId_fkey" FOREIGN KEY ("sourceQuotationId") REFERENCES "Quotation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
