import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { EmailSignatures } from "@/components/settings/email-signatures";
import { getSignaturesPage } from "@/lib/data/email-signatures";

export const metadata = { title: "Email signatures" };
export const dynamic = "force-dynamic";

// Settings → Email signatures (0136): the centre signature, mailbox
// defaults and each staff member's own, for emails sent from the Business
// Inbox. Admins manage them all; staff with inbox access their own.
export default async function EmailSignaturesPage() {
  const data = await getSignaturesPage();
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <Link href="/settings" className="self-start text-sm font-medium text-lilac-700 underline-offset-2 hover:underline">
        ← Settings
      </Link>
      <PageHeader title="Email signatures" description="Formatted signatures for emails sent from the Business Inbox: the centre's, each mailbox's default and each person's own." />
      {data.state === "not_authorised" && (
        <p role="note" className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" data-signatures-refused>
          Email signatures are for admins and staff who can send from the Business Inbox.
        </p>
      )}
      {data.state === "needs_update" && (
        <p role="alert" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal" data-signatures-needs-update>
          Email signatures need database update 0136 applied in Supabase first.
        </p>
      )}
      {data.state === "error" && (
        <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          Email signatures couldn&apos;t be loaded. Refresh the page to try again.
        </p>
      )}
      {data.state === "ready" && <EmailSignatures data={data} />}
    </div>
  );
}
