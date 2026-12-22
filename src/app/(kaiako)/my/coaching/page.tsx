import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getCoaching, getEntryDetail, getGrowthViewer } from "@/lib/data/growth";
import { EntryView } from "@/components/growth/entry-view";
import { Avatar, GrowthNotice } from "@/components/growth/bits";
import { CalendarIcon, ChevronRightIcon, PlusIcon } from "@/components/icons";
import { firstName, nzDateShort } from "@/lib/growth/constants";
import { cn, nzTodayDateString } from "@/lib/utils";

export const metadata = { title: "Supporting kaiako" };
export const dynamic = "force-dynamic";

// Stage 3: a coach's view of the kaiako assigned to them — only work shared
// with them, what's waiting for a reply, and upcoming check-ins. No team
// rankings or counts of anyone's evidence.
export default async function CoachingPage({ searchParams }: { searchParams: { entry?: string; room?: string; person?: string } }) {
  const viewer = await getGrowthViewer();
  if (!viewer) return null;
  if (!viewer.ready) return <GrowthNotice tone="setup" title="Supporting kaiako isn't switched on yet" body="It needs a database update." />;
  const data = await getCoaching(viewer);
  if (!data.assignments.length) return <GrowthNotice tone="denied" title="You're not supporting anyone yet" body="An admin can assign you to coach or mentor kaiako in Settings → Users & access." />;
  const supabase = createClient();
  const [{ data: rooms }, meRow] = await Promise.all([
    supabase.from("roster_rooms").select("id, name"),
    viewer.staffId ? supabase.from("staff_directory" as any).select("role").eq("id", viewer.staffId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const roomName = new Map(((rooms ?? []) as Array<{ id: string; name: string }>).map((r) => [r.id, r.name]));
  const staffList = [...new Map(data.assignments.map((a) => [a.staffId, a])).values()];
  const items = data.items.filter((i) => (!searchParams.room || i.roomId === searchParams.room) && (!searchParams.person || i.staffId === searchParams.person));
  const selectedId = searchParams.entry ?? null;
  const detail = selectedId ? await getEntryDetail(selectedId, viewer) : null;
  const today = nzTodayDateString();
  const upcoming = data.checkins.filter((c) => (c.status === "agreed" || c.status === "proposed") && c.scheduledOn >= today).slice(0, 6);
  const usedRooms = [...new Set(staffList.map((s) => s.roomId).filter(Boolean))] as string[];
  const myTitle = (meRow as any)?.data?.role ?? null;
  const qs = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const merged = { room: searchParams.room ?? null, person: searchParams.person ?? null, entry: searchParams.entry ?? null, ...extra };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/my/coaching?${s}` : "/my/coaching";
  };

  return (
    <div className="flex flex-col gap-5 lg:relative lg:left-1/2 lg:w-[min(76rem,calc(100vw-3rem))] lg:-translate-x-1/2" data-coaching>
      <section className="card flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <Avatar name={viewer.name} />
          <div>
            <p className="font-semibold text-charcoal">{firstName(viewer.name)}</p>
            {myTitle && <p className="text-sm text-charcoal/65">{myTitle}</p>}
          </div>
        </div>
        <nav aria-label="Professional growth" className="flex gap-5">
          {viewer.staffId && <Link href="/my/growth" className="min-h-[44px] content-center text-charcoal/70 hover:text-charcoal">My growth</Link>}
          <span aria-current="page" className="min-h-[44px] content-center border-b-2 border-lilac-700 font-semibold text-lilac-700">Supporting kaiako</span>
        </nav>
        <Link href="/my/coaching/observe" className="btn-primary ml-auto min-h-[48px]" data-add-observation>
          <PlusIcon className="h-4 w-4" /> Add observation
        </Link>
      </section>

      <div className={cn("grid grid-cols-1 items-start gap-5", "lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.5fr)]")}>
        <section className={cn("card p-4", detail && "max-lg:hidden")} aria-labelledby="shared-with-me">
          <div className="flex items-center justify-between gap-2">
            <h1 id="shared-with-me" className="text-xl font-semibold text-charcoal">Shared with me</h1>
          </div>
          <form className="mt-3 flex flex-wrap gap-2" action="/my/coaching" data-coaching-filters>
            <select name="room" defaultValue={searchParams.room ?? ""} className="input min-h-[44px] w-auto" aria-label="Room">
              <option value="">All rooms</option>
              {usedRooms.map((r) => <option key={r} value={r}>{roomName.get(r) ?? "Room"}</option>)}
            </select>
            <select name="person" defaultValue={searchParams.person ?? ""} className="input min-h-[44px] w-auto" aria-label="Person">
              <option value="">Everyone I support</option>
              {staffList.map((s) => <option key={s.staffId} value={s.staffId}>{s.name}</option>)}
            </select>
            <button type="submit" className="btn-secondary min-h-[44px]">Filter</button>
          </form>
          {items.length === 0 ? (
            <p className="py-5 text-sm text-charcoal/65" data-coaching-empty>Nothing has been shared with you{searchParams.room || searchParams.person ? " that matches" : " yet"}.</p>
          ) : (
            <ul className="mt-3 flex flex-col gap-1" data-coaching-list>
              {items.map((i) => (
                <li key={i.entryId}>
                  <Link href={qs({ entry: i.entryId })} className={cn("flex min-h-[72px] items-center gap-3 rounded-2xl px-3 py-3 hover:bg-charcoal/[0.03]", selectedId === i.entryId && "bg-lilac-50")} aria-current={selectedId === i.entryId ? "true" : undefined} data-coaching-item={i.entryId}>
                    <Avatar name={i.staffName} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-charcoal">{i.staffName}</span>
                      <span className="block truncate text-charcoal/85">{i.title}</span>
                      <span className="block text-sm text-charcoal/60">{[i.roomId ? roomName.get(i.roomId) : null, nzDateShort(i.workDate, false)].filter(Boolean).join(" · ")}{i.awaiting ? " · awaiting your reply" : ""}</span>
                    </span>
                    <ChevronRightIcon className="h-4 w-4 text-charcoal/45" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 border-t border-charcoal/10 pt-4" data-next-checkins>
            <h2 className="text-lg font-semibold text-charcoal">Next check-ins</h2>
            {upcoming.length === 0 ? (
              <p className="py-2 text-sm text-charcoal/65">None planned.</p>
            ) : (
              <ul className="mt-1 divide-y divide-charcoal/10">
                {upcoming.map((c) => (
                  <li key={c.id} className="flex min-h-[52px] items-center gap-3">
                    <CalendarIcon className="h-5 w-5 text-charcoal/60" />
                    <span className="w-20 font-semibold text-charcoal">{nzDateShort(c.scheduledOn, false)}</span>
                    <span className="flex-1 text-charcoal/75">{c.staffName}{c.status === "proposed" ? " · proposed" : ""}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
        {!selectedId && (
          <section className="card hidden px-7 py-10 text-center text-charcoal/65 lg:block">Choose something shared with you to read it and reply.</section>
        )}
        {selectedId && (
          <section className="card px-4 py-5 sm:px-7" data-coaching-detail>
            <Link href={qs({ entry: null })} className="mb-3 inline-flex min-h-[44px] items-center gap-2 font-semibold text-lilac-700 hover:underline lg:hidden">← Shared with me</Link>
            {detail ? (
              <EntryView detail={detail} viewer={{ profileId: viewer.profileId, name: viewer.name, staffId: viewer.staffId }} backHref="/my/coaching" backLabel="Shared with me" editHref={detail.mine ? `/my/growth/${detail.entry.id}/edit` : null} basePath={`/my/growth/${detail.entry.id}`} today={today} layout="pane" />
            ) : (
              <p className="text-sm text-charcoal/70">This work isn&apos;t available to you any more.</p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
