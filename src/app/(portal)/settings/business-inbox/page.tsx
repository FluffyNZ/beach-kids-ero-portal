import Link from "next/link";
import { getInboxSettings } from "@/lib/data/inbox";
import { PageHeader } from "@/components/ui/page-header";
import { InboxSettingsView } from "@/components/inbox/inbox-settings";

export const metadata = { title: "Business Inbox settings" };

export const dynamic = "force-dynamic";

// Settings → Business Inbox: connect the centre's mailbox through Google,
// choose (after a preview) which of its emails are shared, and choose who
// can see them. Admins only.
export default async function BusinessInboxSettingsPage({ searchParams }: { searchParams: { error?: string; connected?: string } }) {
  const data = await getInboxSettings();
  const header = (
    <div className="flex flex-col gap-2">
      <Link href="/settings#connections" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
        ← Settings
      </Link>
      <PageHeader title="Business Inbox" description="Read, reply to and tidy the Beach Kids business mailbox inside Earlydesk." />
    </div>
  );
  if (!data) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        {header}
        <div className="card px-5 py-6 text-sm text-charcoal">Only an admin can manage the Business Inbox.</div>
      </div>
    );
  }
  const notice =
    typeof searchParams.error === "string"
      ? { tone: "error" as const, text: searchParams.error.slice(0, 300) }
      : searchParams.connected
        ? {
            tone: "ready" as const,
            text: data.connection?.viewConfirmedAt ? "Mailbox reconnected." : "Mailbox connected. Now choose which emails are shared — nothing shows in Earlydesk until you do.",
          }
        : null;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      {header}
      <InboxSettingsView data={data} notice={notice} />
    </div>
  );
}
