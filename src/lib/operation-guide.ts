export type GuideSection = { id: string; title: string; group: string; href?: string; audience: "ALL_STAFF" | "ADMIN" | "OPERATIONS" | "CUSTOMER"; steps: string[] };

export const operationGuide: GuideSection[] = [
  { id: "home", title: "Home and navigation", group: "Getting started", href: "/dashboard", audience: "ALL_STAFF", steps: [
    "Use Home to review the operational overview. Open the relevant section from the sidebar or mobile navigation dropdown.",
    "Use the search and filters on list pages to narrow results. Apply filters where shown and use the page controls to move through results.",
    "Your role determines which actions are available. Ask an administrator if a required action is missing."
  ] },
  { id: "onboarding", title: "Review partner applications", group: "Customers", href: "/onboarding", audience: "ADMIN", steps: [
    "Open Partner applications and review the submitted business, contact and document details.",
    "Resolve missing information before approving. Check agreements and billing details before enabling operations.",
    "Use Client accounts for existing tenant accounts and Managed clients for the managed shipping workflow."
  ] },
  { id: "managed", title: "Set up a managed client", group: "Customers", href: "/client-operations", audience: "OPERATIONS", steps: [
    "Select the client. Confirm the legal billing name, address, billing email, state and GSTIN where applicable.",
    "Set the agreed billing cycle and payment terms. For direct clients, save the rate per weight step, step size, volumetric divisor and tax rate.",
    "For My Biz Flow clients, use the approved MLB quote and configured partner terms. Check pickup zones and service coverage before accepting requests.",
    "Link customer or location Telegram chats only through the generated connection link."
  ] },
  { id: "requests", title: "Review and confirm a booking request", group: "Shipments", href: "/booking-requests", audience: "OPERATIONS", steps: [
    "Open the request and check pickup, delivery, shipment type, boxes, dimensions and declared value.",
    "For My Biz Flow requests, review and approve the quote before confirming. Reapprove if measurements or the service change.",
    "Book with the courier manually if there is no API. Record the courier reference and upload the label or other documents to the matching shipment.",
    "Confirm the request only after the courier booking is verified. Use the payment workflow where the client requires prepayment."
  ] },
  { id: "new-order", title: "Create a shipment", group: "Shipments", href: "/orders/new", audience: "ALL_STAFF", steps: [
    "Select the customer and courier service. Enter pickup and delivery addresses, pincodes and contact details.",
    "Choose document or non-document shipment type and enter the actual weight and dimensions for each box.",
    "Review serviceability and the quoted customer charge. Confirm the booking and record the courier reference.",
    "For a bulk booking, use the available import template and validate each row before committing."
  ] },
  { id: "tracking-import", title: "Import daily tracking updates", group: "Shipments", href: "/orders/tracking-import", audience: "ALL_STAFF", steps: [
    "Download the tracking template for the relevant courier and fill in the tracking reference, status and event time.",
    "Upload the file and inspect the preview. Check unmatched references, duplicate events and invalid dates.",
    "Save the valid updates and open a shipment to confirm its latest status and history."
  ] },
  { id: "orders", title: "Manage shipments", group: "Shipments", href: "/orders", audience: "ALL_STAFF", steps: [
    "Search for the shipment by tracking reference and open its details. Check the customer, courier, pickup and delivery information.",
    "Update the status only after confirming the actual event. Record tracking history and attach the relevant shipping documents.",
    "For bulk tracking updates, open the tracking import from Shipments, review the preview and resolve unmatched or duplicate rows before saving."
  ] },
  { id: "dispatch", title: "Dispatch and vehicle assignment", group: "Shipments", href: "/dispatch", audience: "ALL_STAFF", steps: [
    "Open Dispatch and select the shipment or work awaiting assignment.",
    "Check the driver, vehicle and pickup details before assigning. Record progress as the work is completed.",
    "Use Drivers and Vehicles to maintain the available resources."
  ] },
  { id: "drivers", title: "Maintain drivers", group: "Resources", href: "/drivers", audience: "ALL_STAFF", steps: [
    "Search for an existing driver before adding a record.", "Review contact and licence details and update availability when it changes."
  ] },
  { id: "vehicles", title: "Maintain vehicles", group: "Resources", href: "/vehicles", audience: "ALL_STAFF", steps: [
    "Check the vehicle registration and existing records before adding a vehicle.", "Update vehicle details and availability, then use Dispatch for assignments."
  ] },
  { id: "couriers", title: "Configure courier partners", group: "Resources", href: "/couriers", audience: "ALL_STAFF", steps: [
    "Open the courier and check its service types, coverage and booking method.",
    "For manual booking, use the courier portal or agreed contact and record the reference in Logistics.",
    "Configure an API only when the courier has supplied supported credentials and documentation. Test the connection before using it."
  ] },
  { id: "courier-documents", title: "Manage courier documents and setup", group: "Resources", href: "/couriers/guide", audience: "ADMIN", steps: [
    "Open the courier guide for setup and document templates. Add a courier from Courier partners when it does not already exist.",
    "Open the partner record to maintain services, rate sources and available documents. Verify the signed terms before activation."
  ] },
  { id: "rates", title: "Maintain customer and courier rates", group: "Pricing", href: "/pricing", audience: "ALL_STAFF", steps: [
    "Check the customer agreement, courier, shipment type, zone, effective dates and weight basis.",
    "Maintain the agreed sell rate separately from courier cost. Check slabs, minimums, fuel, pickup and other agreed charges where applicable.",
    "For managed direct clients, maintain their rate and billing terms in Managed clients. For My Biz Flow, review the approved MLB quote.",
    "Test a representative route and weight before using a revised rate. Resolve missing rates before invoicing."
  ] },
  { id: "coverage", title: "Check coverage and delivery times", group: "Resources", href: "/tat", audience: "ALL_STAFF", steps: [
    "Enter the relevant pincodes and check serviceability and the expected delivery time.",
    "Confirm special lanes and exceptions with the courier before promising a delivery date."
  ] },
  { id: "documents", title: "Manage documents", group: "Administration", href: "/documents", audience: "ADMIN", steps: [
    "Find the document or select the matching shipment before uploading a label, proof of delivery or other copy.",
    "Verify the file belongs to the correct customer. Confirm it is available from the shipment and customer portal."
  ] },
  { id: "courier-bills", title: "Analyze a courier bill", group: "Billing", href: "/billing/courier-bills", audience: "ADMIN", steps: [
    "For the Shipments billing workflow, upload a CSV or XLSX up to 4 MB. Use tracking_code, billed_weight_kg, courier_charge and billed_at. Optional columns include provider_ref, surcharge, shipment_type and note.",
    "Preview the match. Check booked versus billed weight, shipment type, courier charge, surcharge and proposed customer amount. Resolve duplicate, unmatched or already invoiced rows.",
    "Save the reviewed import, then approve each customer amount. The proposal uses the agreed customer rate for the billed weight and route, plus an applicable reseller margin. Courier cost and surcharge are displayed for review and are not added automatically.",
    "Create the customer invoice only after approving differences. This import applies to Shipments orders; Managed clients use a separate billing workflow."
  ] },
  { id: "managed-courier-bills", title: "Import and approve managed courier bills", group: "Billing", href: "/billing/managed-courier-bills", audience: "ADMIN", steps: [
    "Select the customer and courier, then upload the CSV or XLSX bill. Use one customer per upload. Map AWB, billed weight, courier charge, bill date and the optional surcharge and note columns.",
    "Preview matches. Every AWB must belong to the selected customer and be unbilled. Compare booked and billed weight before confirming import for review.",
    "In Unbilled reviews, enter the surcharge to pass to the customer, including zero if it is absorbed. Record the reason and approve each review.",
    "Open the customer’s managed invoicing and create the draft for the billing period. Direct-client freight uses billed weight rounded to the agreed step and the saved customer rate. Review the draft, tax and surcharge before preparing and issuing.",
    "My Biz Flow invoices retain the approved quote. A different courier weight blocks invoicing until the quote discrepancy is resolved. Courier cost remains internal."
  ] },
  { id: "charge-sources", title: "Understand charge sources and calculations", group: "Pricing", href: "/client-operations", audience: "OPERATIONS", steps: [
    "Source the shipment measurements from the booking or recorded boxes. For each box, compare actual kg with length × width × height in cm divided by the agreed volumetric divisor. Sum the larger weight for each box.",
    "For a direct managed client, round the total up to the agreed weight step. Freight is the number of steps multiplied by the saved price per step. The billing review saves the rate and charge decisions.",
    "When insurance is requested in the direct review, the current formula is declared value × 2.5%. Extra charges are entered with a reason. Tax is calculated on freight plus insurance plus extras using the saved tax percentage.",
    "For My Biz Flow, the approved MLB quote supplies the customer amount, insurance, extras and tax rate. The quote uses the selected service, pickup zone, lane and chargeable weight. Confirm the quote before invoicing.",
    "Example for a direct client with an agreed 1 kg step at ₹100. A 1.7 kg chargeable shipment rounds to 2 kg, giving ₹200 freight. On a ₹1,000 declared value, requested insurance is ₹25. With ₹10 approved extras, taxable is ₹235. At an agreed 18% tax rate, tax is ₹42.30 and total is ₹277.30.",
    "Keep courier cost and surcharge for internal reconciliation. Apply a surcharge to the customer only when the agreement or an approved adjustment permits it. The invoice annexure shows the customer charge calculation."
  ] },
  { id: "billing", title: "Create and review customer invoices", group: "Billing", href: "/billing/invoices", audience: "ADMIN", steps: [
    "For Shipments orders, review courier bills first where applicable. Create an invoice for the customer and the correct billing period.",
    "Check the approved amount, tax, invoice dates and customer details. Avoid including a shipment already invoiced.",
    "Use the invoice view for the HTML document. Check payment and accounting records through the relevant billing workflow."
  ] },
  { id: "settlements", title: "Review courier settlements", group: "Billing", href: "/billing/settlements", audience: "ADMIN", steps: [
    "Select the courier and period. Check delivered shipments and the amounts payable to the courier.",
    "Review the settlement before finalizing. Record payment only after checking the actual payment reference."
  ] },
  { id: "managed-billing", title: "Calculate and issue managed invoices", group: "Billing", href: "/client-operations", audience: "OPERATIONS", steps: [
    "Select the client and billing period. Monthly and fortnightly invoices include eligible delivered, unbilled shipments. Per-shipment clients use their booking request workflow.",
    "For direct clients, review each shipment's measurements, declared value, insurance and extra charges. The chargeable weight is calculated from each box's greater actual or volumetric weight, then rounded up to the agreed weight step.",
    "Freight equals the number of steps times the agreed price per step. Add approved insurance and extras. The direct review currently calculates requested insurance at 2.5% of declared value.",
    "My Biz Flow uses the approved MLB quote, including its stored insurance and extras. Reapprove when measurements or the return status change.",
    "Review the draft, seller and buyer details, SAC, place of supply and tax treatment. Prepare the number from Accounting, review the particulars and issue only after approval.",
    "For managed monthly or fortnightly invoices, import and approve the courier bill under Managed courier bills first. Direct-client billing uses the approved billed weight. Review the draft before issuing."
  ] },
  { id: "payments", title: "Verify payments and reconcile", group: "Billing", href: "/client-operations", audience: "OPERATIONS", steps: [
    "Check the invoice amount and payment reference against Accounting or the bank statement.",
    "For linked invoices, sync the Accounting payment status. For manual payments, record the reference only after verifying receipt.",
    "Reject unverified customer claims so the customer can submit a corrected reference."
  ] },
  { id: "invoice-sharing", title: "Share an invoice", group: "Billing", href: "/client-operations", audience: "OPERATIONS", steps: [
    "Review the issued HTML invoice and confirm the brand and seller details.",
    "For email or Telegram, choose Send invoice. The system sends the secure link and can attach a verified PDF copy if one has been saved or uploaded.",
    "For WhatsApp, select a verified PDF and open the device share sheet. Choose WhatsApp and confirm the recipient there. This requires a browser that supports file sharing.",
    "Check notification status before retrying an uncertain delivery."
  ] },
  { id: "telegram-inbox", title: "Handle Telegram messages", group: "Communications", href: "/telegram-inbox", audience: "OPERATIONS", steps: [
    "Open the inbox and select the customer conversation. Check the customer and shipment context.",
    "Reply using the configured bot. Review delivery status before retrying an unconfirmed message.",
    "Use customer links for account access and location links for location-scoped shipment information."
  ] },
  { id: "emails", title: "Send customer email", group: "Communications", href: "/admin-emails", audience: "ADMIN", steps: [
    "Select the customer and verify the recipient and purpose.",
    "Review the message and attachments before sending. Check the delivery result and avoid duplicate retries."
  ] },
  { id: "agreements", title: "Prepare and track agreements", group: "Administration", href: "/agreements", audience: "ADMIN", steps: [
    "Select the customer and review the agreed terms and signatory details.",
    "Prepare the agreement, send it for signing and monitor its status. Verify the signed copy before activating terms."
  ] },
  { id: "quotes", title: "Prepare quotations", group: "Administration", href: "/quotations", audience: "ADMIN", steps: [
    "Select the customer and enter the service and agreed pricing.",
    "Review the quote, send it through the available channel and record the customer's response."
  ] },
  { id: "team", title: "Manage team access", group: "Administration", href: "/users", audience: "ADMIN", steps: [
    "Search for an existing account before adding a staff member. Select the appropriate role and assignments.",
    "Restrict courier cost access to authorized staff. Deactivate access when it is no longer needed."
  ] },
  { id: "tenants", title: "Manage client accounts", group: "Administration", href: "/tenants", audience: "ADMIN", steps: [
    "Search for the client account and review its details, users and notification settings.",
    "Update only the intended account. Check its Telegram group and integration settings before enabling notifications."
  ] },
  { id: "settings", title: "Review system settings", group: "Settings", href: "/settings", audience: "ADMIN", steps: [
    "Review the settings overview and open the relevant configuration page.",
    "Keep credentials in the protected settings or deployment environment. Check the environment before changing integration settings."
  ] },
  { id: "payment-settings", title: "Configure partner payment instructions", group: "Settings", href: "/settings/payment", audience: "ADMIN", steps: [
    "Enter the approved beneficiary, bank account, IFSC and UPI details for the My Biz Flow payment claim process.",
    "Verify the details with Accounts before saving. Reconcile customer claims against actual bank receipts."
  ] },
  { id: "strategy", title: "Review rate strategies", group: "Pricing", href: "/pricing/strategy", audience: "ADMIN", steps: [
    "Open Pricing and select Rate strategy. Filter saved strategies by audience or active state.",
    "Review the courier cost band, monthly volume, markup and minimum margin before preparing a strategy.",
    "Check the resulting sell rates and agreed customer terms before using them for quotes."
  ] },
  { id: "rate-guide", title: "Check published shipping rates and coverage", group: "Pricing", href: "/rate-card-1", audience: "ALL_STAFF", steps: [
    "Open the shipping rate guide and select View shipping rates to review service and weight bands.",
    "Enter a six-digit PIN code under Check a PIN code to review available service coverage.",
    "Confirm the customer's agreed rate and service before approving a booking."
  ] },
  { id: "account-access", title: "Sign in and update your password", group: "Getting started", audience: "ALL_STAFF", steps: [
    "Sign in using the email and password provided for your workspace.",
    "If prompted to change a temporary password, enter a new password and confirm it. Contact your administrator if access fails."
  ] },
  { id: "customer-access", title: "Apply for or access a customer account", group: "Customer help", audience: "CUSTOMER", steps: [
    "Sign in with your approved customer account to access your portal.",
    "For a new business, submit the shipping application and wait for the operations team to agree rates and activate access."
  ] },
  { id: "biz-flow", title: "Review My Biz Flow partners and prices", group: "Customers", href: "/biz-flow-partners", audience: "ADMIN", steps: [
    "Review the partner request, pickup locations, billing details, payment terms and service coverage.",
    "Check the pickup zone and service rate card. Confirm special zone overrides where required.",
    "Activate only after agreeing terms. Review each booking quote, insurance, extras and return charges before approval."
  ] },
  { id: "integrations", title: "Configure email, Telegram and storage", group: "Settings", href: "/settings/integrations", audience: "ADMIN", steps: [
    "Enter the verified email sender and provider key, save, then test with an authorized recipient.",
    "Save the Telegram bot token, username and webhook secret. Set the webhook and use Check bot and webhook.",
    "Confirm Google Drive is configured for the deployment. Verify a test document upload before relying on storage."
  ] },
  { id: "telegram-routing", title: "Configure Telegram event routing", group: "Settings", href: "/settings/telegram-notifications", audience: "ADMIN", steps: [
    "Select the event and enter the authorized operations group chat ID.",
    "Test the destination, then save and enable it. Pause the route when it should stop receiving notifications."
  ] },
  { id: "accounting-review", title: "Review accounting invoice matches", group: "Billing", href: "/accounting-invoice-review", audience: "ADMIN", steps: [
    "Open the review queue and compare the invoice details with the source record.",
    "Resolve mismatches before approving the accounting link. Check the invoice number, seller and total."
  ] },
  { id: "portal", title: "Customer portal and bookings", group: "Customer help", href: "/portal", audience: "CUSTOMER", steps: [
    "Open your workspace to view your own shipments. For a managed account, open Managed shipments to request a booking.",
    "Enter the pickup, delivery, shipment type, package measurements and declared value. Review the quote or payment instructions before confirming.",
    "Track the shipment and open the documents shared with your account."
  ] },
  { id: "portal-invoices", title: "View invoices and payments", group: "Customer help", href: "/portal/invoices", audience: "CUSTOMER", steps: [
    "Open Invoices or the invoice link in Managed shipments. Review the HTML invoice, dates, charges and payment status.",
    "Use the payment link if available. Submit a payment reference only when requested and wait for verification.",
    "PDF copies may be shared by the operations team through email, Telegram or WhatsApp."
  ] },
  { id: "wallet", title: "Review wallet activity", group: "Customer help", href: "/portal/wallet", audience: "CUSTOMER", steps: [
    "Open Wallet to review available balance and transaction history.",
    "Follow the displayed payment instructions where available. A payment is reflected after verification."
  ] },
];
