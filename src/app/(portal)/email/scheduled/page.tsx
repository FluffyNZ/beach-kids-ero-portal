import { EmailShell } from "@/components/email/shell/email-shell";
import { MessageList } from "@/components/email/shell/message-list";
import { getEmailWorkspace, shellCounts } from "@/lib/data/email-workspace";

export const metadata = { title: "Scheduled emails" };
export const dynamic = "force-dynamic";

export default async function ScheduledPage({ searchParams }: { searchParams: { attention?: string } }) {
  const w = await getEmailWorkspace();
  const counts = await shellCounts(w);
  const attention = searchParams.attention === "1";
  return (
    <EmailShell tab="scheduled" attention={attention} counts={counts}>
      {attention ? (
        <MessageList view="attention" groups={w.attention.filter((g) => g.attention?.list === "scheduled")} />
      ) : (
        <>
          <p className="text-sm text-charcoal/70">New Zealand time. Each sends on its own, even if nobody is logged in. Open one to change the time or take it off the schedule.</p>
          <MessageList view="scheduled" groups={w.scheduled} />
        </>
      )}
    </EmailShell>
  );
}
