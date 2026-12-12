CREATE TABLE "IntegrationConfig" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "encryptedJson" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "IntegrationConfig_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "IntegrationConfig_key_key" ON "IntegrationConfig"("key");
