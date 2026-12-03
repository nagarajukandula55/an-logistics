"use client";

import { useRef, useState, useTransition } from "react";
import { createAgreementAction } from "@/lib/actions/agreements";
import { Field, Input, Select } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";

type Customer = {
  id: string;
  name: string;
  email: string | null;
  sellRateCards: { id: string; name: string; sourceQuotationId: string | null }[];
};

export function NewAgreementForm({ customers, documentTemplates, confirmedProposals }: { customers: Customer[]; documentTemplates: { id: string; name: string; version: string; courierPartnerId: string | null }[]; confirmedProposals: { id: string; quoteNumber: string; customerId: string | null }[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [customerId, setCustomerId] = useState("");
  const [sourceQuotationId, setSourceQuotationId] = useState("");
  const [cardId, setCardId] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  function handleSubmit(formData: FormData) {
    setError(null);
    setSuccess(false);
    startTransition(async () => {
      const result = await createAgreementAction({ ok: false }, formData);
      if (result.ok) {
        formRef.current?.reset();
        setCustomerId("");
        setSourceQuotationId(""); setCardId("");
        setSuccess(true);
      } else {
        setError(result.error ?? "Could not create agreement");
      }
    });
  }

  const selectedCustomer = customers.find((c) => c.id === customerId);

  return (
    <Card className="h-fit">
      <CardHeader>
        <h2 className="h-section">New agreement</h2>
      </CardHeader>
      <CardBody>
        <form ref={formRef} action={handleSubmit} className="flex flex-col gap-3">
          <Field label="Customer" htmlFor="customerId" required>
            <Select
              id="customerId"
              name="customerId"
              required
              value={customerId}
              onChange={(e) => { setCustomerId(e.target.value); setSourceQuotationId(""); setCardId(""); }}
            >
              <option value="">Select a customer…</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          {confirmedProposals.some(q => q.customerId === customerId) && <Field label="Confirmed proposal" htmlFor="sourceQuotationId" required hint="Link this agreement to the exact customer proposal"><Select id="sourceQuotationId" name="sourceQuotationId" required value={sourceQuotationId} onChange={e => { setSourceQuotationId(e.target.value); setCardId(""); }}><option value="">Select proposal</option>{confirmedProposals.filter(q => q.customerId === customerId).map(q => <option key={q.id} value={q.id}>{q.quoteNumber}</option>)}</Select></Field>}
          <Field label="Agreement party" htmlFor="partyType" hint="Choose the commercial relationship">
            <Select id="partyType" name="partyType" defaultValue="CLIENT">
              <option value="CLIENT">Client agreement</option>
              <option value="AGENT">Agent / reseller agreement</option>
            </Select>
          </Field>
          <Field label="Document style" htmlFor="templateSource" hint="Courier style is available for DTDC-connected agreements">
            <Select id="templateSource" name="templateSource" defaultValue="AN_LOGISTICS">
              <option value="AN_LOGISTICS">AN Logistics branded</option>
              <option value="COURIER">Courier-branded (DTDC)</option>
            </Select>
          </Field>
          <Field label="Kind" htmlFor="kind" required>
            <Select id="kind" name="kind" defaultValue="" required>
              <option value="">Choose the customer type</option>
              <option value="B2B">B2B — business customer</option>
              <option value="B2C">B2C — individual customer</option>
            </Select>
          </Field>
          <Field label="Template version" htmlFor="templateVersion" required hint="e.g. v1, 2026-standard">
            <Input id="templateVersion" name="templateVersion" required />
          </Field>
          <Field label="Document URL" htmlFor="documentUrl" required hint="Filled agreement PDF, fetchable by the server">
            <Input id="documentUrl" name="documentUrl" type="url" required />
          </Field>
          <Field label="Final commercial terms summary" htmlFor="commercialTerms" hint="This appears in the in-app agreement preview. Check that the signed PDF contains the full confirmed terms.">
            <textarea id="commercialTerms" name="commercialTerms" required minLength={80} rows={5} className="w-full rounded-control border border-border bg-surface px-3 py-2 text-sm" defaultValue="Rates in the attached final schedule apply to the agreed services and routes. GST will be added to the invoice. Billing is fortnightly: shipments from the 1st to 15th and 16th to month-end are invoiced in separate periods. Payment is due under the agreed credit terms. Changes require a new signed schedule." />
          </Field>
          <Field label="HTML agreement format" htmlFor="documentTemplateId" hint="Select a saved global or courier-specific format">
            <Select id="documentTemplateId" name="documentTemplateId" defaultValue=""><option value="">Built-in / uploaded PDF only</option>{documentTemplates.map(t => <option key={t.id} value={t.id}>{t.name} / {t.version}{t.courierPartnerId ? " (courier)" : " (global)"}</option>)}</Select>
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Signer name" htmlFor="signerName" hint="Defaults to customer name">
              <Input id="signerName" name="signerName" defaultValue={selectedCustomer?.name ?? ""} />
            </Field>
            <Field label="Signer email" htmlFor="signerEmail" hint="Defaults to customer email">
              <Input id="signerEmail" name="signerEmail" type="email" defaultValue={selectedCustomer?.email ?? ""} />
            </Field>
          </div>
          <Field label="Sell rate card" htmlFor="sellRateCardId" hint="Activated for this customer once signed">
            <Select id="sellRateCardId" name="sellRateCardId" required value={cardId} onChange={e => setCardId(e.target.value)}>
              <option value="">Select finalized rate card</option>
              {selectedCustomer?.sellRateCards.filter(card => !sourceQuotationId || card.sourceQuotationId === sourceQuotationId).map((card) => (
                <option key={card.id} value={card.id}>
                  {card.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Renewal date" htmlFor="renewalDate" hint="Optional — drives the renewal reminder">
            <Input id="renewalDate" name="renewalDate" type="date" />
          </Field>
          {error && <p className="text-xs text-danger">{error}</p>}
          {success && <p className="text-xs text-success">Agreement created.</p>}
          <Button type="submit" loading={pending} className="w-full mt-1">
            Create agreement
          </Button>
        </form>
      </CardBody>
    </Card>
  );
}
