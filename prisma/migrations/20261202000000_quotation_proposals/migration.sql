ALTER TABLE "Quotation" ADD COLUMN "tatSnapshot" JSONB;

CREATE TABLE "QuotationEmailEvent" (
    "id" TEXT NOT NULL,
    "quotationId" TEXT NOT NULL,
    "triggerType" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "QuotationEmailEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "QuotationEmailEvent_quotationId_sentAt_idx" ON "QuotationEmailEvent"("quotationId", "sentAt");
ALTER TABLE "QuotationEmailEvent" ADD CONSTRAINT "QuotationEmailEvent_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "Quotation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
