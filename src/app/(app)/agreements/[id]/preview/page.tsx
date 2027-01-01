import { notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdminPage } from "@/lib/onboarding";
import { renderAgreementTemplateHtml } from "@/lib/quotation-html";
import { renderRateMatrixHtml } from "@/lib/rate-matrix-html";

export default async function Preview({ params }: { params: Promise<{ id: string }> }) {
  await requireOnboardingAdminPage();
  const { id } = await params;
  const a = await prisma.agreement.findUnique({ where: { id }, include: { customer: true, documentTemplate: true, sellRateCard: { include: { slabs: true, courierPartner: true } } } });
  if (!a) notFound();
  const rows = (Array.isArray(a.rateSnapshot) ? a.rateSnapshot : []) as { zone: string; minWeightKg: number; maxWeightKg: number; price: number }[];
  const rendered = a.documentTemplate ? renderAgreementTemplateHtml({ templateHtml: a.documentTemplate.html, title: a.title || "Shipping agreement", customerName: a.customer.name, courierName: a.sellRateCard?.courierPartner?.name || "Courier", referenceNumber: a.id, effectiveDate: a.sellRateCard?.effectiveFrom.toISOString().slice(0, 10), terms: a.termsSnapshot || "", rates: rows }) : null;
  return <article className="max-w-4xl mx-auto bg-surface border border-border rounded-xl p-8 space-y-6 print:border-0"><Link className="text-accent print:hidden" href="/agreements">Agreement list</Link><p className="text-xs text-ink-3 print:hidden">Review the revised, finalized customer rate card here and ensure the separately supplied signing PDF contains the same table before sending it for signature.</p>{rendered ? <div dangerouslySetInnerHTML={{ __html: rendered }} /> : <><p className="eyebrow">{a.status} - {a.templateVersion}</p><h1 className="h-page">{a.title || "Shipping agreement"}</h1><p>Partner: {a.customer.name}<br />{a.customer.address}<br />Signatory: {a.signerName} - {a.signerEmail}</p><p className="whitespace-pre-wrap leading-relaxed">{a.termsSnapshot || "This legacy agreement uses an externally prepared document."}</p><h2 className="h-section">Confirmed commercial schedule - INR</h2><p>Effective from: {a.sellRateCard?.effectiveFrom.toISOString().slice(0, 10) || "As specified in document"}</p><div dangerouslySetInnerHTML={{ __html: renderRateMatrixHtml(rows) }} /></>}</article>;
}
