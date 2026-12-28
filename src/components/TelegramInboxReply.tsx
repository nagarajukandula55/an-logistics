"use client";
import { useActionState } from "react";
import { replyToManagedTelegram } from "@/lib/actions/managed-telegram-reply";
import { Button } from "@/components/ui/Button";

export function TelegramInboxReply({ messageId }: { messageId: string }) {
  const [state, action, pending] = useActionState(replyToManagedTelegram, { ok: false });
  return <form action={action} className="space-y-2"><input type="hidden" name="messageId" value={messageId}/>
    <label className="block text-sm">Reply in Telegram<textarea name="text" className="input mt-1 w-full" required maxLength={2000}/></label>
    <Button type="submit" loading={pending}>Send reply</Button>
    {state.message && <p role="status" className="text-sm text-success">{state.message}</p>}{state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
  </form>;
}
