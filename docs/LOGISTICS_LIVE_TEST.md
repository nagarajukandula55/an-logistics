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

## Test with one client first

Link a main chat and two location chats. Send a document from Booking requests to each intended destination and verify the AWB, status and destination caption. Test `/track AWB` and `/documents AWB` from a location chat against another location's AWB. Send a text reply and check the Operations → Telegram inbox. Test a draft and issued invoice with known charges and GST, then verify the billing email, main chat, optional PDF download and payment reconciliation.
