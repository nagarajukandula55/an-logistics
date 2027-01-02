# End-to-end release status

Reviewed: 1 January 2027. This covers source, CI, a signed-in production admin walkthrough, and controlled Preview role checks. It is not a production transaction acceptance test.

## Verdict

**The entire end-to-end flow is not yet verified.** The repository contains the main customer and employee workflow, but the live deployment, database migrations, provider credentials, and real transactions have not been exercised in this review. Do not treat the presence of a page or API as proof that a shipment can complete successfully in production.

## Workflow coverage in source

| Step | Customer UI | Employee UI | Release evidence still needed |
| --- | --- | --- | --- |
| Apply and onboard | Public signup | Application review, quotation, agreement, activation | Submit a real test application, confirm email and signed-agreement gate |
| Set commercial terms | Agreed account rate visibility | Rate cards, proposal and agreement tools | Check an approved schedule against an actual booking quote and tax |
| Book a shipment | Portal booking or managed booking request | Order intake, booking requests and dispatch | Book one controlled test shipment through the configured courier account |
| Track and resolve | Order detail and public tracking | Status updates, reconciliation and proof of delivery | Verify webhook, scheduled recovery, cancellation, failure and return paths |
| Bill and pay | Wallet and invoices | Invoice, settlement and accounting review | Reconcile ledger debits, refunds, GST, payment and courier settlement |
| Notify and document | Portal downloads, Telegram and email links | Templates, email and Telegram settings | Confirm delivery, access scope and document downloads |

## Required release gates

1. Keep the PR quality check and production build green. Run a migrated, isolated test database acceptance pass; unit tests do not prove database or provider behavior.
2. Confirm deployment secrets and connection tests for DTDC, Zoho Sign, Resend, Telegram, Drive, accounting, wallet and scheduled jobs. The Settings overview shows some readiness states. Partner payment instructions can be changed from the admin UI; many provider credentials still require deployment configuration.
3. Complete action checks for customer and employee roles, including the latest STAFF access fix and mobile layouts. Vercel deployed the PR to Preview and the signed-in role smoke checks are recorded below. The production site still runs the older UI; live `/settings` returned 404, while the Preview page loaded.
4. Test at least one controlled transaction for booking, tracking, cancellation or failure, invoice and payment reconciliation. Use the configured test or sandbox accounts.
5. Complete UI action coverage. Large order intake selectors are searchable and pricing customers have a paginated detail page. Nested rate cards, action results, and all role-specific permissions still need data-backed acceptance checks.

The previous `PROJECT-STATUS.md` was reviewed in November and includes older scope notes. Use this report for the current release decision.

## Signed-in production observations

- The admin dashboard and shipment list loaded. The list showed one test order with search and pagination.
- The new order form exposes tenant and customer dropdowns. No order was submitted during this review.
- Onboarding review showed one contacted application. Quotations showed draft and sent proposals with a review-before-email control. No stage change or email was sent.
- Resend and Telegram have UI credential fields and show configured status. Their connection tests were not run.
- Dispatch showed one waiting test order and no drivers or vehicles. Its detail page had no delivery pincode, so no serviceable courier branch could be selected. No assignment was made.
- Courier partners listed DTDC and Shiprocket as active. This does not establish that a live booking API is working.
- Billing showed no invoices. No invoice, payment, or settlement was generated.

## Vercel Preview observations

