CREATE TABLE "ManagedTelegramMessage" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "telegramMessageId" TEXT,
    "direction" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "deliveryStatus" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ManagedTelegramMessage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ManagedTelegramMessage_chatId_telegramMessageId_key" ON "ManagedTelegramMessage"("chatId", "telegramMessageId");
CREATE INDEX "ManagedTelegramMessage_customerId_createdAt_idx" ON "ManagedTelegramMessage"("customerId", "createdAt");
ALTER TABLE "ManagedTelegramMessage" ADD CONSTRAINT "ManagedTelegramMessage_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
