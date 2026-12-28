ALTER TABLE "ManagedShipmentDocument" ADD COLUMN "driveFileId" TEXT;
ALTER TABLE "ManagedShipmentDocument" ALTER COLUMN "bytes" DROP NOT NULL;
ALTER TABLE "ManagedShipmentDocument" ADD CONSTRAINT "ManagedShipmentDocument_storage_check"
  CHECK ("driveFileId" IS NOT NULL OR "bytes" IS NOT NULL);
