# Import a My Biz Flow partner

Open My Biz Flow partners in the Logistics admin portal. Search by partner ID,
business name or email, select the partner, and review the profile. Enter the
agreed GST percentage and payment terms, confirm the business email and primary
address for pickup and delivery, then create the linked account.

Logistics generates the client and location IDs and emails the partner a
temporary password. The first Logistics login requires a password change.
The existing My Biz Flow owner can also manage bookings, tracking, documents
and invoices from AN Logistics in the My Biz Flow navigation. No second
My Biz Flow account is created.

The import uses the partner's business address as one initial location for
both roles. Add or update other locations in Logistics after verifying them.
Existing connections and matching clients are flagged for review to avoid
duplicate accounts. If email delivery fails or is uncertain, use the portal
invitation retry in Managed clients after checking the email provider.

Configure `MY_BIZ_FLOW_PUBLIC_URL` as the HTTPS origin of My Biz Flow and
`MY_BIZ_FLOW_INTEGRATION_KEY` as the same server-side secret as My Biz Flow's
`AN_LOGISTICS_INTEGRATION_KEY`. Configure `AN_LOGISTICS_URL` in My Biz Flow,
`MANAGED_PUBLIC_URL` in Logistics, and the Logistics email provider. Deploy
both applications before importing.
