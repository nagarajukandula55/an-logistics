import type { ReactNode } from "react";

export type LogisticsInvoiceDocumentData = {
  number: string; status: string; issued: string; due: string; paymentDays?: number; billingPeriod?: string;
  seller: { legalName?: string | null; address?: string | null; gstin?: string | null; email?: string | null; phone?: string | null };
  buyer: { name?: string | null; address?: string | null; gstin?: string | null; email?: string | null; phone?: string | null };
  bankDetails?: { bankName: string; accountHolderName: string | null; accountNumber: string; ifsc: string | null } | null;
  details?: { sacCode: string; placeOfSupply: string; sellerState: string; buyerState: string; reverseCharge: boolean;
    cgst: number; sgst: number; igst: number; amountInWords?: string; irn?: string | null; signedQr?: string | null;
    shipments?: { awb: string; bookedDate: string; destination: string; courierSurchargePaisa?: number }[] } | null;
  subtotal: number; tax: number; total: number; paymentRef?: string | null;
  shipments?: { awb: string; bookedDate: string; destination: string; courierSurchargePaisa?: number }[];
  lines: { awb: string; chargeableKg: number; amountPaisa: number; taxPaisa: number; taxBasisPoints: number;
    insurancePaisa?: number | null; extrasPaisa?: number | null; deliveryAddress?: string | null; pricingNote?: string | null;
    steps?: number; stepKg?: number; pricePerStepPaisa?: number }[];
};

const styles = `
.logistics-invoice { max-width: 900px; margin: 0 auto; padding: 20px; background: white; color: #111827; border: 2px solid #1e293b; font: 12px/1.5 Arial, sans-serif; }
.logistics-invoice * { box-sizing: border-box; }
.logistics-invoice h1 { text-align: center; font-size: 22px; font-weight: 800; letter-spacing: 1px; margin: 0 0 14px; }
.logistics-invoice .li-header, .logistics-invoice .li-summary, .logistics-invoice .li-signatures { display: flex; justify-content: space-between; gap: 14px; }
.logistics-invoice .li-header { align-items: flex-start; border-bottom: 2px solid #1e293b; padding-bottom: 12px; }
.logistics-invoice .li-box { border: 1px solid #94a3b8; border-radius: 7px; padding: 10px 12px; overflow-wrap: anywhere; }
.logistics-invoice .li-seller { background: #f1f5f9; flex: 1; }
.logistics-invoice .li-brand { display: flex; gap: 10px; align-items: center; margin-bottom: 6px; }
.logistics-invoice .li-brand strong { font-size: 17px; display: block; }
.logistics-invoice .li-meta { min-width: 220px; }
.logistics-invoice .li-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 12px 0; }
.logistics-invoice .li-label { font-weight: 700; text-transform: uppercase; border-bottom: 1px solid #94a3b8; margin-bottom: 5px; padding-bottom: 3px; }
.logistics-invoice .li-section { font-size: 13px; font-weight: 700; border-top: 2px solid #1e293b; padding-top: 7px; margin: 12px 0 5px; }
.logistics-invoice table { width: 100%; border-collapse: collapse; font-size: 10px; }
.logistics-invoice th { background: #1e293b; color: white; padding: 6px 4px; }
.logistics-invoice td { border: 1px solid #cbd5e1; padding: 6px 4px; text-align: center; }
.logistics-invoice .li-desc { text-align: left; }
.logistics-invoice .li-summary { align-items: flex-start; margin-top: 14px; }
.logistics-invoice .li-totals { min-width: 220px; background: #f1f5f9; }
.logistics-invoice .li-totals > div { display: flex; justify-content: space-between; gap: 12px; }
.logistics-invoice .li-grand { border-top: 2px solid #1e293b; margin-top: 5px; padding-top: 5px; font-size: 15px; font-weight: 700; }
.logistics-invoice .li-signatures { margin-top: 28px; padding-top: 12px; border-top: 1px solid #94a3b8; text-align: center; }
.logistics-invoice .li-signatures > div { width: 45%; border-top: 1px solid #1e293b; padding-top: 5px; }
.logistics-invoice .li-note { border-top: 1px solid #cbd5e1; margin-top: 14px; padding-top: 8px; }
.logistics-invoice .li-footer { text-align: center; margin-top: 12px; color: #475569; }
.logistics-invoice tr { break-inside: avoid; }
@media print { .logistics-invoice { max-width: none; padding: 8px; border: 1px solid #1e293b; } .logistics-invoice th { print-color-adjust: exact; -webkit-print-color-adjust: exact; } .logistics-invoice .li-annexure { break-before: page; } }
`;

