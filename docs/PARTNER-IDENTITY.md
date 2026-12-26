# Logistics partner identity

AN Logistics owns the customer and location records. Each customer receives an immutable `ANL0001` style ID. Each saved location receives an ID such as `ANL0001-001`. Numbers expand automatically after 9999 clients or 999 locations. Location codes remain available for carrier spreadsheets. IDs are assigned by PostgreSQL and are never reused after deletion.

## Direct and My Biz Flow onboarding

Use **Managed clients** to create a direct client or enter an external source and reference. The client ID appears on the selected record. Add locations under that record.

My Biz Flow submits business, billing, GST and location details. Logistics creates a pending customer and assigns its ID immediately. If the business already has an ID, the partner may enter it at signup. An administrator must verify ownership and approve the link. Approval preserves the existing Logistics record. The active My Biz Flow page reads billing and location details from Logistics.

After completed onboarding or approval, Logistics emails the primary login ID and a temporary password to the verified contact email. The first sign-in requires a new password. Existing linked accounts keep their password. Additional logins can be invited under **Managed clients → Locations and access** and use their email. The ID alone never authenticates a user. Passwords are not shown in the admin interface.

Configure the verified Resend sender and API key under Integrations or through the server environment. Set `MANAGED_PUBLIC_URL` to the HTTPS Logistics origin to include the login link. Check **Invitations needing attention** for failed or unconfirmed sends. Verify the provider status before sending a replacement, which invalidates the old temporary password.

## Other systems

Configure a unique secret of at least 32 characters per source in the server environment variable `LOGISTICS_PARTNER_KEYS`, for example `{"ERP":"<random-secret>"}`. Never expose these keys to a browser.

`POST /api/integrations/partners/ERP` accepts JSON with `x-partner-integration-key` set to the source secret. Use `partnerRef` for the source's stable reference. Include `businessName`, `contactEmail`, `contactPhone`, `billingEmail`, `billingAddress`, `billingStateCode`, `gstin` (empty for unregistered), and `locations`. Each location needs `code`, `name`, `address`, `city`, `pincode`, `pickupEnabled`, and `deliveryEnabled`; include `state` and contact details where available. Provide at least one pickup and one delivery location. Optional `logisticsId` requests a link to an existing client. The response contains status and the Logistics ID. Repeating a registration returns its existing status without overwriting the record.

An administrator reviews pending registrations under **Managed clients → External partner registrations**. After approval, `GET /api/integrations/partners/ERP?reference=<partnerRef>` returns the linked Logistics ID and current billing and location records. The source key only accesses records registered under that source. Update active records in Logistics.

## Deployment

Apply the Prisma migration before deploying the new application. It backfills customer and location IDs and links one existing customer login per managed client. Test the migration on a copy of the production database first. Configure the My Biz Flow integration and any external source keys separately.
