import Link from "next/link";
import { getGrowthViewer, getMyAssignments, getStaffWork } from "@/lib/data/growth";
import { GrowthNotice, WorkRow } from "@/components/growth/bits";
import { PlusIcon } from "@/components/icons";

export const metadata = { title: "Add staff work" };
export const dynamic = "force-dynamic";

// Stage 3: "Add staff work" for leads, under /my. Only the staff they're
// assigned to; the full staff directory stays restricted.
export default async function StaffWorkPage({ searchParams }: { searchParams: { staff?: string } }) {
  const viewer = await getGrowthViewer();
  if (!viewer?.ready) return <GrowthNotice tone="setup" title="Not switched on yet" />;
  const staff = [...new Map((await getMyAssignments()).filter((a) => a.capability === "work").map((a) => [a.staffId, a])).values()];
  if (!staff.length) return <GrowthNotice tone="denied" title="You can't add work for anyone yet" body="An admin can give you work access for selected staff in Settings → Users & access." />;
  const chosen = staff.find((s) => s.staffId === searchParams.staff) ?? staff[0];
  const work = await getStaffWork(chosen.staffId, viewer);
  const mine = work.cards.filter((c) => c.authorId === viewer.profileId).slice(0, 10);
  return (
    <div className="flex flex-col gap-5" data-staff-work>
      <Link href="/my/growth" className="inline-flex min-h-[44px] items-center gap-2 self-start font-semibold text-lilac-700 hover:underline">← My growth</Link>
      <h1 className="text-2xl font-bold tracking-tight text-charcoal">Add staff work</h1>
      <form action="/my/staff-work" className="flex flex-wrap items-end gap-2">
        <label className="block flex-1">
          <span className="mb-1.5 block text-sm font-semibold text-charcoal">Staff member</span>
          <select name="staff" defaultValue={chosen.staffId} className="input min-h-[48px]" data-staff-picker>
            {staff.map((s) => <option key={s.staffId} value={s.staffId}>{s.name}</option>)}
          </select>
        </label>
        <button type="submit" className="btn-secondary min-h-[48px]">Show</button>
      </form>
      <Link href={`/my/staff-work/new?staff=${chosen.staffId}`} className="btn-primary min-h-[52px]" data-staff-work-add>
        <PlusIcon className="h-5 w-5" /> Add work for {chosen.name}
      </Link>
      <section className="card px-4">
        <h2 className="border-b border-charcoal/10 py-3 text-lg font-semibold text-charcoal">What you&apos;ve added for {chosen.name}</h2>
        {mine.length === 0 ? <p className="py-4 text-sm text-charcoal/65">Nothing yet.</p> : (
          <ul className="divide-y divide-charcoal/10">
            {mine.map((c) => <WorkRow key={c.id} compact row={{ id: c.id, title: c.title, typeLabel: c.typeLabel, workType: c.workType, kind: c.kind, workDate: c.workDate, href: `/my/growth/${c.id}`, meta: [c.status === "draft" ? "Draft · only you" : `Shared: ${c.audience}`] }} />)}
          </ul>
        )}
      </section>
    </div>
  );
}
