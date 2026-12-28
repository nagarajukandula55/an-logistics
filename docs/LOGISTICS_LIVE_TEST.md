# Logistics live test

## Storage and connections

Configure the Logistics deployment with `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN` and `GOOGLE_DRIVE_FOLDER_ID`. The OAuth account must be able to create and read files in that private folder. The existing Drive integration stores shipment uploads, invoice PDFs and signed invoice QR images. PostgreSQL stores metadata and Drive IDs. No paid storage service is added by this code. The Google account's actual quota and plan must be checked in Google Drive.

After deployment, open Settings → Integrations. Run both migration buttons until they report zero remaining. Each copy is downloaded and hash-verified before its database copy is removed. Older database copies remain readable until migrated. A failed migration leaves the original in place.

Configure the Telegram bot token, username, webhook secret and operations group in the same settings. Set the webhook, check bot and webhook, then send a Telegram test. The Logistics and My Biz Flow bots need separate tokens if each uses its own webhook. Connect the main admin chat and each desired location from either customer portal. Use the generated link within 15 minutes. A group may require bot admin privileges or appropriate privacy settings to receive ordinary messages.

Set `NEXT_PUBLIC_APP_URL` and `MANAGED_PUBLIC_URL` to the public HTTPS Logistics origin. Set `MY_BIZ_FLOW_PUBLIC_URL` to the My Biz Flow origin for partner links. For scheduled notifications, set `MANAGED_NOTIFICATIONS_ENABLED=true` and `CRON_SECRET` on Logistics and configure the matching GitHub Actions variable, secret and `MANAGED_PUBLIC_URL` variable. Verify the scheduled workflow and notification queue. Configure Resend and the operations email for email delivery.

## Billing

1. Verify seller identity, GSTIN, address and bank details in Accounting. Configure the Accounting API and business ID for invoice preparation. Verify buyer billing details and billing email.
2. Import bookings and tracking. Staff review the booking and associate the correct AWB and locations. Correct measurements before billing.
3. For a direct client, save the agreed rate, divisor, weight increment, tax rate and payment terms. Review each shipment's declared value, insurance and agreed extras. The review saves the rate snapshot. A measurement correction requires a new review.
4. For a My Biz Flow partner, approve the MLB service, lane and quote. The approved quote records freight, insurance, extras, tax and chargeable weight. Reapprove if measurements or return status change.
5. Create a draft for the delivery-date period in India time. Review buyer, place of supply, SAC, tax treatment and delivery addresses. Accounting chooses whether an e-invoice is required. Prepare, then issue. If required, enter the IRN and signed QR obtained from the accounting process.
6. Issuing queues an email to the invoice billing email and a Telegram message to the main chat. Scheduled delivery requires the notification configuration above. Staff can also open the issued invoice and use Send invoice for an immediate link or attach a matching PDF saved in Drive. Use Print / Save PDF to prepare that PDF. Clients can view the invoice in the portal and download the saved PDF.
7. Record a verified bank payment or publish and sync ANy Pay after configuring the matching Accounting business and its payment settings. Partner payment references require verification. Check the notification queue and payment status after testing.

## Multiple boxes and freight

Booking requests in both portals require a box count and the packed weight and length, breadth and height in cm for every box. For booking imports, use box_count and boxes_json for multiple boxes. The JSON is an array such as `[{"weightKg":10,"lengthCm":10,"breadthCm":10,"heightCm":10},{"weightKg":1,"lengthCm":50,"breadthCm":40,"heightCm":25}]`. The count must match. Single-box imports may use the existing weight_kg, length_cm, breadth_cm and height_cm columns.

The configured calculation takes the higher of actual and volumetric weight for each box, then sums those weights. Volumetric kg is L × B × H divided by 5,000 for Express/Air or 4,750 for Surface. The example gives 10 + 10 = 20 chargeable kg, with divisor 5,000. The selected MLB service and lane determine the rate and shipment-level slab rounding. Insurance, agreed extras and GST are separate. Confirm the carrier's per-piece versus aggregate calculation and rounding before live billing. Correcting measurements clears the previous billing review and approved partner quote.

## Instant collection

