# Managed logistics operations

## Scope

The managed-client workflow supports customers without an application-enforced signed agreement. Confirm any commercial or legal requirements separately. DTDC booking and tracking are handled by staff and file imports. No DTDC API integration is included.

## Deployment checklist

1. Back up PostgreSQL and test restoration. Apply the committed Prisma migrations to staging, generate Prisma Client and build the app. Run staging acceptance tests before applying migrations to production. The repository build script runs `prisma migrate deploy`, so check the target database before building.
2. Verify production authentication, HTTPS, internal administrator accounts, customer isolation, backups, document retention and the company profile environment values. The invoice profile has defaults that must be checked against the actual seller registration.
3. Open **Managed clients** as an internal administrator. Create a client or enable an existing active customer. Both paths collect the legal billing name, contact email, optional phone, billing email, address, GST registration and state. Existing values are prefilled for review. Enabling an existing customer exposes this workflow to its existing active portal users.
4. Save at least one pickup and one delivery location per customer. Each location has a unique customer-scoped code and can serve either or both roles. Create a portal login and share the one-time temporary password securely. The customer must change it on first login.
5. Configure a billing rate and billing details for each customer before issuing invoices. Have finance verify the rate, tax treatment, seller details and invoice format.

Internal administrators manage clients, locations, logins, billing and notifications. Internal dispatchers and warehouse staff can manage operational imports, requests and documents. Access covers all managed clients. Portal users see their own customer account across all locations.

## DTDC files

Download the booking and tracking CSV templates from the client page. Upload XLSX or CSV, read the columns, map the source headers to the required fields, validate and confirm. The first worksheet is read. Limits are 4 MB, 1,000 data rows and 40 columns. Paste formulas as values and format AWBs as text to preserve leading zeros.

Bookings require `awb`, `location_code` (pickup), `delivery_location_code`, `recipient_name`, `booking_date`, `weight_kg`, `length_cm`, `breadth_cm` and `height_cm`. `reference` is optional. Create both locations first. The destination comes from the saved delivery address. Existing AWBs with matching locations are skipped. Conflicting locations are rejected.

Enter positive weight in kg and dimensions in cm. Input limits are 1,000 kg and 500 cm per dimension. These are input limits and do not establish DTDC service eligibility. Use separate requests for packages with different measurements. Operations can correct measurements on shipments not yet included in an invoice.

Tracking requires `awb`, `status` and `event_at`. `note` is optional. Import bookings first. Supported statuses are `BOOKED`, `PICKED_UP`, `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERED`, `RTO`, `FAILED` and `CANCELLED`. Common aliases are accepted. Use ISO dates or timestamps with a timezone. Excel serial dates are interpreted as UTC. Duplicate events are skipped, and older events do not replace the latest status. A failed import rolls back the batch.

## Requests and documents

Customers select saved pickup and delivery locations, enter measurements, contacts, packed items, declared value and insurance choice, and confirm the prohibited-goods declaration. Both addresses are captured at request time. Operations reviews the contents, books separately with DTDC, imports the booking with matching location codes and confirms the request using the AWB. Share PDF, PNG or JPEG documents up to 4 MB. Customers can download their own documents from the authenticated portal. Documents are stored in PostgreSQL.

## Billing

Set the customer's billing name, address, GSTIN if applicable, weight increment, volumetric divisor, price per increment, tax percentage and payment terms. The calculation uses the larger of actual kg and length × breadth × height in cm divided by the configured divisor, rounded up to the chosen increment. Tax is rounded per shipment to paise. Rates are flat per customer and do not include lane-specific charges, discounts or surcharges.

Create a draft for an India-time delivery date range. Only delivered shipments with a matching latest status date and no existing invoice line are included. Missing measurements must be corrected first. Review the draft, then issue it. Issued invoices appear in the portal and can be printed or saved as PDF. Record a payment with its reference after receiving it externally. Deleting a draft releases its shipments for billing. Issued invoices cannot be edited or deleted in this workflow. Credit notes, statutory tax reporting, payment collection and accounting synchronization require separate processes. Have finance verify the invoice format and tax treatment before use.

## Telegram and email

