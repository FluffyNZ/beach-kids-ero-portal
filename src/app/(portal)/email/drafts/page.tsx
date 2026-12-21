import { EmailShell } from "@/components/email/shell/email-shell";
import { MessageList } from "@/components/email/shell/message-list";
import { businessDraftGroups, getEmailWorkspace, shellCounts } from "@/lib/data/email-workspace";
import { listInboxDrafts } from "@/lib/actions/inbox-drafts";

export const metadata = { title: "Email drafts" };
export const dynamic = "force-dynamic";

export default async function DraftsPage({ searchParams }: { searchParams: { attention?: string; notice?: string } }) {
  const [ws, business] = await Promise.all([getEmailWorkspace(), listInboxDrafts().catch(() => [])]);
  // Your own saved business drafts sit with the centre drafts, newest first (one row each).
  const w = { ...ws, drafts: [...ws.drafts, ...businessDraftGroups(business)].sort((a, b) => (a.at < b.at ? 1 : -1)) };
  const counts = await shellCounts(w);
  const attention = searchParams.attention === "1";
  return (
    <EmailShell tab="drafts" attention={attention} counts={counts}>
      {searchParams.notice === "returned" && (
        <p role="status" className="rounded-xl bg-status-readyBg px-4 py-3 text-sm text-charcoal" data-returned>
          Returned to Drafts. It won&apos;t send until it&apos;s reviewed and approved again.
        </p>
      )}
      {attention ? <MessageList view="attention" groups={w.attention.filter((g) => g.attention?.list === "drafts")} /> : <MessageList view="drafts" groups={w.drafts} bulk />}
    </EmailShell>
  );
}
