import Link from "next/link";
import { getCycleSummaries, getGrowthPeople, getGrowthViewer, getMyAssignments } from "@/lib/data/growth";
import { createClient } from "@/lib/supabase/server";
import { WorkFormPage } from "@/components/growth/edit-work";
import { GrowthNotice } from "@/components/growth/bits";
import { nzTodayDateString } from "@/lib/utils";

export const metadata = { title: "Add observation" };
export const dynamic = "force-dynamic";

// Stage 3: an observation of a kaiako's practice, private to the coach until
// they share it with the teacher.
export default async function ObservePage({ searchParams }: { searchParams: { staff?: string } }) {
  const viewer = await getGrowthViewer();
  if (!viewer?.ready) return <GrowthNotice tone="setup" title="Not switched on yet" />;
  const mine = (await getMyAssignments()).filter((a) => a.capability === "coach" || a.capability === "mentor" || a.capability === "work");
  const staff = [...new Map(mine.map((a) => [a.staffId, a])).values()];
  if (!staff.length) return <GrowthNotice tone="denied" title="You're not supporting anyone yet" />;
  const chosen = staff.find((s) => s.staffId === searchParams.staff) ?? (staff.length === 1 ? staff[0] : null);
  if (!chosen) {
    return (
      <div className="flex flex-col gap-4">
        <Link href="/my/coaching" className="inline-flex min-h-[44px] items-center gap-2 self-start font-semibold text-lilac-700 hover:underline">← Supporting kaiako</Link>
        <h1 className="text-2xl font-bold tracking-tight text-charcoal">Add observation</h1>
        <p className="text-charcoal/70">Who did you observe?</p>
        <ul className="card divide-y divide-charcoal/10 px-2" data-observe-staff>
          {staff.map((s) => (
            <li key={s.staffId}><Link href={`/my/coaching/observe?staff=${s.staffId}`} className="flex min-h-[56px] items-center px-3 font-semibold text-charcoal hover:bg-charcoal/[0.03]">{s.name}</Link></li>
          ))}
        </ul>
      </div>
    );
  }
  const [cycles, people] = await Promise.all([getCycleSummaries(chosen.staffId), getGrowthPeople(chosen.staffId)]);
  const room = chosen.roomId ? ((await createClient().from("roster_rooms").select("name").eq("id", chosen.roomId).maybeSingle()).data as { name?: string } | null)?.name ?? null : null;
  if (!cycles.some((c) => c.status === "open")) return <GrowthNotice title={`${chosen.name} doesn't have an open growth cycle`} body="Management starts cycles on the staff profile." />;
  return (
    <div className="card px-5 pt-5 sm:px-6">
      <h1 className="mb-4 text-xl font-semibold text-charcoal">Add observation</h1>
      <WorkFormPage
        mode="lead"
        observation
        staff={{ id: chosen.staffId, name: chosen.name, roomName: room }}
        me={{ profileId: viewer.profileId, name: viewer.name }}
        cycles={cycles.map((c) => ({ id: c.id, title: c.title, status: c.status }))}
        goals={cycles.flatMap((c) => c.goals.map((g) => ({ id: g.id, cycleId: c.id, description: g.description, isFocus: g.is_focus })))}
        people={people}
        today={nzTodayDateString()}
        doneBase="/my/growth"
        cancelHref="/my/coaching"
      />
    </div>
  );
}
