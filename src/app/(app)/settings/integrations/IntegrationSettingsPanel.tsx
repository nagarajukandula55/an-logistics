"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { saveEmailIntegrationAction, saveTelegramIntegrationAction, testResendIntegrationAction, testTelegramIntegrationAction, configureTelegramWebhookAction, checkTelegramConnectionAction, migrateShipmentDocumentsToDriveAction, migrateInvoiceQrToDriveAction } from "@/lib/actions/admin-integrations";

type Status = {
  drive: { configured: boolean; missingVariables: string[] };
  email: { configured: boolean; source: string; sender: string; hasApiKey: boolean; hasReplyTo: boolean };
  telegram: { configured: boolean; source: string; botUsername: string; hasToken: boolean; hasWebhookSecret: boolean; opsGroupChatId: string };
};

export function IntegrationSettingsPanel({ status, webhookUrl }: { status: Status; webhookUrl: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const [emailRecipient, setEmailRecipient] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function run(action: () => Promise<{ ok: boolean; error?: string; message?: string }>) {
    setMessage(""); setError("");
    start(async () => {
      const result = await action();
      if (!result.ok) setError(result.error ?? "Action failed");
      else { setMessage(result.message ?? "Saved or tested successfully."); router.refresh(); }
    });
  }

  return <div className="flex flex-col gap-8">
    <section className="flex flex-col gap-3">
      <h3 className="font-semibold text-ink">Google Drive document storage</h3>
      <p className={`text-sm ${status.drive.configured ? "text-success" : "text-danger"}`}>Status: {status.drive.configured ? "Configured in this deployment" : `Not configured in this deployment. Missing: ${status.drive.missingVariables.join(", ")}. Add these variables to this deployment environment in Vercel, then redeploy.`}</p>
      <p className="text-sm text-ink-2">New shipment documents are saved to the configured Drive folder. Migrate up to three older database files per run. Copies are verified before database bytes are removed.</p>
      <div className="flex flex-wrap gap-2"><Button type="button" variant="secondary" loading={pending} disabled={!status.drive.configured} onClick={() => run(() => migrateShipmentDocumentsToDriveAction())}>Migrate and verify older documents</Button>
        <Button type="button" variant="secondary" loading={pending} disabled={!status.drive.configured} onClick={() => run(() => migrateInvoiceQrToDriveAction())}>Migrate and verify invoice QR images</Button></div>
    </section>
    <section className="flex flex-col gap-4">
      <div><h3 className="font-semibold text-ink">Resend email</h3><p className="text-sm text-ink-2">Use Resend for agreements, notifications, and custom customer emails to any valid recipient address.</p></div>
      <form action={(fd) => run(() => saveEmailIntegrationAction(fd))} className="grid gap-3 sm:grid-cols-2">
        <Field label="Resend API key" htmlFor="resendApiKey" hint={status.email.hasApiKey ? "A key is already stored or supplied by the environment. Leave blank to keep it." : "Stored encrypted; never shown again."}><Input id="resendApiKey" name="resendApiKey" type="password" autoComplete="new-password" /></Field>
        <Field label="From address" htmlFor="emailFrom" hint="Use a domain verified in Resend."><Input id="emailFrom" name="emailFrom" defaultValue={status.email.sender} placeholder="AN Logistics <noreply@example.com>" /></Field>
        <Field label="Reply-to address" htmlFor="emailReplyTo"><Input id="emailReplyTo" name="emailReplyTo" type="email" /></Field>
        <div className="flex flex-wrap items-end gap-3"><label className="text-sm"><input type="checkbox" name="clearResendApiKey" value="true" /> Clear stored key</label><label className="text-sm"><input type="checkbox" name="clearEmailReplyTo" value="true" /> Clear reply-to</label></div>
        <div className="sm:col-span-2 flex flex-wrap gap-2"><Button type="submit" loading={pending}>Save Resend settings</Button><Input aria-label="Test recipient" value={emailRecipient} onChange={(e) => setEmailRecipient(e.target.value)} placeholder="test recipient email" /><Button type="button" variant="secondary" loading={pending} disabled={!emailRecipient} onClick={() => run(() => testResendIntegrationAction(emailRecipient))}>Send test email</Button></div>
      </form>
      <p className="text-xs text-ink-3">Status: {status.email.configured ? "Configured" : "Not configured"} · Source: {status.email.source}</p>
    </section>
    <section className="flex flex-col gap-4 border-t border-border pt-6">
      <div><h3 className="font-semibold text-ink">Telegram</h3><p className="text-sm text-ink-2">Configure the bot used for customer, tenant, and internal operations notifications.</p></div>
      <form action={(fd) => run(() => saveTelegramIntegrationAction(fd))} className="grid gap-3 sm:grid-cols-2">
        <Field label="Bot token" htmlFor="botToken" hint={status.telegram.hasToken ? "Already configured. Leave blank to keep it." : "Stored encrypted; never shown again."}><Input id="botToken" name="botToken" type="password" autoComplete="new-password" /></Field>
        <Field label="Bot username" htmlFor="botUsername"><Input id="botUsername" name="botUsername" defaultValue={status.telegram.botUsername} placeholder="an_logistics_bot" /></Field>
        <Field label="Webhook secret" htmlFor="webhookSecret" hint={status.telegram.hasWebhookSecret ? "Already configured. Leave blank to keep it." : "Use a long random value."}><Input id="webhookSecret" name="webhookSecret" type="password" autoComplete="new-password" /></Field>
        <Field label="Operations group chat id" htmlFor="opsGroupChatId"><Input id="opsGroupChatId" name="opsGroupChatId" defaultValue={status.telegram.opsGroupChatId} placeholder="-1001234567890" /></Field>
        <div className="flex flex-wrap items-end gap-3"><label className="text-sm"><input type="checkbox" name="clearBotToken" value="true" /> Clear stored bot token</label><label className="text-sm"><input type="checkbox" name="clearWebhookSecret" value="true" /> Clear webhook secret</label><label className="text-sm"><input type="checkbox" name="clearOpsGroupChatId" value="true" /> Clear operations chat</label></div>
        <div className="sm:col-span-2 flex flex-wrap gap-2"><Button type="submit" loading={pending}>Save Telegram settings</Button><Button type="button" variant="secondary" loading={pending} onClick={() => run(() => testTelegramIntegrationAction())}>Send Telegram test</Button><Button type="button" variant="secondary" loading={pending} onClick={() => run(() => configureTelegramWebhookAction())}>Set webhook</Button><Button type="button" variant="secondary" loading={pending} onClick={() => run(() => checkTelegramConnectionAction())}>Check bot and webhook</Button></div>
      </form>
      <div className="rounded-control border border-border bg-surface-2 p-3 text-xs text-ink-2"><p className="font-medium text-ink">Webhook URL</p><p className="mt-1 break-all font-mono">{webhookUrl}</p><p className="mt-1">Save the bot token and webhook secret, then choose “Set webhook”.</p></div>
      <p className="text-xs text-ink-3">Status: {status.telegram.configured ? "Configured" : "Not configured"} · Source: {status.telegram.source}</p>
    </section>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}{message && <p role="status" className="text-sm text-success">{message}</p>}
  </div>;
}
