import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getPaymentInstructionsConfig } from "@/lib/integration-settings";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody } from "@/components/ui/Card";
import { PaymentInstructionsForm } from "./PaymentInstructionsForm";

export default async function PaymentSettingsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/orders");
  const config = await getPaymentInstructionsConfig();
  return <div className="space-y-6">
    <PageHeader eyebrow="Settings" title="Partner payment instructions" description="Manage the bank and UPI details shown in the My Biz Flow payment claim process." />
    <Card><CardBody className="space-y-4"><p className="text-sm text-ink-2">Status: {config.source === "missing" ? "Needs setup" : "Configured"} · Source: {config.source}. The complete account number is never displayed here.</p>
      <PaymentInstructionsForm current={{ beneficiary: config.beneficiary, bankName: config.bankName, ifsc: config.ifsc, upiId: config.upiId, accountLastFour: config.accountNumber.slice(-4) }}/>
    </CardBody></Card>
  </div>;
}
