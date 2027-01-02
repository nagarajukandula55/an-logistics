import Link from "next/link";
import { z } from "zod";
import { fetchBizDirectory, getBizDirectoryPartner } from "@/lib/biz-flow-directory";
import { prisma } from "@/lib/prisma";
import { ImportBizFlowPartnerForm } from "@/components/ImportBizFlowPartnerForm";

const listSchema = z.object({ partners: z.array(z.object({ id: z.string(), businessName: z.string(), businessEmail: z.string() })),
  nextCursor: z.string().nullable() });
export async function BizFlowPartnerDirectory({ search, cursor, partner }: { search?: string; cursor?: string; partner?: string }) {
  const q = (search ?? "").slice(0, 100);
  const data = await (async () => {
    try {
      const list = listSchema.parse(await fetchBizDirectory({ search: q, cursor }));
      const selected = partner ? await getBizDirectoryPartner(partner) : null;
      const connected = selected ? await prisma.bizFlowConnection.findUnique({ where: { partnerRef: selected.id },
        select: { status: true, customer: { select: { logisticsId: true } } } }) : null;
      return { list, selected, connected };
    } catch {
      return null;
    }
  })();
  if (!data) return <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section">My Biz Flow directory</h2>
    <p role="alert" className="text-sm">Directory unavailable. Check the My Biz Flow HTTPS URL, shared integration key and deployed partner profile.</p></section>;
  const { list, selected, connected } = data;
  const href = (id?: string, next?: string) => {
    const params = new URLSearchParams();
    if (q) params.set("search", q);
    if (id) params.set("partner", id);
    if (next) params.set("cursor", next);
    return "/biz-flow-partners?" + params.toString();
  };
  return <section className="space-y-3 rounded-card border border-border bg-surface p-5">
      <h2 className="h-section">Import a My Biz Flow partner</h2>
      <p className="text-sm">Search existing partners, review their profile, then create a linked Logistics account. They can use either portal.</p>
      <form action="/biz-flow-partners" className="flex gap-2"><input className="input" name="search" defaultValue={q} placeholder="Partner ID, business or email"/>
        <button className="rounded-control border border-border px-3">Search</button></form>
      {!list.partners.length && <p className="text-sm">No active partners found.</p>}
      <ul className="space-y-1">{list.partners.map(p => <li key={p.id}><Link className="text-accent underline text-sm" href={href(p.id)}>
        {p.id} · {p.businessName} · {p.businessEmail}</Link></li>)}</ul>
      {list.nextCursor && <Link className="text-accent underline text-sm" href={href(undefined, list.nextCursor)}>Next partners</Link>}
      {selected && <div className="space-y-3 border-t border-border pt-3">
        <h3 className="font-semibold">{selected.businessName} · {selected.id}</h3>
        <p className="text-sm">{selected.businessEmail} · {selected.businessContact}</p>
        <p className="text-sm">{selected.addressLine}, {selected.city}, {selected.state} {selected.pincode}</p>
        <p className="text-sm">GSTIN · {selected.gstin || "Not provided"}</p>
        {connected ? <p className="text-sm">Already connected · {connected.status} · {connected.customer?.logisticsId ?? "ID pending"}. Manage the connection below.</p> :
          <ImportBizFlowPartnerForm partnerId={selected.id}/>}
      </div>}
    </section>;
}
