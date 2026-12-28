CREATE TABLE "ManagedAgreement" (
  "id" TEXT NOT NULL, "customerId" TEXT NOT NULL, "title" TEXT NOT NULL,
  "status" "AgreementStatus" NOT NULL DEFAULT 'DRAFT',
  "signerName" TEXT NOT NULL, "signerEmail" TEXT NOT NULL,
  "countersignName" TEXT, "countersignEmail" TEXT,
  "sourceDriveId" TEXT NOT NULL, "signedDriveId" TEXT, "externalEnvelopeId" TEXT,
  "sentAt" TIMESTAMP(3), "signedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ManagedAgreement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ManagedAgreement_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ManagedAgreement_externalEnvelopeId_key" ON "ManagedAgreement"("externalEnvelopeId");
CREATE INDEX "ManagedAgreement_customerId_createdAt_idx" ON "ManagedAgreement"("customerId", "createdAt");
