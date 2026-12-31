import { FinancePage } from "@/components/finances/finance-page";
import { PaymentMatching } from "@/components/finances/payment-matching";
import { getMatchPaymentsData } from "@/lib/data/fee-payments";

export const metadata = { title: "Payments" };

export const dynamic = "force-dynamic";

export default async function MatchPaymentsPage({ searchParams }: { searchParams: { view?: string } }) {
  const data = await getMatchPaymentsData();

  return (
    <FinancePage
      title="Payments"
      description="Match payments: money received into the bank account, read from Xero. Suggestions only. Nothing is credited to a family until you approve it, and an expected automatic payment isn't counted until it arrives."
    >
      {!data.canApprove ? (
        <p role="note" className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal">
          Only the authorised Fees approver can see bank payments and approve matches. The bank account is also used for other income, so its
          transactions aren&apos;t shown to other logins.
        </p>
      ) : !data.ready ? (
        <p role="alert" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal">
          Match payments needs the 0088 database update (fee payment matching) applied in Supabase first.
        </p>
      ) : (
        <PaymentMatching data={data} initialView={searchParams.view} />
      )}
    </FinancePage>
  );
}
