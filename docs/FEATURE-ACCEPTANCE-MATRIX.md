# Feature acceptance matrix

Reviewed 31 December 2026 on the Vercel Preview for `codex/ui-flow-audit`. This tracks observed behavior, not inferred completeness. A page loading is only a smoke check; the actions in that page need separate results.

| Area | Admin UI load | Action test | Remaining acceptance work |
| --- | --- | --- | --- |
| Dashboard and navigation | Passed | Links to core screens opened; broken COD/revenue tile destination corrected | Employee and customer navigation, mobile widths; retest corrected tiles on latest Preview |
| Shipment intake | Passed | Labeled test order `AN-MYBBXEWQ4GHHWI` created; detail and register verified; tenant/customer selectors made searchable | Customer booking, input failures, edit/cancel, duplicate submit; retest selector search in Preview |
| Public tracking | Passed | Created event and test route visible; DTDC update isolation and stale-event guards added in source | Live courier push/poll, returns, proof of delivery |
| Dispatch and self fleet | Passed | Search/filter empty result verified | No drivers or vehicles exist; assignment and state transitions untested |
| Courier partners and coverage | Passed | Courier list opened | No connected courier services test pincode; quote, booking, label and webhook untested |
| Rates, pricing and TAT | Passed | Walk-in quote calculated for a 1 kg document, invalid pincode blocked by the form, TAT lookup returned a clear unavailable result; tenant customer-rate lists moved to searchable server-paginated pages on branch | Retest new pricing detail page; compare quote to agreement and actual charge; no full route TAT schedule is active, so import and promised TAT are unverified |
| Booking requests and managed clients | Passed | Screens opened | Request, approval, spreadsheet import, location, documents and notifications |
| Partner application, quotation, agreement | Passed | Registers and review controls opened | Submit application, send proposal, sign, activate, renewal/rejection |
| Documents and customer emails | Passed | Screens opened | Template preview, upload/download access, send and delivery result |
| Team and client accounts | Passed | Audit CUSTOMER and STAFF logins created in their intended tenants and verified in Team list | Role sign-in and actions, invitations, deactivation, tenant isolation, password recovery; remove only audit-created accounts and records after testing |
| Invoices and settlements | Passed | Screens opened | Generate, review, issue, refund, reconcile and print with controlled amounts |
| Accounting invoice review | Access gate triggered for this admin | Direct visit showed server error; clear access state committed | Test with designated reviewer and invoice in REVIEW |
| Settings and integrations | Passed | Settings overview and payment form opened | Preview provider variables mostly absent; save, connection tests, webhooks and scheduler |
| My Biz Flow partners | Passed | Directory opened | Partner auth, import, rates, booking, billing and disablement |
| Customer portal | Passed for audit CUSTOMER | Signed in; Orders, Booking, Wallet and Invoices loaded; shipment search and wallet/invoice filters showed correct empty states; staff routes redirected; another marketplace customer's audit order detail and restricted managed portal returned 404; rate check showed route not serviceable; desktop sidebar and mobile dropdown navigated successfully on branch Preview | Successful booking and own order detail, wallet ledger, invoice/document access, managed account |
| Employee access | Passed for audit STAFF | Signed in on a newer Preview; TAT lookup loaded without upload control; core operations and New order loaded; Team, tenants, billing and Settings redirected. Five admin-only commercial pages showed server errors, so page guards and the dashboard onboarding link were corrected and deployed | Retest corrected admin-only routes on latest Preview after STAFF signs in; staff actions, filters, tenant isolation and mobile layout |

## Test environment limits

Vercel scopes `DATABASE_URL` to both Production and Preview, so the test order is in the shared database. The owner confirmed there are no live users and authorized test changes. Preview lacks most production provider variables. Real courier, signing, payment, email and Telegram delivery tests require test provider accounts and transaction-specific approval where applicable.

The PR CI runs TypeScript, lint, unit tests and a Next production build. Those checks do not replace browser transaction tests or external-provider acceptance.
