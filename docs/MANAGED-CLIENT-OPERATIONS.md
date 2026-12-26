# Managed logistics operations

## Scope

The managed-client workflow supports customers without an application-enforced signed agreement. Confirm any commercial or legal requirements separately. DTDC booking and tracking are handled by staff and file imports. No DTDC API integration is included.

## Deployment checklist

1. Back up PostgreSQL and test restoration. Apply the committed Prisma migrations to staging, generate Prisma Client and build the app. Run staging acceptance tests before applying migrations to production. The repository build script runs `prisma migrate deploy`, so check the target database before building.
2. Verify production authentication, HTTPS, internal administrator accounts, customer isolation, backups, document retention and the company profile environment values. The invoice profile has defaults that must be checked against the actual seller registration.
3. Open **Managed clients** as an internal administrator. Create a client or enable an existing active customer. Enabling an existing customer exposes this workflow to its existing active portal users.
4. Save at least one pickup and one delivery location per customer. Each location has a unique customer-scoped code and can serve either or both roles. Create a portal login and share the one-time temporary password securely. The customer must change it on first login.
5. Configure a billing rate and billing details for each customer before issuing invoices. Have finance verify the rate, tax treatment, seller details and invoice format.

Internal administrators manage clients, locations, logins, billing and notifications. Internal dispatchers and warehouse staff can manage operational imports, requests and documents. Access covers all managed clients. Portal users see their own customer account across all locations.

## DTDC files

Download the booking and tracking CSV templates from the client page. Upload XLSX or CSV, read the columns, map the source headers to the required fields, validate and confirm. The first worksheet is read. Limits are 4 MB, 1,000 data rows and 40 columns. Paste formulas as values and format AWBs as text to preserve leading zeros.

Bookings require `awb`, `location_code` (pickup), `delivery_location_code`, `recipient_name`, `booking_date`, `weight_kg`, `length_cm`, `breadth_cm` and `height_cm`. `reference` is optional. Create both locations first. The destination comes from the saved delivery address. Existing AWBs with matching locations are skipped. Conflicting locations are rejected.

Enter positive weight in kg and dimensions in cm. Input limits are 1,000 kg and 500 cm per dimension. These are input limits and do not establish DTDC service eligibility. Use separate requests for packages with different measurements. Operations can correct measurements on shipments not yet included in an invoice.

Tracking requires `awb`, `status` and `event_at`. `note` is optional. Import bookings first. Supported statuses are `BOOKED`, `PICKED_UP`, `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERED`, `RTO`, `FAILED` and `CANCELLED`. Common aliases are accepted. Use ISO dates or timestamps with a timezone. Excel serial dates are interpreted as UTC. Duplicate events are skipped, and older events do not replace the latest status. A failed import rolls back the batch.

## Requests and documents

Customers select saved pickup and delivery locations, enter measurements and send shipment details from the portal. Both addresses are captured at request time. Operations books separately with DTDC, imports the booking with matching location codes and confirms the request using the AWB. Share PDF, PNG or JPEG documents up to 4 MB. Customers can download their own documents from the authenticated portal. Documents are stored in PostgreSQL.

## Billing

Set the customer's billing name, address, GSTIN if applicable, weight increment, volumetric divisor, price per increment, tax percentage and payment terms. The calculation uses the larger of actual kg and length × breadth × height in cm divided by the configured divisor, rounded up to the chosen increment. Tax is rounded per shipment to paise. Rates are flat per customer and do not include lane-specific charges, discounts or surcharges.

Create a draft for an India-time delivery date range. Only delivered shipments with a matching latest status date and no existing invoice line are included. Missing measurements must be corrected first. Review the draft, then issue it. Issued invoices appear in the portal and can be printed or saved as PDF. Record a payment with its reference after receiving it externally. Deleting a draft releases its shipments for billing. Issued invoices cannot be edited or deleted in this workflow. Credit notes, statutory tax reporting, payment collection and accounting synchronization require separate processes. Have finance verify the invoice format and tax treatment before use.

## Telegram and email

Configure the bot token, bot username, webhook secret and operations group chat ID in the existing integration settings or corresponding environment variables. Set the Telegram webhook to the deployed HTTPS endpoint `/api/telegram/webhook` with the matching secret token. The bot must be present in the operations group. Customers can link a personal chat or group from their portal with a one-time link valid for 15 minutes. Generate a new link if it expires. The portal can disconnect the chat.