Configure the bot token, bot username, webhook secret and operations group chat ID in the existing integration settings or corresponding environment variables. Set the Telegram webhook to the deployed HTTPS endpoint `/api/telegram/webhook` with the matching secret token. The bot must be present in the operations group. Customers can link a personal chat or group from their portal with a one-time link valid for 15 minutes. Generate a new link if it expires. The portal can disconnect the chat.

Set `MANAGED_PUBLIC_URL` to the public HTTPS origin, for example `https://logistics.angroup.in`. Configure Resend and a verified sender for email. Customer messages contain a secure portal link. Telegram commands `/shipments` and `/documents` direct linked chats to the authenticated portal. Documents and shipment details are not posted to Telegram.

Booking requests queue operations email and Telegram alerts. Confirmations, approved My Biz Flow prices, new documents, tracking changes and issued invoices queue customer email and Telegram alerts. A tracking import with changes for multiple shipments queues one summary for the client. Duplicate or older events do not generate a new status alert. Messages link to the authenticated portal. Documents remain behind login.

Set `MANAGED_OPS_EMAIL` for booking-request alerts, or use the existing `AGREEMENTS_NOTIFY_EMAIL` fallback. Set `MY_BIZ_FLOW_PUBLIC_URL` to the HTTPS My Biz Flow origin to link its partners directly to their My Biz Flow service page. Without it, links open the Logistics portal. Messages are queued even when providers are unconfigured. The administrator can authorize a manual batch from the notification queue. Failed or uncertain messages require checking the provider before retrying or marking sent.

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

South pickup pincodes in Andhra Pradesh, Telangana, Karnataka, Kerala, Tamil Nadu and Puducherry use the MLB South schedule. Other known states use geographic North, West or East defaults. These operational defaults must be checked against the carrier schedule. Administrators can override a non-South pincode. Assam and Jammu and Kashmir require confirmation for the Guwahati or Srinagar schedules, and unknown states require manual selection.

The cards use the imported DTDC MLB Reverse schedules and the same selling-rate helper as proposals. The helper applies the existing cost adjustment, multiplier and conservative pickup/book allowance. GST is separate. Express uses flat slabs through 500 g and additional 500 g units. Cargo uses the applicable per-kg band, whole-kg rounding and the schedule minimum. DTDC specifies 5,000 cm³/kg for Air Express and Air Cargo, and 4,750 cm³/kg for Surface. Confirm the destination lane and service for each shipment before approving its quote. Exceptional charges require separate commercial handling.

After a booking is confirmed, approve its MLB quote on the partner page. Invoice drafts for these partners require an approved quote and preserve its amount, tax and source. Changed chargeable weights require reapproval. Payment days come from the partner's billing terms. Existing non-My Biz Flow clients retain their configured billing workflow.

Booking requests require packed item descriptions and quantities, declared value and an explicit insurance choice. Insurance is 2.5% of declared value, rounded to paise. The approved quote includes the premium when selected. The current invoice applies the configured tax rate to freight plus insurance. Finance must verify that tax treatment before issuing invoices. Older unbilled requests require confirmed contents and insurance choice before reapproval.

Each request also records pickup and recipient contact details, preferred pickup date, and optional invoice and e-way bill references. The partner sees an estimated range across available lanes before submission. Operations confirms the actual lane, service and any agreed additional charges. Additional charges require a reason and recorded partner agreement. Tax is calculated on the approved total.

The standard DTDC document template describes fortnightly billing for days 1–15 and 16–month end. Managed invoice drafts use the delivered or RTO status-date range selected by operations. Confirm the agreed cycle before issuing. My Biz Flow RTO requests require reapproval with the partner's agreement to a return charge at forwarding freight. An already invoiced shipment requires separate adjustment handling.

