"use client";

import { useActionState } from "react";
import { updateTenantDetailsAction, deleteTenantAction, topUpCustomerWalletAction, type ActionState, type WalletTopUpState } from "@/lib/actions/tenants";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";

const initialState: ActionState = { ok: false };
const walletInitialState: WalletTopUpState = { ok: false };

export function TenantManagementPanel({ tenant }: { tenant: { id: string; name: string; slug: string; type: string; billingEmail: string | null; customer: { id: string; name: string; balance: number } | null } }) {
  const [editState, editAction, editing] = useActionState(updateTenantDetailsAction, initialState);
  const [deleteState, deleteAction, deleting] = useActionState(deleteTenantAction, initialState);
  const [walletState, walletAction, toppingUp] = useActionState(topUpCustomerWalletAction, walletInitialState);

  return (
    <div className="flex flex-col gap-6">
      <form action={editAction} className="flex flex-col gap-3">
        <input type="hidden" name="tenantId" value={tenant.id} />
        <Field label="Tenant name" htmlFor="tenant-name"><Input id="tenant-name" name="name" defaultValue={tenant.name} required /></Field>
        <Field label="Slug" htmlFor="tenant-slug" hint="Lowercase; changing it may affect API URLs."><Input id="tenant-slug" name="slug" defaultValue={tenant.slug} pattern="[a-z0-9-]+" required /></Field>
        <Field label="Type" htmlFor="tenant-type"><Select id="tenant-type" name="type" defaultValue={tenant.type}><option value="CLIENT">Client</option><option value="INTERNAL">Internal</option><option value="MARKETPLACE">Marketplace</option></Select></Field>
        <Field label="Billing email" htmlFor="tenant-billing-email"><Input id="tenant-billing-email" name="billingEmail" type="email" defaultValue={tenant.billingEmail ?? ""} /></Field>
        {editState.error && <p role="alert" className="text-sm text-danger">{editState.error}</p>}
        {editState.ok && <p role="status" className="text-sm text-success">Tenant details saved.</p>}
        <Button type="submit" loading={editing}>Save tenant details</Button>
      </form>
      {tenant.customer && (
        <div className="border-t border-border pt-5">
          <p className="text-sm font-medium text-ink">Customer wallet</p>
          <p className="mt-1 text-xs text-ink-2">Current balance: <span className="font-medium tabular">₹{\${tenant.customer.balance.toFixed(2)}}</span>. Credits are recorded in the wallet ledger.</p>
          <form action={walletAction} className="mt-3 flex flex-col gap-3">
            <input type="hidden" name="tenantId" value={tenant.id} />
            <input type="hidden" name="customerId" value={tenant.customer.id} />
            <Field label="Credit amount (INR)" htmlFor="wallet-amount"><Input id="wallet-amount" name="amount" type="number" min="1" step="0.01" required /></Field>
            <Field label="Audit note" htmlFor="wallet-note"><Input id="wallet-note" name="note" placeholder="e.g. E2E booking test credit" required /></Field>
            {walletState.error && <p role="alert" className="text-sm text-danger">{walletState.error}</p>}
            {walletState.message && <p role="status" className="text-sm text-success">{walletState.message}</p>}
            <Button type="submit" loading={toppingUp}>Credit customer wallet</Button>
          </form>
        </div>
      )}
      <div className="border-t border-border pt-5">
        <p className="text-sm font-medium text-ink">Delete tenant</p>
        <p className="mt-1 text-xs text-ink-2">Permanent deletion is available only for empty client tenants. Tenants with linked records must be suspended instead.</p>
        <form action={deleteAction} onSubmit={(event) => { if (!window.confirm("Delete this empty tenant permanently?")) event.preventDefault(); }} className="mt-3">
          <input type="hidden" name="tenantId" value={tenant.id} />
          <Button type="submit" variant="secondary" loading={deleting}>Delete tenant</Button>
        </form>
        {deleteState.error && <p role="alert" className="mt-2 text-sm text-danger">{deleteState.error}</p>}
        {deleteState.ok && <p role="status" className="mt-2 text-sm text-success">Tenant deleted.</p>}
      </div>
    </div>
  );
}
