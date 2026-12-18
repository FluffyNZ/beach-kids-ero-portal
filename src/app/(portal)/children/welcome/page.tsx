import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { getWelcomePrepare } from "@/lib/data/onboarding";
import { WelcomePrepare } from "@/components/children/welcome-prepare";
import { WelcomeSent } from "@/components/children/welcome-sent";

export const metadata = { title: "Welcome email" };
export const dynamic = "force-dynamic";

// Children → Welcome email (0141, 0142): prepare the "Welcome to Beach Kids" email
// for one family account. Opened from a child (?child=), a family (?family=)
// or a saved draft (?email=). Management logins; nothing is sent from here.
export default async function WelcomeEmailPage({ searchParams }: { searchParams: { child?: string; family?: string; email?: string } }) {
  const data = await getWelcomePrepare({ childId: searchParams.child ?? null, familyId: searchParams.family ?? null, emailId: searchParams.email ?? null });
  const note = (text: string, attr: string) => <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" {...{ [attr]: "" }}>{text}</p>;
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
      <PageHeader
        title={data.state === "ready" ? `Welcome email: ${data.family.name}` : "Welcome email"}
        description="One welcome per family after their visit, filled in from their records. Nothing is sent until you approve it."
        actions={<Link href={searchParams.child ? `/children/${searchParams.child}` : "/children"} className="btn-secondary">Back</Link>}
      />
      {data.state === "not_authorised" && note("Welcome emails are only available to manager and admin logins.", "data-welcome-refused")}
      {data.state === "needs_update" && note("Welcome emails need the latest database update (0141).", "data-welcome-needs-update")}
      {data.state === "no_family" && note(`${data.childName ?? "This child"} isn't linked to a family account yet. Link them to their bill payer first, so the email goes to the right family.`, "data-welcome-no-family")}
      {data.state === "error" && note(`Couldn't load: ${data.message}`, "data-welcome-error-load")}
      {/* An approved or sent welcome is looked at, not edited. */}
      {data.state === "ready" && (data.viewing ? <WelcomeSent data={data} now={new Date().toISOString()} /> : <WelcomePrepare data={data} />)}
    </div>
  );
}
