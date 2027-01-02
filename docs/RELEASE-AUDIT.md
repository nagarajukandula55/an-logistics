# Release audit

## Decision

The branch passes automated checks at commit `259d189`. Production readiness remains unverified until the deployment and provider checks below are completed. This audit covers source and existing test evidence. It does not establish that every external transaction succeeds.

| Area | Source coverage | Remaining acceptance evidence |
| --- | --- | --- |
| Access and onboarding | Role guards, customer-scoped portal, managed clients, application and agreement workflows | Sign in as each deployed role and exercise allowed and denied mutations using isolated test records |
| Booking and dispatch | Booking requests, order intake, assignment, tracking and documents | Run a controlled manual courier booking through pickup, delivery, failure and return |
| Managed billing | Customer rate snapshots, courier file mapping, surcharge approval, draft and issue controls | Import a real sanitized courier file; verify mismatches, taxes, duplicate handling and approval against agreed terms |
| My Biz Flow | Approved quote and separate brand template, shared Accounting number reservation | Verify both brands reserve distinct sequential numbers under the same Accounting business and preserve their own templates |
| Accounting and payment | Business identity validation, ANy Pay publication and reconciliation controls | Verify seller and bank details in Accounting, test checkout and bank verification, reconcile any failed publication |
| Storage and delivery | Drive document storage, customer downloads and email/Telegram queues | Verify upload and scoped download, provider delivery, webhook and scheduled queue processing in the target deployment |
| Admin configuration | UI controls for rates, customers, couriers, email, Telegram and payment instructions | Accounting, Drive, Zoho and scheduler credentials still require deployment configuration. Verify each connection and the intended environment |
| Navigation and volume | Role navigation, searchable registers and paginated lists | Check desktop/mobile forms with representative data and validate new order tenant/customer search |

Global settings and payment instructions now require an internal administrator. The server actions for shared pricing, billing, tenant management and courier cost management also check internal access.

## Deployment safeguards

- Preview and Production previously shared a database. Verify the current scopes before running writes. Preview builds now skip migrations. Migrate isolated preview databases through a separately controlled process.
- Use an isolated test database and test provider accounts for transaction acceptance. Remove only audit-created records after verification.
- A configured status checks the presence of settings. Provider connectivity and permissions require separate verification.
- Managed courier imports support multiple customers with per-AWB confirmation. Approved surcharge is passed through explicitly. A My Biz Flow weight discrepancy requires a partner-agreed quote revision.
- Managed invoices remain in review while Accounting publication is pending. Retry the same frozen invoice after checking Accounting. The stable invoice number is used for idempotency.

## Release evidence to collect

Record the deployment commit, migration state, role and mobile walkthrough results, file import comparisons, invoice numbers and totals, provider delivery results, and payment reconciliation. Keep secrets and customer data out of the report.