Set `MANAGED_PUBLIC_URL` to the public HTTPS origin, for example `https://logistics.angroup.in`. Configure Resend and a verified sender for email. Customer messages contain a secure portal link. Telegram commands `/shipments` and `/documents` direct linked chats to the authenticated portal. Documents and shipment details are not posted to Telegram.

Booking requests queue an operations Telegram alert. Confirmations, new documents, tracking changes and issued invoices queue customer email and Telegram alerts. Messages are queued even when providers are unconfigured. The administrator can authorize a manual batch from the notification queue. Failed or uncertain messages require checking the provider before retrying or marking sent.

For automatic dispatch set `MANAGED_NOTIFICATIONS_ENABLED=true` and `CRON_SECRET` on the server. Set GitHub Actions repository variables `MANAGED_NOTIFICATIONS_ENABLED=true` and `MANAGED_PUBLIC_URL` to the same public origin, and set the matching `CRON_SECRET` repository secret. The scheduled workflow calls the protected endpoint every 15 minutes. Verify the workflow and provider delivery in staging first. Avoid enabling both a separate scheduler and the GitHub job unless intended.

## Acceptance before real uploads

- Test two customer accounts and confirm neither can see the other's shipments, documents or invoices.
- Import real, sanitized DTDC booking and tracking samples in staging, including a duplicate and an invalid row.
- Run a request through confirmation, document download and tracking update.
- Check a draft against a manually calculated invoice, issue it, and record a test payment.
- Link a test Telegram chat, verify webhook authentication, and verify email and Telegram delivery with the intended test recipients.
- Confirm migration backups, production credentials, sender verification, scheduler execution and operational ownership before enabling automatic notifications.

## My Biz Flow partner service

The optional My Biz Flow connection uses a server-to-server key. It does not connect to DTDC. Each My Biz Flow partner requests activation from Settings → Integrations → AN Logistics. AN Logistics administrators review requests under My Biz Flow partners, set the agreed tax and payment terms, and approve or disable access.

Configure a random secret of at least 32 characters in AN Logistics as `MY_BIZ_FLOW_INTEGRATION_KEY` and the same value in My Biz Flow as `AN_LOGISTICS_INTEGRATION_KEY`. Set My Biz Flow's `AN_LOGISTICS_URL` to the HTTPS origin of the AN Logistics deployment. Store secrets in the hosting environment, never in source control or browser code. Use separate staging and production deployments and keys.

The partner provides legal business name, contact email and phone, billing address, optional GSTIN, and at least one pickup and one delivery location with code, name, address, city and pincode. Location contacts are optional. For each booking, select saved locations, enter weight in kg, length, breadth and height in cm, and describe the shipment. AN operations books with the carrier and imports the AWB, confirms the request and shares documents. The partner sees booking status, tracking, documents, agreed terms and issued invoice summaries.

South pickup pincodes in Andhra Pradesh, Telangana, Karnataka, Kerala, Tamil Nadu and Puducherry use the MLB South schedule. The same selling cards are shown to each qualifying partner. Other pickup pincodes require an administrator to confirm the correct MLB origin zone. State-based suggestions are starting points only. Check the carrier schedule for special locations.

The cards use the imported DTDC MLB Reverse schedules and the same selling-rate helper as proposals. The helper applies the existing cost adjustment, multiplier and conservative pickup/book allowance. GST is separate. Express uses flat slabs through 500 g and additional 500 g units. Cargo uses the applicable per-kg band, whole-kg rounding and the schedule minimum. The volumetric divisor is 5,000 cm³/kg. Confirm the destination lane and service for each shipment before approving its quote. Exceptional charges require separate commercial handling.

After a booking is confirmed, approve its MLB quote on the partner page. Invoice drafts for these partners require an approved quote and preserve its amount, tax and source. Changed chargeable weights require reapproval. Payment days come from the partner's billing terms. Existing non-My Biz Flow clients retain their configured billing workflow.

Apply the committed Prisma migrations to the AN Logistics database before enabling the connection. Verify activation, approval, booking, document isolation, billing and disablement with two test partners in staging. The integration refreshes on page load. It does not automatically charge a wallet or create a DTDC booking.
