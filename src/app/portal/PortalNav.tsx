"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BookOpen, FileText, LogOut, Package, Truck, WalletCards } from "lucide-react";
import { signOutAction } from "@/lib/actions/auth-signout";

const links = [
  { href: "/portal", label: "My orders", icon: Package },
  { href: "/portal/book", label: "Book a shipment", icon: Truck },
  { href: "/portal/wallet", label: "Wallet", icon: WalletCards },
  { href: "/portal/invoices", label: "Invoices", icon: FileText },
  { href: "/guide", label: "Operations guide", icon: BookOpen },
];

export function PortalNav({ userName, managed }: { userName: string; managed: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const visibleLinks = managed
    ? [{ href: "/portal/managed", label: "Managed shipments", icon: Package }, ...links.filter((link) => link.href !== "/portal/book")]
    : links;
  const isActive = (href: string) => pathname === href || (href === "/portal" ? pathname.startsWith("/portal/orders/") : pathname.startsWith(href + "/"));
  const selected = visibleLinks.find((link) => isActive(link.href))?.href ?? "/portal";

  return <>
    <aside className="hidden shrink-0 border-r border-border bg-surface lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:flex-col lg:px-4 lg:py-5">
      <Link href="/portal" aria-label="AN Logistics portal" className="mb-8 inline-flex self-start rounded-xl bg-white px-3 py-1 shadow-sm"><Image src="/an-group-logistics.png" alt="AN Logistics" width={120} height={76} className="h-12 w-auto object-contain" /></Link>
      <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-widest text-ink-3">Client workspace</p>
      <nav className="flex flex-col gap-1" aria-label="Customer navigation">
        {visibleLinks.map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={isActive(href) ? "page" : undefined} className={`flex items-center gap-3 rounded-control px-3 py-2 text-sm font-medium ${isActive(href) ? "bg-accent-soft text-accent" : "text-ink-2 hover:bg-surface-2 hover:text-ink"}`}><Icon className="size-4" />{label}</Link>)}
      </nav>
      <div className="mt-auto border-t border-border pt-4"><p className="truncate px-3 text-sm text-ink">{userName}</p><p className="px-3 text-xs text-ink-3">CUSTOMER</p><form action={signOutAction} className="mt-3"><button type="submit" className="flex w-full items-center gap-2 rounded-control px-3 py-2 text-sm text-ink-2 hover:bg-surface-2"><LogOut className="size-4" />Sign out</button></form></div>
    </aside>
    <header className="border-b border-border bg-surface lg:hidden"><div className="flex min-h-16 items-center gap-3 px-4"><Link href="/portal" aria-label="AN Logistics portal" className="shrink-0 rounded-lg bg-white px-2 py-0.5 shadow-sm"><Image src="/an-group-logistics.png" alt="AN Logistics" width={100} height={64} className="h-10 w-auto object-contain" /></Link><select aria-label="Navigate customer portal" value={selected} onChange={(event) => router.push(event.target.value)} className="min-w-0 flex-1 rounded-control border border-border bg-surface px-3 py-2 text-sm font-medium text-ink">{visibleLinks.map((link) => <option key={link.href} value={link.href}>{link.label}</option>)}</select><form action={signOutAction}><button type="submit" aria-label="Sign out" className="rounded-control p-2 text-ink-2 hover:bg-surface-2"><LogOut className="size-4" /></button></form></div></header>
  </>;
}