- Vercel marked the `codex/ui-flow-audit` deployment Ready. The signed-in admin dashboard, Settings overview, payment instructions, dispatch, onboarding, pricing, and managed clients pages loaded.
- Preview Settings reported email, Telegram, Zoho Sign, Drive, scheduler, accounting, wallet, and payment instructions as needing setup. The UI alone cannot establish whether provider configuration is present in the Preview environment.
- A dispatch search for a nonexistent tracking code returned zero results. Its empty message incorrectly said all new orders had been assigned; the message was corrected in a follow-up commit.
- Vercel project settings show `DATABASE_URL` scoped to both Production and Preview. Preview therefore uses the production database. Most provider variables are Production-only. The owner confirmed there are no live users and authorized test changes. A clearly labeled test order was created after that authorization. Use an isolated database and test provider configuration for future automated or destructive acceptance tests.
- The first test order submission failed before saving: Vercel runtime logs showed a non-async object export from a `"use server"` action module. The order status map was moved to a shared module and a regression test added. CI and the fixed Preview deployment passed.
- Retesting on the fixed Preview created order `AN-MYBBXEWQ4GHHWI`. Its detail page, shipment register, and public tracking page showed the Created event and test route. No courier booking or docket was issued. The order reports no available drivers or vehicles and no connected courier servicing the test delivery pincode `500002`, so dispatch and delivery remain unverified.
- Audit-only CUSTOMER and STAFF logins were created and verified in the admin Team list. Their sign-in and role actions are pending credential entry by the owner. After acceptance, remove only the audit-created accounts and test order, not pre-existing accounts or records.
- Dashboard COD and revenue tiles were corrected to open delivered shipments instead of the missing `/billing` route. DTDC tracking updates are restricted to DTDC orders and delayed events cannot reopen a completed shipment. These changes are on the Preview branch and require final browser acceptance after CI.
- Do not promote this branch to Production yet. Preview uses the production database but lacks most provider configuration; courier booking, notifications, signing, Drive, wallet, accounting, scheduler, and payment settlement cannot be declared ready from the current evidence.
- A STAFF first login hit an error on the `/post-login` landing page. The required `/change-password` form loaded directly and the staff account then signed in successfully. The login action now routes directly by role and password-change state; the branch build passed CI and deployed. On the older Preview, staff Orders, dashboard, dispatch, couriers, pricing, booking requests, Telegram inbox, and managed clients loaded, while Team and Settings correctly redirected. Staff TAT was linked in navigation but redirected; the branch now permits lookup for staff while reserving schedule uploads for admin. That commit passed CI and deployed, but needs a fresh signed-in browser check on the latest Preview.
- The audit CUSTOMER signed in on a Preview. Orders, Booking, Wallet, and Invoices loaded; direct staff routes returned to the portal. A separate marketplace customer's audit order detail returned 404 through the customer-scoped route. A 500001→500002, 1 kg rate check returned “Not serviceable,” so the customer could not continue to a booking. This proves the unavailable-route state, not a successful courier transaction.
- The customer portal now uses a desktop sidebar and a mobile dropdown. Both were checked in the signed-in customer Preview; the mobile dropdown opened Wallet.
- A signed-in STAFF check found five admin-only commercial pages producing a generic server error. Their page guards now redirect STAFF to Orders, and the staff dashboard no longer advertises admin onboarding. On the updated Preview, all nine admin-only routes checked redirected without a server error; staff shipment search returned a correct empty state and the mobile dropdown opened Dispatch.
- Two Preview builds failed while competing for Prisma's PostgreSQL advisory migration lock. The build now retries only that transient lock timeout. Commit `1c4e433` deployed Ready and its quality workflow passed TypeScript, lint, tests, and the production build.
- ADMIN and STAFF signed in on separate updated Preview hosts. The ADMIN customer-rate detail loaded, search returned a correct empty state, and Settings still showed email, Telegram, Zoho Sign, Drive, scheduler, accounting, wallet and payment instructions as needing setup.
- The audit order `AN-MYBBXEWQ4GHHWI` was cancelled from its unassigned Created state in Preview. Admin detail and public tracking both showed Cancelled and the new timeline event. Its courier booking and wallet charge were empty, so this verifies only the no-charge cancellation path.
- Source review found that cancellation could previously close a courier or wallet-committed order without provider cancellation or refund. Such cancellations are now blocked with a reconciliation message. Dispatch actions now require a Created unassigned order and an available same-tenant fleet; manual courier review requires a pending review state. Direct manual delivery completion now requires the proof-of-delivery action and Out for Delivery state. These guards require transaction acceptance once provider and fleet test setup exists.
