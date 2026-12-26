-- AlterTable
ALTER TABLE "CustomerLocation" ADD COLUMN     "contactName" TEXT,
ADD COLUMN     "contactPhone" TEXT,
ADD COLUMN     "deliveryEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pickupEnabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "ManagedShipment" ADD COLUMN     "deliveryLocationId" TEXT,
ADD COLUMN     "deliverySnapshot" JSONB,
ADD COLUMN     "pickupSnapshot" JSONB;

-- AlterTable
ALTER TABLE "ManagedBookingRequest" ADD COLUMN     "deliveryLocationId" TEXT,
ADD COLUMN     "deliverySnapshot" JSONB,
ADD COLUMN     "pickupSnapshot" JSONB;

-- AddForeignKey
ALTER TABLE "ManagedShipment" ADD CONSTRAINT "ManagedShipment_deliveryLocationId_fkey" FOREIGN KEY ("deliveryLocationId") REFERENCES "CustomerLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagedBookingRequest" ADD CONSTRAINT "ManagedBookingRequest_deliveryLocationId_fkey" FOREIGN KEY ("deliveryLocationId") REFERENCES "CustomerLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
