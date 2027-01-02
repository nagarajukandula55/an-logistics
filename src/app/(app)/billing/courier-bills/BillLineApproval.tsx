"use client";

import { useState, useTransition } from "react";
import { approveCourierBillLineAction } from "@/lib/actions/courier-billing-review";
import { Button } from "@/components/ui/Button";

export function BillLineApproval({ orderId, proposed }: { orderId: string; proposed: number }) {
  const [amount, setAmount] = useState(String(proposed));
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  return <div className="flex min-w-44 flex-col gap-1"><label className="text-xs" htmlFor={`bill-${orderId}`}>Final customer ₹</label><input id={`bill-${orderId}`} type="number" min="0" max="10000000" step="0.01" value={amount} onChange={event => setAmount(event.target.value)} className="w-32 rounded-control border border-border p-2 text-sm" /><Button type="button" size="sm" loading={pending} onClick={() => { const form = new FormData(); form.set("orderId", orderId); form.set("approvedCustomerAmount", amount); startTransition(async () => { const result = await approveCourierBillLineAction(form); setMessage(result.ok ? "Approved" : result.error ?? "Could not approve"); }); }}>Approve amount</Button>{message && <p role="status" className="text-xs">{message}</p>}</div>;
}
