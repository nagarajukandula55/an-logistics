CREATE SEQUENCE "Customer_logistics_id_seq" AS bigint MINVALUE 1 MAXVALUE 99999999 NO CYCLE;
CREATE FUNCTION next_logistics_client_id() RETURNS text LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  n := nextval('"Customer_logistics_id_seq"');
  RETURN 'ANL' || lpad(n::text, greatest(4, length(n::text)), '0');
END $$;
ALTER TABLE "Customer" ADD COLUMN "logisticsId" TEXT NOT NULL DEFAULT next_logistics_client_id(),
  ADD COLUMN "sourceSystem" TEXT NOT NULL DEFAULT 'DIRECT', ADD COLUMN "sourceReference" TEXT;
ALTER SEQUENCE "Customer_logistics_id_seq" OWNED BY "Customer"."logisticsId";
CREATE UNIQUE INDEX "Customer_logisticsId_key" ON "Customer"("logisticsId");
CREATE FUNCTION protect_logistics_client_id() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."logisticsId" IS DISTINCT FROM OLD."logisticsId" THEN RAISE EXCEPTION 'Client identity cannot be changed'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Customer_protect_identity" BEFORE UPDATE OF "logisticsId" ON "Customer"
  FOR EACH ROW EXECUTE FUNCTION protect_logistics_client_id();
ALTER TABLE "User" ADD COLUMN "portalLoginId" TEXT;
ALTER TABLE "User" ADD COLUMN "portalInviteStatus" TEXT, ADD COLUMN "portalInviteSentAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "User_portalLoginId_key" ON "User"("portalLoginId");
WITH primary_users AS (
  SELECT DISTINCT ON (u."customerId") u.id, c."logisticsId" FROM "User" u JOIN "Customer" c ON c.id = u."customerId"
  WHERE u.role = 'CUSTOMER' AND u."isActive"
  ORDER BY u."customerId", u."isBusinessOwner" DESC, u."createdAt", u.id
) UPDATE "User" u SET "portalLoginId" = p."logisticsId" FROM primary_users p WHERE u.id = p.id;
CREATE UNIQUE INDEX "Customer_sourceSystem_sourceReference_key" ON "Customer"("sourceSystem", "sourceReference");
ALTER TABLE "Customer" ADD COLUMN "nextLocationNumber" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomerLocation" ADD COLUMN "locationId" TEXT;
WITH ranked AS (
  SELECT l.id, c."logisticsId", row_number() OVER (PARTITION BY l."customerId" ORDER BY l."createdAt", l.id) AS n
  FROM "CustomerLocation" l JOIN "Customer" c ON c.id = l."customerId"
) UPDATE "CustomerLocation" l SET "locationId" = r."logisticsId" || '-' || lpad(r.n::text, greatest(3, length(r.n::text)), '0')
  FROM ranked r WHERE l.id = r.id;
UPDATE "Customer" c SET "nextLocationNumber" = x.n FROM
  (SELECT "customerId", count(*)::integer AS n FROM "CustomerLocation" GROUP BY "customerId") x WHERE c.id = x."customerId";
ALTER TABLE "CustomerLocation" ALTER COLUMN "locationId" SET NOT NULL, ALTER COLUMN "locationId" SET DEFAULT '';
CREATE UNIQUE INDEX "CustomerLocation_locationId_key" ON "CustomerLocation"("locationId");
CREATE FUNCTION assign_logistics_location_id() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE client_id TEXT; serial INTEGER;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."customerId" <> OLD."customerId" OR NEW."locationId" <> OLD."locationId" THEN
      RAISE EXCEPTION 'Location identity cannot be changed';
    END IF;
    RETURN NEW;
  END IF;
  UPDATE "Customer" SET "nextLocationNumber" = "nextLocationNumber" + 1 WHERE id = NEW."customerId"
    RETURNING "logisticsId", "nextLocationNumber" INTO client_id, serial;
  IF client_id IS NULL OR serial > 999999 THEN RAISE EXCEPTION 'Invalid client or location sequence exhausted'; END IF;
  NEW."locationId" := client_id || '-' || lpad(serial::text, greatest(3, length(serial::text)), '0');
  RETURN NEW;
END $$;
CREATE TRIGGER "CustomerLocation_assign_identity" BEFORE INSERT OR UPDATE ON "CustomerLocation"
  FOR EACH ROW EXECUTE FUNCTION assign_logistics_location_id();
ALTER TABLE "BizFlowConnection" ADD COLUMN "requestedLogisticsId" TEXT;
ALTER TABLE "BizFlowConnection" ADD COLUMN "billingEmail" TEXT;
UPDATE "BizFlowConnection" SET "billingEmail" = "contactEmail";
UPDATE "Customer" c SET "sourceSystem" = 'MY_BIZ_FLOW', "sourceReference" = b."partnerRef"
  FROM "BizFlowConnection" b WHERE b."customerId" = c.id;
INSERT INTO "Customer" (id, name, "billingName", email, phone, "billingEmail", "billingAddress", "billingState", gstin,
  kind, "isActive", "managedOperations", "sourceSystem", "sourceReference", "createdAt", "updatedAt")
SELECT 'legacy-biz-' || md5(b."partnerRef"), b."businessName", b."businessName", b."contactEmail", b."contactPhone",
  b."contactEmail", b."billingAddress", NULL, b.gstin, 'BUSINESS', false, false, 'MY_BIZ_FLOW', b."partnerRef", b."createdAt", now()
FROM "BizFlowConnection" b WHERE b.status = 'PENDING' AND b."customerId" IS NULL;
UPDATE "BizFlowConnection" b SET "customerId" = c.id FROM "Customer" c
  WHERE b.status = 'PENDING' AND b."customerId" IS NULL AND c."sourceSystem" = 'MY_BIZ_FLOW' AND c."sourceReference" = b."partnerRef";
CREATE TABLE "ExternalPartnerRegistration" (
  id TEXT PRIMARY KEY, "sourceSystem" TEXT NOT NULL, "externalReference" TEXT NOT NULL,
  "requestedLogisticsId" TEXT, "customerId" TEXT REFERENCES "Customer"(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'PENDING', "submittedData" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "ExternalPartnerRegistration_sourceSystem_externalReference_key" ON "ExternalPartnerRegistration"("sourceSystem", "externalReference");
CREATE INDEX "ExternalPartnerRegistration_customerId_idx" ON "ExternalPartnerRegistration"("customerId");
