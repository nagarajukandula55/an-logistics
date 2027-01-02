"use client";

import { useState, useTransition } from "react";
import { OrderStatus } from "@prisma/client";
import { advanceOrderStatusAction } from "@/lib/actions/orders";
import { ORDER_NEXT_STATUS } from "@/lib/order-status-transitions";
import { Button } from "@/components/ui/Button";
import { orderStatusLabel } from "@/components/ui/Badge";

export function StatusControls({ orderId, currentStatus, cancellationBlocked = false }: { orderId: string; currentStatus: OrderStatus; cancellationBlocked?: boolean }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const next = (ORDER_NEXT_STATUS[currentStatus] ?? []).filter(status => status !== OrderStatus.CANCELLED || !cancellationBlocked);

  if (next.length === 0) {
    return <p className="text-sm text-ink-3">{cancellationBlocked ? "Courier booking or wallet charge exists. Reconcile the provider cancellation and customer refund before closing this shipment." : "No further actions."}</p>;
  }

  function handleAdvance(status: OrderStatus) {
    setError(null);
    const fd = new FormData();
    fd.set("orderId", orderId);
    fd.set("status", status);
    startTransition(async () => {
      try {
        await advanceOrderStatusAction(fd);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not update status");
      }
    });
  }

  return (
    <div className="flex flex-col gap-2">
      {next.map((status) => (
        <Button
          key={status}
          variant={status === "CANCELLED" || status === "FAILED" ? "danger" : "primary"}
          onClick={() => handleAdvance(status)}
          loading={pending}
        >
          Mark {orderStatusLabel(status)}
        </Button>
      ))}
      {cancellationBlocked && <p className="text-xs text-ink-3">Cancellation needs courier and wallet reconciliation before this shipment can be closed.</p>}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}
