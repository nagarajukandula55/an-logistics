"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Truck, Package, Users, LogOut, Handshake, ShieldCheck, Building2, Receipt, LayoutDashboard, Tag, FileSignature, Send, PanelLeftClose, PanelLeftOpen, FileChartColumn, Files, Clock3, BookOpen } from "lucide-react";
import { cn } from "@/lib/cn";
import { signOutAction } from "@/lib/actions/auth-signout";
import { canManageClientOperations } from "@/lib/managed-roles";

const LINKS = [
  { href: "/dashboard", label: "Home", icon: LayoutDashboard },
  { href: "/orders", label: "Shipments", icon: Package },
  { href: "/dispatch", label: "Dispatch", icon: Truck },
  { href: "/couriers", label: "Courier partners", icon: Handshake },
  { href: "/pricing", label: "Rate cards", icon: Tag },
  { href: "/tat", label: "Coverage & delivery times", icon: Clock3 },
  { href: "/drivers", label: "Drivers", icon: Users },
  { href: "/vehicles", label: "Vehicles", icon: Truck },
];

const ADMIN_LINKS = [
  { href: "/onboarding", label: "Partner applications", icon: Handshake },
  { href: "/documents", label: "Documents", icon: Files },
  { href: "/quotations", label: "Quotations", icon: FileChartColumn },
  { href: "/admin-emails", label: "Customer emails", icon: Send },
  { href: "/agreements", label: "Agreements", icon: FileSignature },
  { href: "/users", label: "Team", icon: ShieldCheck },
  { href: "/tenants", label: "Client accounts", icon: Building2 },
  { href: "/billing/invoices", label: "Billing", icon: Receipt },
  { href: "/billing/managed-courier-bills", label: "Managed courier bills", icon: Receipt },
];

const SETTINGS_LINKS = [
  { href: "/settings", label: "Settings overview", icon: ShieldCheck },
  { href: "/settings/integrations", label: "Email & Telegram setup", icon: Send },
  { href: "/settings/telegram-notifications", label: "Telegram event routing", icon: Send },
];

function NavLinks({ links, collapsed }: { links: typeof LINKS; collapsed: boolean }) {
  const pathname = usePathname();
  return <nav className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">{links.map(({ href, label, icon: Icon }) => {
    const active = pathname === href || (href !== "/settings" && pathname.startsWith(href + "/"));
    return <Link key={href} href={href} title={collapsed ? label : undefined} className={cn("flex shrink-0 items-center gap-3 rounded-control px-3 py-2 text-sm font-medium transition-colors", collapsed && "justify-center", active ? "bg-accent-soft text-accent" : "text-ink-2 hover:bg-surface-2 hover:text-ink")}><Icon className="size-4" />{!collapsed && label}</Link>;
  })}</nav>;
}

function MobileNav({ links }: { links: typeof LINKS }) {
  const pathname = usePathname();
  const router = useRouter();
  const selected = links.filter(link => pathname === link.href || pathname.startsWith(link.href + "/")).sort((a, b) => b.href.length - a.href.length)[0]?.href ?? "/dashboard";
  return <select aria-label="Navigate operations" value={selected} onChange={event => router.push(event.target.value)} className="w-full min-w-0 rounded-control border border-border bg-surface px-3 py-2 text-sm font-medium text-ink">
    {links.map(link => <option key={link.href} value={link.href}>{link.label}</option>)}
  </select>;
}

