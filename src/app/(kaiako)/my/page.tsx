import Link from "next/link";
import { redirect } from "next/navigation";
import { getMyContext, getMyDay } from "@/lib/data/my";
import { ChildRow } from "@/components/my/child-row";
import { cn, nzTodayDateString } from "@/lib/utils";
import { getPhotoAccess } from "@/lib/data/photo-access";
import { getFeed } from "@/lib/data/moments";
import { MomentList } from "@/components/moments/moment-feed";
import { ChevronRightIcon, TargetIcon } from "@/components/icons";
import { MyEvaluationCard } from "@/components/evaluation/my-card";
import { MyUpdateCard } from "@/components/staff-update/my-card";
import { getMyUpdates } from "@/lib/staff-update/data";
import { getIeState } from "@/lib/data/evaluation";

export const metadata = { title: "My day" };
export const dynamic = "force-dynamic";

function longDate(date: string): string {
  return new Intl.DateTimeFormat("en-NZ", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

export default async function MyDayPage({ searchParams }: { searchParams?: { room?: string } }) {
  const me = await getMyContext();
  if (!me) redirect("/login");
  if (me.state !== "ok") return null;

  const today = nzTodayDateString();
  const data = await getMyDay(today, me.staff?.id ?? null);
  const roomFilter = searchParams?.room && data.day.rooms.some((r) => r.id === searchParams.room) ? searchParams.room : null;
  const rooms = roomFilter ? data.day.rooms.filter((r) => r.id === roomFilter) : data.day.rooms;
  const shown = rooms.reduce((n, r) => n + r.children.length, 0);
  const closed = data.status?.kind === "closed" || data.status?.kind === "holiday";
  const firstName = (me.staff?.name ?? me.name).split(" ")[0];
  // Moments (Photos stage 3): for logins given photo access only.
  const photoAccess = await getPhotoAccess().catch(() => null);
  const moments = photoAccess?.ready && (photoAccess.view || photoAccess.upload) ? await getFeed({ limit: 2 }).catch(() => null) : null;
  // Internal evaluation (0157): any failure just leaves the card out.
  const evaluation = await getIeState(null).catch(() => null);
  // The monthly staff update (0167): any failure just leaves the card out.
  const updates = await getMyUpdates().catch(() => null);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="text-sm text-charcoal/70">{longDate(today)}</p>
        <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-charcoal">Kia ora, {firstName}</h1>
      </div>

      {data.status?.label && (
        <p role="status" className={cn("rounded-xl px-4 py-3 text-sm font-medium text-charcoal", closed ? "bg-status-actionBg" : "bg-status-attentionBg")}>
          {data.status.label}
        </p>
      )}

      <MyUpdateCard r={updates} />

      <Link href="/my/growth" className="card flex min-h-[64px] items-center gap-3 p-4 hover:border-lilac-400" data-my-growth-shortcut>
        <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-xl bg-lilac-50 text-lilac-700">
          <TargetIcon className="h-5 w-5" />
        </span>
        <span className="flex-1">
          <span className="block font-semibold text-charcoal">My growth</span>
          <span className="block text-sm text-charcoal/65">Your focus, your work and your check-ins</span>
        </span>
        <ChevronRightIcon className="h-4 w-4 text-charcoal/45" />
      </Link>

      {/* Internal evaluation (0157): quiet when nothing is shared; never takes My day down. */}
      <MyEvaluationCard s={evaluation} />

      {me.staff && (
        <section aria-labelledby="shift-title" className="card p-4">
          <h2 id="shift-title" className="text-sm font-semibold text-charcoal">
            Your shift today
          </h2>
          {data.isWeekend ? (
            <p className="mt-1 text-sm text-charcoal/70">It&apos;s the weekend — the centre is closed.</p>
          ) : !data.rosterPublished ? (
            <p className="mt-1 text-sm text-charcoal/70">This week&apos;s roster hasn&apos;t been published yet.</p>
          ) : data.myShifts.length === 0 ? (
            !data.myOnCall && <p className="mt-1 text-sm text-charcoal/70">You&apos;re not rostered on today.</p>
          ) : (
            <ul className="mt-1 flex flex-col gap-1">
              {data.myShifts.map((s) => (
                <li key={s.id} className="text-base font-semibold text-charcoal">
                  {s.hours}
                  {s.tag && <span className="ml-2 text-sm font-medium text-charcoal/70">{s.tag}</span>}
                  {s.note && <span className="block text-sm font-normal text-charcoal/70">{s.note}</span>}
                </li>
              ))}
            </ul>
          )}
          {data.myOnCall && (
            <p className="mt-1 text-base font-semibold text-charcoal" data-my-on-call>
              On call {data.myOnCall.time.replace(/^All/, "all")}
              {data.myOnCall.note && <span className="block text-sm font-normal text-charcoal/70">{data.myOnCall.note}</span>}
            </p>
          )}
          <Link href="/my/roster" className="mt-2 inline-block text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
            See the whole week
          </Link>
        </section>
      )}

      {moments && photoAccess && (
        <section aria-labelledby="moments-title" className="flex flex-col gap-3" data-my-moments-card>
          <div className="flex items-center justify-between gap-3">
            <h2 id="moments-title" className="text-lg font-semibold text-charcoal">
              Moments
            </h2>
            <div className="flex items-center gap-2">
              {photoAccess.upload && (
                <Link href="/my/moments/new" className="btn-primary px-3 py-1.5 text-sm" data-my-share>
                  Share a moment
                </Link>
              )}
              <Link href="/my/moments" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
                See all
              </Link>
            </div>
          </div>
          {moments.posts.length ? <MomentList posts={moments.posts} composeHref="/my/moments/new" compact /> : <p className="card p-4 text-sm text-charcoal/70">No moments shared yet.</p>}
        </section>
      )}

      {!data.isWeekend && !closed && (data.visits ?? []).length > 0 && (
        <section aria-labelledby="visits-title" className="card overflow-hidden" data-my-visits>
          <h2 id="visits-title" className="border-b border-charcoal/10 px-4 py-2.5 text-sm font-semibold text-charcoal">Settling visits today</h2>
          <ul className="divide-y divide-charcoal/10">
            {(data.visits ?? []).map((v) => (
              <li key={`${v.childId}-${v.start}`} className="px-4 py-3 text-sm" data-my-visit={v.childId}>
                <p className="font-medium text-charcoal">
                  {v.name} <span className="font-normal text-charcoal/70">· {visitTimes(v.start, v.end)}{v.roomName ? ` · ${v.roomName}` : ""}{v.status === "attended" ? " · here" : ""}</span>
                </p>
                {v.allergens.length > 0 && <p className="mt-0.5 font-medium text-charcoal">Allergies: {v.allergens.join(", ")}</p>}
                {v.parentNote && <p className="mt-0.5 text-charcoal/80">{v.parentNote}</p>}
                {v.teacherNote && <p className="mt-0.5 text-charcoal/80"><span className="font-medium">For teachers:</span> {v.teacherNote}</p>}
              </li>
            ))}
          </ul>
          <p className="border-t border-charcoal/10 px-4 py-2 text-xs text-charcoal/70">Children coming in for a visit before they start. They aren&apos;t in the booked list below.</p>
        </section>
      )}

      <section aria-labelledby="children-title" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="children-title" className="text-lg font-semibold text-charcoal">
            Children booked in today
          </h2>
          {!data.isWeekend && !closed && (
            <p className="text-sm text-charcoal/70">
              {shown} {shown === 1 ? "child" : "children"}
              {data.day.withAllergies > 0 && !roomFilter ? ` · ${data.day.withAllergies} with allergies` : ""}
            </p>
          )}
        </div>

        {data.isWeekend || closed ? (
          <p className="card p-4 text-sm text-charcoal/70">{data.isWeekend ? "No children are booked in at the weekend." : "The centre is closed today, so no children are expected."}</p>
        ) : (
          <>
            {data.day.rooms.length > 1 && (
              <nav aria-label="Room" className="-mx-1 flex flex-wrap gap-2 px-1">
                <RoomChip href="/my" active={!roomFilter} label="All rooms" count={data.day.total} />
                {data.day.rooms.map((r) => (
                  <RoomChip key={r.id} href={`/my?room=${r.id}`} active={roomFilter === r.id} label={r.name} count={r.children.length} />
                ))}
              </nav>
            )}

            {rooms.map((room) => (
              <div key={room.id} className="card overflow-hidden">
                <h3 className="flex items-center justify-between gap-3 border-b border-charcoal/10 px-4 py-2.5 text-sm font-semibold text-charcoal">
                  <span className="flex items-center gap-2">
                    {room.color && <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: room.color }} />}
                    {room.name}
                  </span>
                  <span className="font-normal text-charcoal/70">{room.children.length}</span>
                </h3>
                {room.combinedNote && (
                  <p className="border-b border-charcoal/10 bg-charcoal/[0.03] px-4 py-2 text-sm text-charcoal" data-my-combined>
                    {room.combinedNote}
                  </p>
                )}
                {room.children.length === 0 ? (
                  <p className="px-4 py-4 text-sm text-charcoal/70">Nobody booked in today.</p>
                ) : (
                  <ul className="divide-y divide-charcoal/10">
                    {room.children.map((child) => (
                      <ChildRow key={child.id} child={child} photoUrl={data.photos[child.id] ?? null} />
                    ))}
                  </ul>
                )}
              </div>
            ))}
            {(data.awayToday ?? []).length > 0 && (
              <p className="card p-4 text-sm text-charcoal" data-my-away>
                <span className="font-medium">Away today (planned):</span> {(data.awayToday ?? []).join(", ")}
              </p>
            )}
            <p className="text-xs text-charcoal/70">From each child&apos;s booked sessions and planned time away. Sick days and one-off changes aren&apos;t shown here.</p>
          </>
        )}
      </section>
    </div>
  );
}

function visitTimes(start: string | null, end: string | null): string {
  const t = (x: string) => { const [h, m] = x.split(":").map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`; };
  return start && end ? `${t(start)} to ${t(end)}` : start ? `from ${t(start)}` : "times not set";
}

function RoomChip({ href, active, label, count }: { href: string; active: boolean; label: string; count: number }) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={cn(
        "inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40",
        active ? "border-charcoal bg-charcoal text-white" : "border-charcoal/15 bg-white text-charcoal hover:bg-charcoal/[0.04]"
      )}
    >
      {label}
      <span className={cn("text-xs", active ? "text-white/80" : "text-charcoal/70")}>{count}</span>
    </Link>
  );
}
