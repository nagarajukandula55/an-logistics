import { redirect } from "next/navigation";
import { requireTenantSession } from "@/lib/tenant";
import { PageHeader } from "@/components/ui/PageHeader";
import { TrackingImportForm } from "./TrackingImportForm";

export default async function TrackingImportPage() {
  const { isStaff } = await requireTenantSession();
  if (!isStaff) redirect("/orders");
  return <div className="flex flex-col gap-5">
    <PageHeader eyebrow="Operations" title="Import courier tracking" description="Review daily courier updates before publishing them to customer tracking." />
    <TrackingImportForm />
    <p className="text-sm text-ink-2">Delivered and failed shipments are closed by the import. Returns and cancellations require separate operations review.</p>
  </div>;
}
