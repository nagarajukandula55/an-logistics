import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { renderBrandedEmail } from "@/lib/branded-email";
import { escapeTelegramHtml, notifyOpsTelegram } from "@/lib/telegram";
import { AgreementStatus, TelegramNotificationEvent } from "@prisma/client";

// Daily reminder for Agreements coming up for renewal - scheduled via
// .github/workflows/operations-scheduled.yml. Notifies AGREEMENTS_NOTIFY_EMAIL and the
// AGREEMENT_RENEWAL_DUE Telegram group (Settings -> Telegram notifications)
// for any SIGNED agreement whose renewalDate falls within the next 30 days.
// renewalReminderSentAt is written only after configured channels succeed;
// failed deliveries are returned for the next scheduled retry.
const REMINDER_WINDOW_DAYS = 30;

export async function GET(req: Request) {
  const authHeader = req.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const windowEnd = new Date(Date.now() + REMINDER_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const dueAgreements = await prisma.agreement.findMany({
    where: {
      status: AgreementStatus.SIGNED,
      renewalDate: { not: null, lte: windowEnd },
      renewalReminderSentAt: null,
    },
    include: { customer: true },
    take: 100,
  });

  const internalEmail = process.env.AGREEMENTS_NOTIFY_EMAIL;
  let notified = 0;
  const failed: string[] = [];

  for (const agreement of dueAgreements) {
    const emailSent = !internalEmail || await sendEmail({
        to: internalEmail,
        subject: `Agreement renewal due — ${agreement.customer.name}`,
        html: renderBrandedEmail({ label: "Agreement renewal reminder", recipientName: "Operations team", heading: "Agreement renewal due", paragraphs: [`The ${agreement.kind} agreement with ${agreement.customer.name} is due for renewal on ${agreement.renewalDate!.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}.`, "Please contact the customer to review commercial terms and arrange the updated agreement for signature."] }),
      });
    let telegramSent = false;
    try {
      await notifyOpsTelegram(
        TelegramNotificationEvent.AGREEMENT_RENEWAL_DUE,
        `Agreement renewal due - <b>${escapeTelegramHtml(agreement.customer.name)}</b> (${agreement.kind}), due ${agreement.renewalDate!.toDateString()}.`,
      );
      telegramSent = true;
    } catch (error) {
      console.error(`[notifications] renewal Telegram alert failed for agreement ${agreement.id}:`, error);
    }
    if (!emailSent || !telegramSent) {
      failed.push(agreement.id);
      continue;
    }
    await prisma.agreement.update({
      where: { id: agreement.id },
      data: { renewalReminderSentAt: new Date() },
    });
    notified++;
  }

  return NextResponse.json({ checked: dueAgreements.length, notified, failed });
}
