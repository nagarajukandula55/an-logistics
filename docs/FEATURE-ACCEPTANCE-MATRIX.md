# Feature acceptance matrix

Reviewed 1 January 2027 on the Vercel Preview for `codex/ui-flow-audit`. This tracks observed behavior, not inferred completeness. A page loading is only a smoke check; the actions in that page need separate results.

| Area | Admin UI load | Action test | Remaining acceptance work |
| --- | --- | --- | --- |
| Dashboard and navigation | Passed | Links to core screens opened; broken COD/revenue tile destination corrected | Employee and customer navigation, mobile widths; retest corrected tiles on latest Preview |
| Shipment intake | Passed | Labeled test order `AN-MYBBXEWQ4GHHWI` created; detail and register verified; tenant/customer selectors made searchable; unassigned cancellation exposed and completed through the UI | Customer booking, input failures, edit, duplicate submit; retest selector search in Preview |
| Public tracking | Passed | Created and Cancelled events and test route visible for the audit order; DTDC update isolation and stale-event guards added in source | Live courier push/poll, returns, proof of delivery |
| Dispatch and self fleet | Passed | Search/filter empty result verified; action guards now reject cancelled orders, unavailable fleet and cross-tenant fleet; manual courier booking requires its review state | No drivers or vehicles exist; assignment and state transitions untested |
| Courier partners and coverage | Passed | Courier list opened | No connected courier services test pincode; quote, booking, label and webhook untested |
| Rates, pricing and TAT | Passed | Walk-in quote calculated for a 1 kg document, invalid pincode blocked by the form, TAT lookup returned a clear unavailable result; tenant customer-rate detail loaded and its search returned a correct empty state on the latest Preview | Verify multi-page pricing with more data; compare quote to agreement and actual charge; no full route TAT schedule is active, so import and promised TAT are unverified |
| Booking requests and managed clients | Passed | Screens opened | Request, approval, spreadsheet import, location, documents and notifications |
| Partner application, quotation, agreement | Passed | Registers and review controls opened | Submit application, send proposal, sign, activate, renewal/rejection |
| Documents and customer emails | Passed | Screens opened | Template preview, upload/download access, send and delivery result |
| Team and client accounts | Passed | Audit CUSTOMER and STAFF logins created in their intended tenants and verified in Team list | Role sign-in and actions, invitations, deactivation, tenant isolation, password recovery; remove only audit-created accounts and records after testing |
| Invoices and settlements | Passed | Screens opened; cancellation of a courier or wallet-committed order is blocked pending reconciliation | Generate, review, issue, refund, reconcile and print with controlled amounts; implement and verify courier cancellation plus wallet refund workflow |
| Accounting invoice review | Access gate triggered for this admin | Direct visit showed server error; clear access state committed | Test with designated reviewer and invoice in REVIEW |
| Settings and integrations | Passed | Settings overview and payment form opened | Preview provider variables mostly absent; save, connection tests, webhooks and scheduler |
| My Biz Flow partners | Passed | Directory opened | Partner auth, import, rates, booking, billing and disablement |
| Customer portal | Passed for audit CUSTOMER | Signed in; Orders, Booking, Wallet and Invoices loaded; shipment search and wallet/invoice filters showed correct empty states; staff routes redirected; another marketplace customer's audit order detail and restricted managed portal returned 404; rate check showed route not serviceable; desktop sidebar and mobile dropdown navigated successfully on branch Preview | Successful booking and own order detail, wallet ledger, invoice/document access, managed account |
| Employee access | Passed for audit STAFF | Signed in on updated Preview; TAT lookup loaded without upload control; core operations and New order loaded; nine admin-only routes redirected to Orders without a server error; dashboard showed operations links; shipment search showed the correct empty state; mobile dropdown opened Dispatch | Staff mutation actions, tenant isolation, dispatch state transitions and other mobile forms |

## Test environment limits

Vercel scopes `DATABASE_URL` to both Production and Preview, so the test order is in the shared database. The owner confirmed there are no live users and authorized test changes. Preview lacks most production provider variables. Real courier, signing, payment, email and Telegram delivery tests require test provider accounts and transaction-specific approval where applicable.

The PR CI runs TypeScript, lint, unit tests and a Next production build. Those checks do not replace browser transaction tests or external-provider acceptance.