export function AppNav({ userName, role, internal, accountingReviewer }: { userName: string; role: string; internal: boolean; accountingReviewer: boolean }) {
  const [collapsed, setCollapsed] = useState(false);
  const operationsLinks = internal && canManageClientOperations(role) ? [{ href: "/booking-requests", label: "Booking requests", icon: Files }, { href: "/telegram-inbox", label: "Telegram inbox", icon: Send }, { href: "/client-operations", label: "Managed clients", icon: Building2 }] : [];
  const accountingLinks = accountingReviewer ? [{ href: "/accounting-invoice-review", label: "Accounting invoice review", icon: Receipt }] : [];
  const guideLink = [{ href: "/guide", label: "Operations guide", icon: BookOpen }];
  const allLinks = role === "ADMIN" ? [...LINKS, ...operationsLinks, ...accountingLinks, ...ADMIN_LINKS, ...(internal ? SETTINGS_LINKS : []), ...guideLink] : [...LINKS, ...operationsLinks, ...accountingLinks, ...guideLink];
  return <>
    <aside className={cn("hidden shrink-0 border-r border-border bg-surface transition-[width] lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:overflow-y-auto lg:py-5", collapsed ? "w-20 px-3" : "w-64 px-4")}>
      <div className={cn("mb-8 flex items-center", collapsed ? "justify-center" : "justify-between")}><Link href="/dashboard" aria-label="AN Logistics dashboard" className="inline-flex rounded-xl bg-white px-3 py-1 shadow-sm"><Image src="/an-group-logistics.png" alt="AN Logistics" width={120} height={76} className={cn("h-12 w-auto object-contain", collapsed && "h-10 w-12 object-cover object-left")} /></Link>{!collapsed && <button type="button" onClick={() => setCollapsed(true)} className="rounded-control p-2 text-ink-3 hover:bg-surface-2" title="Collapse navigation"><PanelLeftClose className="size-4" /></button>}</div>
      {collapsed && <button type="button" onClick={() => setCollapsed(false)} className="mb-4 self-center rounded-control p-2 text-ink-3 hover:bg-surface-2" title="Expand navigation"><PanelLeftOpen className="size-4" /></button>}
      {!collapsed && <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-widest text-ink-3">Operations</p>}
      <NavLinks links={LINKS} collapsed={collapsed} />
      <NavLinks links={operationsLinks} collapsed={collapsed} />
      <NavLinks links={accountingLinks} collapsed={collapsed} />
      {role === "ADMIN" && <>
        {!collapsed && <p className="mb-2 mt-6 px-3 text-[10px] font-semibold uppercase tracking-widest text-ink-3">Administration</p>}
        <NavLinks links={ADMIN_LINKS} collapsed={collapsed} />
        {internal && <>{!collapsed && <p className="mb-2 mt-6 px-3 text-[10px] font-semibold uppercase tracking-widest text-ink-3">Settings</p>}
        <NavLinks links={SETTINGS_LINKS} collapsed={collapsed} /></>}
      </>}
      <NavLinks links={guideLink} collapsed={collapsed} />
      <div className="mt-auto border-t border-border pt-4">{!collapsed && <><p className="truncate px-3 text-sm text-ink">{userName}</p><p className="px-3 text-xs text-ink-3">{role}</p></>}<form action={signOutAction} className="mt-3"><button type="submit" className={cn("flex w-full items-center gap-2 rounded-control px-3 py-2 text-sm text-ink-2 hover:bg-surface-2", collapsed && "justify-center")} title="Sign out"><LogOut className="size-4" />{!collapsed && "Sign out"}</button></form></div>
    </aside>
    <header className="border-b border-border bg-surface lg:hidden"><div className="flex min-h-16 items-center gap-3 px-4"><Link href="/dashboard" aria-label="AN Logistics dashboard" className="shrink-0 rounded-lg bg-white px-2 py-0.5 shadow-sm"><Image src="/an-group-logistics.png" alt="AN Logistics" width={100} height={64} className="h-10 w-auto object-contain" /></Link><div className="min-w-0 flex-1"><MobileNav links={allLinks} /></div><form action={signOutAction}><button type="submit" className="rounded-control p-2 text-ink-2 hover:bg-surface-2" title="Sign out" aria-label="Sign out"><LogOut className="size-4" /></button></form></div></header>
  </>;
}
