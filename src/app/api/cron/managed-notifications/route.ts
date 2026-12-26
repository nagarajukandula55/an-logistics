import { NextResponse } from "next/server";
import { dispatchManagedNotifications } from "@/lib/managed-notifications";

export const maxDuration = 300;
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (process.env.MANAGED_NOTIFICATIONS_ENABLED !== "true") return NextResponse.json({ enabled: false });
  try { return NextResponse.json(await dispatchManagedNotifications()); }
  catch { return NextResponse.json({ error: "Notification dispatch failed." }, { status: 503 }); }
}
