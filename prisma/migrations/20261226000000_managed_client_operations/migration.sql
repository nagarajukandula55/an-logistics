-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "managedOperations" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CustomerLocation" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "pincode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManagedShipment" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "awb" TEXT NOT NULL,
    "reference" TEXT,
    "recipientName" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "bookedAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'BOOKED',
    "statusAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ManagedShipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManagedTrackingEvent" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "eventAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,

    CONSTRAINT "ManagedTrackingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManagedBookingRequest" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "shipmentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ManagedBookingRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManagedShipmentDocument" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ManagedShipmentDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CustomerLocation_customerId_code_key" ON "CustomerLocation"("customerId", "code");

-- CreateIndex
CREATE INDEX "ManagedShipment_customerId_locationId_idx" ON "ManagedShipment"("customerId", "locationId");

-- CreateIndex
CREATE UNIQUE INDEX "ManagedShipment_customerId_awb_key" ON "ManagedShipment"("customerId", "awb");

-- CreateIndex
CREATE UNIQUE INDEX "ManagedTrackingEvent_shipmentId_status_eventAt_key" ON "ManagedTrackingEvent"("shipmentId", "status", "eventAt");

-- CreateIndex
CREATE INDEX "ManagedBookingRequest_customerId_createdAt_idx" ON "ManagedBookingRequest"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "ManagedShipmentDocument_shipmentId_idx" ON "ManagedShipmentDocument"("shipmentId");

-- AddForeignKey
ALTER TABLE "CustomerLocation" ADD CONSTRAINT "CustomerLocation_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagedShipment" ADD CONSTRAINT "ManagedShipment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagedShipment" ADD CONSTRAINT "ManagedShipment_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "CustomerLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagedTrackingEvent" ADD CONSTRAINT "ManagedTrackingEvent_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "ManagedShipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagedBookingRequest" ADD CONSTRAINT "ManagedBookingRequest_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagedBookingRequest" ADD CONSTRAINT "ManagedBookingRequest_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "CustomerLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagedBookingRequest" ADD CONSTRAINT "ManagedBookingRequest_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "ManagedShipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagedShipmentDocument" ADD CONSTRAINT "ManagedShipmentDocument_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "ManagedShipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