1. In Managed clients, select the client and save Instant per consignment under Billing settings. Resolve existing open requests, unbilled shipments and outstanding invoices before switching modes. Existing accounts default to Monthly.
2. Review the booking contents. For My Biz Flow, approve the service and destination lane on the partner page. For direct clients, save the agreed rate and enter any agreed extras when creating the prepayment draft.
3. Create the prepayment invoice from the booking request. Prepare and issue it under Invoices with the required accounting, tax and e-invoice review. Issuing attempts to publish the invoice to ANy Pay. If publication fails, check Accounting and use the existing publish/sync controls.
4. The client opens the invoice from either portal and pays through ANy Pay. The Logistics portal, My Biz Flow and the scheduled reconciliation job check payment status. Staff can record an independently verified bank payment before ANy Pay publication where applicable.
5. Wait for Payment verified before booking with DTDC. Import the AWB and confirm the request. The same invoice line is linked to the shipment to prevent duplicate billing. Payment verification queues an email and Telegram receipt notification.

Configure the existing Accounting API, business and ANy Pay UPI settings, notification delivery and scheduled reconciliation. Staff still review the quote and issue the invoice. Carrier remeasurement, cancellations, refunds and additional charges require a separate accounting review; automatic adjustments are not implemented.

## My Biz Flow default and online agreements

New My Biz Flow customers start with Instant per consignment. The default migration switches existing linked customers at the migration time. Requests and shipments from before that cutover retain the previous post-delivery billing path. Review old unbilled work before issuing invoices. A later billing-mode change requires outstanding work to be resolved.

For an optional managed-client agreement, open Managed clients, select the customer and use Online agreements. Upload a reviewed PDF with the commercial terms, billing mode and signature tags. Put `{{S:R1}}` at the client signature and `{{S:R2}}` at the optional AN countersignature. Keep tags on one line. Enter authorized signatories and explicitly send via Zoho Sign. The signer receives the Zoho invitation by email. A verified completion is archived in Google Drive and the signed PDF is available in both portals.

Configure `ZOHO_SIGN_CLIENT_ID`, `ZOHO_SIGN_CLIENT_SECRET`, `ZOHO_SIGN_REFRESH_TOKEN`, the matching Zoho account/API domains, and `ZOHO_SIGN_WEBHOOK_SECRET`. In Zoho Sign, open Settings > Developer Settings > Webhooks and select Completed by all for the Logistics HTTPS URL at `/api/webhooks/zoho-sign?secret=<secret>`. Webhooks require an eligible Zoho plan. Keep the URL and secret private. Google Drive credentials and folder access are required. If the webhook was missed, use Check signing status. If an upload timed out, reconcile the matching request ID in Zoho before resuming. If signature fields were not detected, add them to the saved Zoho draft and resume sending. Test both signers and PDF archival in the intended Zoho organization before sending a real agreement.

This optional workflow does not activate accounts, change rates or block bookings until an agreement is signed. Set the required commercial terms in the reviewed PDF and keep the signed schedule with it. The existing signed-rate-card workflow remains separate.

### Embedded client signing

For a new managed agreement, select **Let the client sign inside the Logistics portal**. The client must have an active customer login whose email matches the designated signatory. AN Logistics sends a portal notification email through the configured email service. The client opens **Sign agreement** in the portal. Zoho renders the signing page in an iframe and issues a one-time URL valid for two minutes. Embedded recipients do not receive Zoho signing emails or reminders. An optional AN countersigner still receives the usual Zoho invitation. Existing agreements retain their original signing mode.

Set `NEXT_PUBLIC_APP_URL` to the exact public HTTPS origin of the Logistics deployment. Zoho must allow that origin for embedded signing. After signing, use **Refresh signed status** if the completion webhook has not yet updated the portal. Test with a non-production agreement and verify the signed PDF in Drive. The database migration for `embeddedClient` must be deployed before using this feature.

## Test with one client first

Link a main chat and two location chats. Send a document from Booking requests to each intended destination and verify the AWB, status and destination caption. Test `/track AWB` and `/documents AWB` from a location chat against another location's AWB. Send a text reply and check the Operations → Telegram inbox. Test a draft and issued invoice with known charges and GST, then verify the billing email, main chat, optional PDF download and payment reconciliation.
