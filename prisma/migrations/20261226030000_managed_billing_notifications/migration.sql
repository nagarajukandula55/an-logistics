-- CreateTable
CREATE TABLE "ManagedRate" (
    "customerId" TEXT NOT NULL,
    "stepKg" DOUBLE PRECISION NOT NULL,
    "divisor" INTEGER NOT NULL,
    "pricePerStepPaisa" INTEGER NOT NULL,
    "taxBasisPoints" INTEGER NOT NULL,
    "paymentDays" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ManagedRate_pkey" PRIMARY KEY ("customerId")
);

-- CreateTable
CREATE TABLE "ManagedInvoice" (
    "billTo" JSONB NOT NULL,
    "seller" JSONB NOT NULL,
    "paymentDays" INTEGER NOT NULL,
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "subtotalPaisa" INTEGER NOT NULL,
    "taxPaisa" INTEGER NOT NULL,
    "totalPaisa" INTEGER NOT NULL,
    "dueAt" TIMESTAMP(3),
    "issuedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "paymentRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ManagedInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManagedInvoiceLine" (
    "stepKg" DOUBLE PRECISION NOT NULL,
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "awb" TEXT NOT NULL,
    "chargeableKg" DOUBLE PRECISION NOT NULL,
    "steps" INTEGER NOT NULL,
    "pricePerStepPaisa" INTEGER NOT NULL,
    "taxBasisPoints" INTEGER NOT NULL,
    "amountPaisa" INTEGER NOT NULL,
    "taxPaisa" INTEGER NOT NULL,

    CONSTRAINT "ManagedInvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManagedTelegramLink" (
    "customerId" TEXT NOT NULL,
    "chatId" TEXT,
    "chatTitle" TEXT,
    "pendingHash" TEXT,
    "pendingKind" TEXT,
    "expiresAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ManagedTelegramLink_pkey" PRIMARY KEY ("customerId")
);

-- CreateTable
CREATE TABLE "ManagedNotification" (
    "claimedAt" TIMESTAMP(3),
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "ManagedNotification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ManagedInvoice_number_key" ON "ManagedInvoice"("number");

-- CreateIndex
CREATE INDEX "ManagedInvoice_customerId_createdAt_idx" ON "ManagedInvoice"("customerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ManagedInvoiceLine_shipmentId_key" ON "ManagedInvoiceLine"("shipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "ManagedTelegramLink_chatId_key" ON "ManagedTelegramLink"("chatId");

-- CreateIndex
CREATE UNIQUE INDEX "ManagedTelegramLink_pendingHash_key" ON "ManagedTelegramLink"("pendingHash");

-- CreateIndex
CREATE INDEX "ManagedNotification_status_createdAt_idx" ON "ManagedNotification"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ManagedNotification_eventKey_channel_audience_key" ON "ManagedNotification"("eventKey", "channel", "audience");

-- AddForeignKey
ALTER TABLE "ManagedRate" ADD CONSTRAINT "ManagedRate_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagedInvoice" ADD CONSTRAINT "ManagedInvoice_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagedInvoiceLine" ADD CONSTRAINT "ManagedInvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "ManagedInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagedInvoiceLine" ADD CONSTRAINT "ManagedInvoiceLine_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "ManagedShipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagedTelegramLink" ADD CONSTRAINT "ManagedTelegramLink_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagedNotification" ADD CONSTRAINT "ManagedNotification_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
