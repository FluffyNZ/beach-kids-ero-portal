import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { getWelcomePrepare } from "@/lib/data/onboarding";
import { WelcomePrepare } from "@/components/children/welcome-prepare";
import { WelcomeSent } from "@/components/children/welcome-sent";
import { ScheduledWelcomeView } from "@/components/children/welcome-schedule";
import { WelcomeChooser } from "@/components/children/welcome-chooser";
import { getWelcomeWork } from "@/lib/data/welcome-families";

export const metadata = { title: "Welcome email" };
export const dynamic = "force-dynamic";

// Children → Welcome email (0141, 0142): prepare the "Welcome to Beach Kids" email
// for one family account. Opened from a child (?child=), a family (?family=)
// or a saved draft (?email=). With none of those it is the chooser: what's
// waiting, and a search for any family (Home, + Create and Email → Templates
// all land here). Management logins; nothing is sent from here.
export default async function WelcomeEmailPage({ searchParams }: { searchParams: { child?: string; family?: string; email?: string; update?: string; scheduled?: string } }) {
  if (!searchParams.child && !searchParams.family && !searchParams.email) {
    const work = await getWelcomeWork({ choices: true });
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        <PageHeader title="Welcome email" description="Choose a family to prepare their welcome from their own records. Nothing is sent until you approve it." actions={<Link href="/dashboard" className="btn-secondary">Back</Link>} />
        {work.state === "hidden" ? (
          <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" data-welcome-refused>Welcome emails are only available to manager and admin logins.</p>
        ) : (
          <WelcomeChooser attention={work.attention} recent={work.recent} choices={work.choices} today={work.today} />
        )}
      </div>
    );
  }
  // ?update=1: an updated settling visits email (0147) rather than the welcome.
  const data = await getWelcomePrepare({ childId: searchParams.child ?? null, familyId: searchParams.family ?? null, emailId: searchParams.email ?? null, step: searchParams.update === "1" ? "settling_update" : undefined });
  const isUpdate = data.state === "ready" && data.step === "settling_update";
  const note = (text: string, attr: string) => <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" {...{ [attr]: "" }}>{text}</p>;
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
      <PageHeader
        title={data.state === "ready" ? `${isUpdate ? "Updated settling visits" : "Welcome email"}: ${data.family.name}` : "Welcome email"}
        description={isUpdate ? "The latest settling visits from each child's plan, in the welcome's design. Nothing is sent until you approve it." : "One welcome per family after their visit, filled in from their records. Nothing is sent until you approve it."}
        actions={<Link href={searchParams.child ? `/children/${searchParams.child}` : "/children/welcome"} className="btn-secondary">{searchParams.child ? "Back" : "All welcome emails"}</Link>}
      />
      {data.state === "not_authorised" && note("Welcome emails are only available to manager and admin logins.", "data-welcome-refused")}
      {data.state === "needs_update" && note("Welcome emails need the latest database update (0141).", "data-welcome-needs-update")}
      {data.state === "no_family" && note(`${data.childName ?? "This child"} isn't linked to a family account yet. Link them to their bill payer first, so the email goes to the right family.`, "data-welcome-no-family")}
      {data.state === "error" && note(`Couldn't load: ${data.message}`, "data-welcome-error-load")}
      {/* An approved or sent welcome is looked at, not edited. */}
      {data.state === "ready" &&
        (data.viewing && data.viewing.status === "scheduled" && data.viewing.scheduledFor ? (
          // Scheduled (0154): read-only until it's taken off the schedule.
          <ScheduledWelcomeView emailId={data.viewing.id} at={data.viewing.scheduledFor} count={data.viewing.recipients.length} approvedBy={null} justScheduled={searchParams.scheduled === "1"} />
        ) : data.viewing ? (
          <WelcomeSent data={data} now={new Date().toISOString()} />
        ) : (
          <WelcomePrepare data={data} />
        ))}
    </div>
  );
}
