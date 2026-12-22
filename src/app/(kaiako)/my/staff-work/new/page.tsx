import { createClient } from "@/lib/supabase/server";
import { getCycleSummaries, getGrowthPeople, getGrowthViewer, getMyAssignments } from "@/lib/data/growth";
import { WorkFormPage } from "@/components/growth/edit-work";
import { GrowthNotice } from "@/components/growth/bits";
import { nzTodayDateString } from "@/lib/utils";

export const metadata = { title: "Add staff work" };
export const dynamic = "force-dynamic";

export default async function StaffWorkNewPage({ searchParams }: { searchParams: { staff?: string } }) {
  const viewer = await getGrowthViewer();
  if (!viewer?.ready) return <GrowthNotice tone="setup" title="Not switched on yet" />;
  const a = (await getMyAssignments()).find((x) => x.staffId === searchParams.staff && x.capability === "work");
  if (!a) return <GrowthNotice tone="denied" title="You can't add work for this staff member" body="Ask an admin to give you work access for them." />;
  const [cycles, people] = await Promise.all([getCycleSummaries(a.staffId), getGrowthPeople(a.staffId)]);
  const room = a.roomId ? ((await createClient().from("roster_rooms").select("name").eq("id", a.roomId).maybeSingle()).data as { name?: string } | null)?.name ?? null : null;
  if (!cycles.some((c) => c.status === "open")) return <GrowthNotice title={`${a.name} doesn't have an open growth cycle`} body="Management starts cycles on the staff profile." />;
  return (
    <div className="card px-5 pt-5 sm:px-6">
      <h1 className="mb-4 text-xl font-semibold text-charcoal">Add work</h1>
      <WorkFormPage mode="lead" staff={{ id: a.staffId, name: a.name, roomName: room }} me={{ profileId: viewer.profileId, name: viewer.name }} cycles={cycles.map((c) => ({ id: c.id, title: c.title, status: c.status }))} goals={cycles.flatMap((c) => c.goals.map((g) => ({ id: g.id, cycleId: c.id, description: g.description, isFocus: g.is_focus })))} people={people} today={nzTodayDateString()} doneBase="/my/growth" cancelHref={`/my/staff-work?staff=${a.staffId}`} />
    </div>
  );
}