Partners must declare that the package contains no prohibited goods. Operations must record a contents review before confirming the imported booking. Review the current [DTDC service guide](https://www.dtdc.com/support-service-guide/) before booking. A declaration cannot verify the physical contents.

Apply the committed Prisma migrations to the AN Logistics database before enabling the connection. Verify activation, approval, booking, document isolation, billing and disablement with two test partners in staging. The integration refreshes on page load. It does not automatically charge a wallet or create a DTDC booking.

### Partner payments

ANy Pay uses a merchant UPI ID and a signed hosted checkout. In Accounting, select the receiving business, add its bank account under Settings → Bank accounts, then select that bank and save its verified UPI ID under Settings → ANy Pay. The ledger selection does not change the bank linked to the UPI ID. Each business has its own configuration. Multiple businesses can use the same bank only where appropriate for the legal entity and bookkeeping.

Create a Sales API key for the seller business. Set `AN_ACCOUNTING_URL` to the public HTTPS Accounting origin, `AN_ACCOUNTING_API_KEY` to that business's key, and `AN_ACCOUNTING_BUSINESS_ID` to its ID on the Logistics server. The Accounting checkout public origin must match `AN_ACCOUNTING_URL`. Confirm the seller GSTIN matches the Logistics invoice. Do not put the key in a browser.

Issue the logistics invoice, then use Publish to ANy Pay in Managed clients. Enter the verified buyer billing state. Accounting preserves the logistics invoice number and checks the total before creating the checkout. The partner opens the checkout from their My Biz Flow invoice. Accounts verifies the bank credit and records the UPI receipt in Accounting. Logistics checks the recorded status on invoice detail, through the admin sync button, and through the scheduled reconciliation job. Configure GitHub Actions `CRON_SECRET` and `MANAGED_PUBLIC_URL` for the scheduled job. Failed links can be retried using the same invoice number. Once linking starts, reconcile in Accounting before any manual adjustment.

ANy Pay does not automatically verify a bank credit or settle a payment. Customer reports and screenshots do not mark invoices paid. Partial payments and automatic bank reconciliation require separate handling.

### Billing particulars and invoice review

Capture the legal billing name, complete address, billing email, GST registration status, GSTIN when registered and matching GST state code during onboarding. Existing clients can complete missing details in billing settings or during invoice preparation. Rates displayed to partners exclude GST. The configured tax rate is added to approved charges and shown separately on the invoice.

The invoice heading is AN Logistics with the subtitle a unit of AN Group. The registered supplier name, address and GSTIN are read from the selected Accounting business using its API key and business ID. Maintain these details in Accounting. Buyer details come from the My Biz Flow partner application and the linked client record. The application checks the seller GSTIN and state before preparing. Prepare a draft to reserve a financial-year invoice number and confirm the buyer state, place of supply, SAC, delivery addresses and forward-charge treatment. Regular tax invoices are the default. An authorized signatory must sign the issued copy as required.

Set `AN_ACCOUNTING_REVIEWER_IDS` to the comma-separated IDs of designated active internal users. They can open Accounting invoice review from the navigation and record an e-invoice decision and reason for a prepared invoice. If required, obtain the IRN and signed QR from the authorized portal and enter them before issuing. The application checks format and requires an operator to verify the particulars. It does not generate or validate the IRN or QR with the portal. Sign the issued copy as required.

The standard domestic courier starting rate is 18% and the suggested SAC is 996812. Confirm applicability with accounting for each service. For forward-charge supplies, the supplier state and place of supply determine CGST plus SGST/UTGST or IGST. GTA, reverse charge, exports, insurance and other charges may need different treatment. Check the [CBIC rate schedule](https://cbic-gst.gov.in/hindi/gst-goods-services-rates.html), [service classification](https://cbic-gst.gov.in/hindi/pdf/central-tax-rate/Notification11-CGST-Annexure.pdf) and [e-invoice mandate](https://einvoice6.gst.gov.in/content/einvoice-mandate/) before deciding eligibility. Turnover and exemptions matter even for a new business.

The supplied DTDC invoices were reviewed as examples. The format uses our own branding, shipment lines, tax summary, amount in words and payment terms. DTDC branding, signatures and QR codes are not reused.

The format follows the ordinary taxable-service particulars in [CBIC’s invoice rules](https://cbic-gst.gov.in/gst-invoice-rules.html). Reverse charge, exports, special cases such as GTA documentation, and invoices needing multiple SACs require a separate reviewed process. Confirm the freight, insurance and extras tax classification before issue. Accounting checkout currently requires the buyer state and place of supply to match. Voided reservations retain their number and line snapshot. Previously issued invoices are not rewritten automatically.