function money(paisa: number) { return `₹${(paisa / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }

export function LogisticsInvoiceDocument({ data: d, printControl }: { data: LogisticsInvoiceDocumentData; printControl?: ReactNode }) {
  const intra = !!d.details && d.details.sellerState === d.details.placeOfSupply;
  const stateTaxLabel = /\((04|26|31|35|38)\)$/.test(d.details?.sellerState ?? "") ? "UTGST" : "SGST";
  const b2b = !!d.buyer.gstin;
  const preview = d.status === "DRAFT" || d.status === "REVIEW";
  const taxRows = d.lines.reduce<Record<number, { taxable: number; tax: number }>>((a, l) => {
    const row = a[l.taxBasisPoints] ??= { taxable: 0, tax: 0 }; row.taxable += l.amountPaisa; row.tax += l.taxPaisa; return a;
  }, {});
  const charges = new Map<string, { label: string; rate: number; taxable: number; tax: number }>();
  for (const l of d.lines) {
    const insurance = l.insurancePaisa ?? 0, extras = l.extrasPaisa ?? 0;
    const surcharge = Math.min(extras, (d.shipments ?? d.details?.shipments)?.find(s => s.awb === l.awb)?.courierSurchargePaisa ?? 0);
    const parts = [{ label: "Courier freight", amount: l.amountPaisa - insurance - extras },
      { label: "Insurance", amount: insurance }, { label: "Courier surcharge", amount: surcharge },
      { label: "Additional charges", amount: extras - surcharge }].filter(p => p.amount > 0);
    let remainingTax = l.taxPaisa;
    parts.forEach((p, i) => {
      const tax = i === parts.length - 1 ? remainingTax : Math.round(l.taxPaisa * p.amount / l.amountPaisa);
      remainingTax -= tax;
      const key = `${l.taxBasisPoints}:${p.label}`, row = charges.get(key) ?? { label: p.label, rate: l.taxBasisPoints, taxable: 0, tax: 0 };
      row.taxable += p.amount; row.tax += tax; charges.set(key, row);
    });
  }
  const allocatedTax: Record<number, number> = {};
  return <article data-invoice-print className="logistics-invoice">
    <style>{styles}</style>
    <h1>{preview ? "INVOICE PREVIEW" : "TAX INVOICE"}</h1>
    <div className="li-header">
      <div className="li-box li-seller"><div className="li-brand"><div><strong>AN Logistics</strong>a unit of AN Group</div></div>
        {d.seller.legalName && <div>Registered supplier · {d.seller.legalName}</div>}{d.seller.address && <div>{d.seller.address}</div>}
        {d.seller.gstin && <div>GSTIN · {d.seller.gstin}</div>}{d.seller.gstin && /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]/.test(d.seller.gstin) && <div>PAN · {d.seller.gstin.slice(2, 12)}</div>}
        {d.details?.sellerState && <div>Supplier State · {d.details.sellerState}</div>}{d.seller.email && <div>Email · {d.seller.email}</div>}{d.seller.phone && <div>Phone · {d.seller.phone}</div>}
      </div>
      <div className="li-box li-meta"><div><b>Invoice No</b> · {d.number}</div><div><b>Invoice Date</b> · {d.issued || "Pending issue"}</div>
        {d.billingPeriod && <div><b>Billing Period</b> · {d.billingPeriod}</div>}
        {d.due && <div><b>Due Date</b> · {d.due}</div>}<div><b>Document Type</b> · {b2b ? "B2B" : "B2C"}</div>
        {d.details && <><div><b>Place of Supply</b> · {d.details.placeOfSupply}</div><div><b>Reverse Charge</b> · {d.details.reverseCharge ? "Yes" : "No"}</div></>}
        {printControl}
      </div>
    </div>
    {d.details?.irn && <div className="li-box li-note"><b>IRN</b> · {d.details.irn}{d.details.signedQr && <img src={d.details.signedQr} alt="Signed e-invoice QR" width={80} height={80}/>}</div>}
    <div className="li-grid"><div className="li-box"><div className="li-label">Bill To</div><b>{d.buyer.name || "—"}</b>
      {d.buyer.address && <div>{d.buyer.address}</div>}{d.details?.buyerState && <div>{d.details.buyerState}</div>}
      {d.buyer.phone && <div>Phone · {d.buyer.phone}</div>}{d.buyer.email && <div>Email · {d.buyer.email}</div>}{d.buyer.gstin && <div>GSTIN · {d.buyer.gstin}</div>}
    </div><div className="li-box"><div className="li-label">Payment</div><div>Terms · {d.paymentDays != null ? `${d.paymentDays} days` : "—"}</div>
      <div>Reference · {d.paymentRef || "—"}</div>{d.due && <div>Due date · {d.due}</div>}</div></div>
    <div className="li-section">Service and Charge Details</div>
    <table><thead><tr><th>#</th><th>Description</th><th>SAC</th><th>Taxable</th>
      {d.details && intra ? <><th>CGST</th><th>{stateTaxLabel}</th></> : <th>{d.details ? "IGST" : "Tax"}</th>}<th>Total</th></tr></thead>
      <tbody>{[...charges.values()].map((l, i) => {
        const previous = allocatedTax[l.rate] ?? 0;
        allocatedTax[l.rate] = previous + l.tax;
        const cgst = intra ? Math.ceil((previous + l.tax) / 2) - Math.ceil(previous / 2) : 0, sgst = intra ? l.tax - cgst : 0;
        const rate = l.rate / 100;
        return <tr key={`${l.rate}:${l.label}`}><td>{i + 1}</td><td className="li-desc">{l.label}</td>
          <td>{d.details?.sacCode || "—"}</td><td>{money(l.taxable)}</td>
          {d.details && intra ? <><td>{rate / 2}%<br/>{money(cgst)}</td><td>{rate / 2}%<br/>{money(sgst)}</td></> : <td>{rate}%<br/>{money(l.tax)}</td>}
          <td>{money(l.taxable + l.tax)}</td></tr>;
      })}</tbody></table>
    {b2b && d.details && <><div className="li-section">SAC Summary</div><table><thead><tr><th>SAC</th><th>GST rate</th><th>Taxable</th><th>Tax</th></tr></thead><tbody>
      {Object.entries(taxRows).map(([rate, r]) => <tr key={rate}><td>{d.details?.sacCode}</td><td>{Number(rate) / 100}%</td><td>{money(r.taxable)}</td><td>{money(r.tax)}</td></tr>)}
    </tbody></table></>}
    <div className="li-summary"><div>{d.details?.amountInWords && <><b>Amount in words</b><div>{d.details.amountInWords}</div></>}</div>
      <div className="li-box li-totals"><div><span>Subtotal</span><span>{money(d.subtotal)}</span></div>
        {d.details ? intra ? <><div><span>CGST</span><span>{money(d.details.cgst)}</span></div><div><span>{stateTaxLabel}</span><span>{money(d.details.sgst)}</span></div></> : <div><span>IGST</span><span>{money(d.details.igst)}</span></div> : <div><span>Tax</span><span>{money(d.tax)}</span></div>}
        <div className="li-grand"><span>Grand Total</span><span>{money(d.total)}</span></div></div></div>
    {d.bankDetails && <div className="li-box li-note"><div className="li-label">Bank Details</div>
      <div>Account name · {d.bankDetails.accountHolderName || "—"}</div><div>Bank · {d.bankDetails.bankName}</div>
      <div>Account no. · {d.bankDetails.accountNumber}</div><div>IFSC · {d.bankDetails.ifsc || "—"}</div></div>}
    {d.lines.some(l => !!l.insurancePaisa || !!l.extrasPaisa || !!l.deliveryAddress || !!l.pricingNote) && <div className="li-note"><b>Shipment Notes</b>
      {d.lines.filter(l => !!l.insurancePaisa || !!l.extrasPaisa || !!l.deliveryAddress || !!l.pricingNote).map(l => <div key={l.awb}><b>{l.awb}</b>
        {(!!l.insurancePaisa || !!l.extrasPaisa) && <div>Freight {money(l.amountPaisa - (l.insurancePaisa ?? 0) - (l.extrasPaisa ?? 0))} · Insurance {money(l.insurancePaisa ?? 0)} · Additional {money(l.extrasPaisa ?? 0)}</div>}
        {l.deliveryAddress && <div>Delivery · {l.deliveryAddress}</div>}{l.pricingNote && <div>{l.pricingNote}</div>}</div>)}</div>}
    {d.paymentDays != null && <div className="li-note"><b>Payment Terms</b><div>Payment due within {d.paymentDays} days of the invoice date.</div></div>}
    <div className="li-signatures"><div>Customer Signature</div><div>Authorized Signatory · AN Logistics</div></div>
    <div className="li-note"><b>Declaration</b><div>Certified that the particulars given above are true and correct.</div></div>
    <div className="li-footer">AN Logistics · a unit of AN Group</div>
    {!!d.lines.length && <div className="li-note li-annexure"><div className="li-section">Shipment and Charge Calculation Annexure · {d.number}</div>
      <table><thead><tr><th>#</th><th>Reference</th><th>Date / destination</th><th>Chargeable kg</th><th>Rate basis</th>
        <th>Freight</th><th>Insurance</th><th>Surcharge</th><th>Other extras</th></tr></thead>
        <tbody>{d.lines.map((line, i) => {
          const shipment = (d.shipments ?? d.details?.shipments)?.find(s => s.awb === line.awb);
          const freight = line.amountPaisa - (line.insurancePaisa ?? 0) - (line.extrasPaisa ?? 0);
          const hasRateSteps = line.steps != null && line.stepKg != null && line.pricePerStepPaisa != null &&
            line.steps * line.pricePerStepPaisa === freight;
          return <tr key={line.awb}><td>{i + 1}</td><td>{line.awb}</td><td>{shipment?.bookedDate || "—"}<br/>{shipment?.destination || "—"}</td>
            <td>{line.chargeableKg}</td><td>{hasRateSteps ? `${line.steps} × ${line.stepKg} kg @ ${money(line.pricePerStepPaisa!)}` : "Approved quote"}</td>
            <td>{money(freight)}</td><td>{money(line.insurancePaisa ?? 0)}</td><td>{money(shipment?.courierSurchargePaisa ?? 0)}</td>
            <td>{money((line.extrasPaisa ?? 0) - (shipment?.courierSurchargePaisa ?? 0))}</td></tr>;
        })}</tbody></table>
      <table><thead><tr><th>Reference</th><th>Taxable</th><th>GST</th><th>Total</th></tr></thead>
        <tbody>{d.lines.map(line => <tr key={line.awb}><td>{line.awb}</td><td>{money(line.amountPaisa)}</td>
          <td>{line.taxBasisPoints / 100}% · {money(line.taxPaisa)}</td><td>{money(line.amountPaisa + line.taxPaisa)}</td></tr>)}</tbody></table></div>}
  </article>;
}
