CREATE TABLE "ManagedLocationTelegramLink" (
    "locationId" TEXT NOT NULL,
    "chatId" TEXT,
    "chatTitle" TEXT,
    "pendingHash" TEXT,
    "pendingKind" TEXT,
    "expiresAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ManagedLocationTelegramLink_pkey" PRIMARY KEY ("locationId")
);
CREATE UNIQUE INDEX "ManagedLocationTelegramLink_chatId_key" ON "ManagedLocationTelegramLink"("chatId");
CREATE UNIQUE INDEX "ManagedLocationTelegramLink_pendingHash_key" ON "ManagedLocationTelegramLink"("pendingHash");
ALTER TABLE "ManagedLocationTelegramLink" ADD CONSTRAINT "ManagedLocationTelegramLink_locationId_fkey"
    FOREIGN KEY ("locationId") REFERENCES "CustomerLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ManagedNotification" ADD COLUMN "telegramLocationId" TEXT;
