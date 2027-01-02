import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getIntegrationStatus, getPaymentInstructionsConfig } from "@/lib/integration-settings";
import { PageHeader } from "@/components/ui/PageHeader";

const groups = [
  { title: "Shipping operations", items: [
    { label: "Courier connections and credentials", href: "/couriers", detail: "Set up each courier, service coverage, and rate cards." },
    { label: "Coverage and delivery times", href: "/tat", detail: "Review and edit route delivery estimates." },
    { label: "Customer accounts and wallet", href: "/tenants", detail: "Manage account access, pickup details, keys, and balances." },
    { label: "Rates and pricing", href: "/pricing", detail: "Manage selling rates and pricing strategy." },
  ] },
  { title: "Documents and communication", items: [
    { label: "Agreement templates", href: "/onboarding", detail: "Create versioned terms and prepare agreements." },
    { label: "Document templates", href: "/documents", detail: "Manage document templates." },
    { label: "Partner payment instructions", href: "/settings/payment", detail: "Set the bank and UPI details used for payment claims." },
    { label: "Email and Telegram", href: "/settings/integrations", detail: "Save credentials and send connection tests." },
    { label: "Telegram event routing", href: "/settings/telegram-notifications", detail: "Choose which events go to each operations group." },
  ] },
];

export default async function SettingsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/orders");
  const [integration, payment] = await Promise.all([getIntegrationStatus(), getPaymentInstructionsConfig()]);
  const checks = [
    { label: "Email", ready: integration.email.configured, href: "/settings/integrations" },
    { label: "Telegram", ready: integration.telegram.configured, href: "/settings/integrations" },
    { label: "Zoho Sign", ready: Boolean(process.env.ZOHO_SIGN_CLIENT_ID && process.env.ZOHO_SIGN_CLIENT_SECRET && process.env.ZOHO_SIGN_REFRESH_TOKEN), href: null },
    { label: "Google Drive", ready: Boolean(process.env.GOOGLE_DRIVE_CLIENT_ID && process.env.GOOGLE_DRIVE_CLIENT_SECRET && process.env.GOOGLE_DRIVE_REFRESH_TOKEN && process.env.GOOGLE_DRIVE_FOLDER_ID), href: null },
    { label: "Tracking scheduler", ready: Boolean(process.env.CRON_SECRET), href: null },
    { label: "Managed invoices / ANy Pay", ready: Boolean(process.env.AN_ACCOUNTING_URL?.trim() && process.env.AN_ACCOUNTING_API_KEY?.trim() && process.env.AN_ACCOUNTING_BUSINESS_ID?.trim()), href: null },
    { label: "Legacy invoice accounting sync", ready: Boolean(process.env.ACCOUNTING_API_URL?.trim() && process.env.ACCOUNTING_API_KEY?.trim()), href: null },
    { label: "Central wallet", ready: Boolean(process.env.WALLET_API_URL && process.env.WALLET_API_KEY), href: null },
    { label: "Payment instructions", ready: payment.source !== "missing", href: "/settings/payment" },
  ];
  return <div className="space-y-6">
    <PageHeader eyebrow="Administration" title="Settings" description="Find the controls used to run AN Logistics and check which external connections are ready." />
    <section className="rounded-card border border-border bg-surface p-5"><h2 className="h-section">Connection status</h2><p className="mt-2 text-sm text-ink-2">A configured credential still needs a successful connection test before use.</p><div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{checks.map(check => <div key={check.label} className="rounded-control border border-border p-3 text-sm"><div className="flex items-center justify-between gap-2"><strong>{check.label}</strong><span className={check.ready ? "text-success" : "text-warning"}>{check.ready ? "Configured" : "Needs setup"}</span></div>{check.href ? <Link href={check.href} className="mt-2 inline-block text-accent underline">Open settings</Link> : <p className="mt-2 text-xs text-ink-3">Deployment configuration</p>}</div>)}</div></section>
    {groups.map(group => <section key={group.title} className="rounded-card border border-border bg-surface p-5"><h2 className="h-section">{group.title}</h2><div className="mt-4 grid gap-3 sm:grid-cols-2">{group.items.map(item => <Link key={item.href} href={item.href} className="rounded-control border border-border p-4 hover:border-accent hover:bg-surface-2"><strong className="text-accent">{item.label} →</strong><p className="mt-1 text-sm text-ink-2">{item.detail}</p></Link>)}</div></section>)}
    <section className="rounded-card border border-warning/40 bg-surface p-5"><h2 className="h-section">Deployment-only settings</h2><p className="mt-2 text-sm text-ink-2">Company and invoice identity, Zoho Sign, Google Drive, accounting, the wallet connection, and scheduled jobs still require deployment changes. They are shown here for visibility but cannot yet be edited from this page.</p></section>
  </div>;
}
