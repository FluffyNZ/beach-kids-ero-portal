import { EmailShell } from "@/components/email/shell/email-shell";
import { redirect } from "next/navigation";
import { NotReady } from "@/components/staff-update/parts";
import { Report } from "@/components/staff-update/report";
import { getReport } from "@/lib/staff-update/data";

export const metadata = { title: "Staff Update responses" };
export const dynamic = "force-dynamic";
// A reminder or a retried copy is sent from here in small groups.
export const maxDuration = 60;

export default async function ResponsesPage({ params, searchParams }: { params: { id: string }; searchParams: { show?: string } }) {
  const r = await getReport(params.id);
  // From the month screen: with one review, go straight to the people asked about.
  if (r.kind === "ok" && searchParams.show && r.data.rounds.length) {
    const live = r.data.rounds.filter((x) => x.status === "open" && !x.stale), one = live.length === 1 ? live[0] : r.data.rounds.length === 1 ? r.data.rounds[0] : null;
    if (one) redirect(`/email/staff-update/reviews/${one.id}?show=${encodeURIComponent(searchParams.show)}`);
  }
  return <EmailShell tab="staff-update">{r.kind === "ok" ? <Report d={r.data} /> : <NotReady kind={r.kind} />}</EmailShell>;
}
