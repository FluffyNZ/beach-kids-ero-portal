import { EmailShell } from "@/components/email/shell/email-shell";
import { NotReady } from "@/components/staff-update/parts";
import { RoundPage } from "@/components/staff-update/round-page";
import { SignOffPrint } from "@/components/staff-update/signoff-print";
import { RoundPrint } from "@/components/staff-update/round-print";
import type { Filter } from "@/components/staff-update/round-people";
import { createClient } from "@/lib/supabase/server";
import { getPolicyChoices, getRound, getSignOff, getStaffUpdateHome } from "@/lib/staff-update/data";

export const metadata = { title: "Policy review" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function ReviewPage({ params, searchParams }: { params: { roundId: string }; searchParams: { show?: string; print?: string } }) {
  if (searchParams.print === "signatures") {
    const s = await getSignOff(params.roundId);
    return s.kind === "ok" ? <div className="mx-auto w-full max-w-4xl"><SignOffPrint s={s.data} roundId={params.roundId} /></div> : <EmailShell tab="staff-update"><NotReady kind={s.kind} /></EmailShell>;
  }
  const r = await getRound(params.roundId);
  if (r.kind !== "ok") return <EmailShell tab="staff-update"><NotReady kind={r.kind} /></EmailShell>;
  if (searchParams.print === "1") return <div className="mx-auto w-full max-w-4xl"><RoundPrint v={r.data} /></div>;
  const [home, choices, staff] = await Promise.all([getStaffUpdateHome(), getPolicyChoices().catch(() => null), createClient().from("staff").select("id, full_name").eq("status", "active").order("full_name")]);
  const show = (["signed", "due", "away", "questions", "ended"] as const).find((f) => f === searchParams.show) as Filter | undefined;
  // Opened without choosing: start with whoever still needs time.
  const start: Filter = show ?? (r.data.round.counts.due > 0 ? "due" : "all");
  const last = r.data.editions[r.data.editions.length - 1];
  return (
    <EmailShell tab="staff-update">
      <RoundPage key={`${r.data.round.id}:${start}`} v={r.data} show={start} choices={choices} managers={home.kind === "ok" ? home.data.managers : []} staff={((staff.data ?? []) as Array<{ id: string; full_name: string }>).map((s) => ({ id: s.id, name: s.full_name }))} backHref={last ? `/email/staff-update/${last.id}/responses` : "/email/staff-update"} />
    </EmailShell>
  );
}
