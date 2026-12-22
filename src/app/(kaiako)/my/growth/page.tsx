import Link from "next/link";
import { getMyGrowth } from "@/lib/data/growth";
import { GrowthNotice, WorkRow } from "@/components/growth/bits";
import { ChatIcon, DocumentIcon, PeopleIcon, PlusIcon, TargetIcon } from "@/components/icons";
import { firstName, nzDateShort, nzDayMonth } from "@/lib/growth/constants";

export const metadata = { title: "My growth" };
export const dynamic = "force-dynamic";

// My day → My growth (stage 2). The signed-in staff member's own cycle:
// their focus, next check-in, their own dated work (drafts are theirs alone)
// and anything shared with them, and their issued statements.
export default async function MyGrowthPage({ searchParams }: { searchParams?: { saved?: string } }) {
  const g = await getMyGrowth();
  const supporting = g.assignments.some((a) => ["coach", "mentor", "work"].includes(a.capability));
  const leading = g.assignments.some((a) => a.capability === "work");
  const reviewing = [...new Map(g.assignments.filter((a) => a.capability === "review").map((a) => [a.staffId, a])).values()];

  const shortcuts = (supporting || reviewing.length > 0) && (
    <section className="card flex flex-col gap-1 p-2" aria-label="Supporting others" data-growth-shortcuts>
      {supporting && (
        <Link href="/my/coaching" className="flex min-h-[52px] items-center gap-3 rounded-xl px-3 hover:bg-charcoal/[0.03]" data-shortcut="coaching">
          <ChatIcon className="h-5 w-5 text-lilac-700" />
          <span className="flex-1 font-semibold text-charcoal">Supporting kaiako</span>
        </Link>
      )}
      {leading && (
        <Link href="/my/staff-work" className="flex min-h-[52px] items-center gap-3 rounded-xl px-3 hover:bg-charcoal/[0.03]" data-shortcut="staff-work">
          <PeopleIcon className="h-5 w-5 text-lilac-700" />
          <span className="flex-1 font-semibold text-charcoal">Add staff work</span>
        </Link>
      )}
      {reviewing.map((a) => (
        <Link key={a.staffId} href={`/my/review/${a.staffId}`} className="flex min-h-[52px] items-center gap-3 rounded-xl px-3 hover:bg-charcoal/[0.03]" data-shortcut="review">
          <DocumentIcon className="h-5 w-5 text-lilac-700" />
          <span className="flex-1 font-semibold text-charcoal">Annual review · {a.name}</span>
        </Link>
      ))}
    </section>
  );

  if (g.state === "setup") return <GrowthNotice tone="setup" title="My growth isn't switched on yet" body="It needs a database update. Ask the centre administrator." />;
  if (g.state !== "ok" || !g.staff) {
    return (
      <div className="flex flex-col gap-5">
        <h1 className="text-[1.9rem] font-bold tracking-tight text-charcoal">My growth</h1>
        <GrowthNotice tone="denied" title="There's no private workspace for this login" body="My growth belongs to one staff member, so it needs a login linked to your own staff record. Ask an admin to link it in Settings → Users & access." />
        {shortcuts}
      </div>
    );
  }

  const focus = g.current?.goals.find((x) => x.is_focus) ?? null;
  const mine = g.cards.filter((c) => !c.archived && (!g.current || c.cycleId === g.current.id));
  const soon = g.next && (g.next.scheduledOn === g.today || g.next.scheduledOn <= nextDay(g.today)) ? g.next : null;
  const previous = g.cycles.filter((c) => c.id !== g.current?.id);

  return (
    <div className="flex flex-col gap-6" data-my-growth>
      {searchParams?.saved && <p role="status" className="rounded-2xl bg-status-readyBg px-4 py-3 text-sm text-charcoal">{searchParams.saved === "shared" ? "Shared." : "Saved. Only you can see it."}</p>}
      <div>
        <h1 className="text-[1.9rem] font-bold tracking-tight text-charcoal">My growth</h1>
        <p className="mt-1 text-charcoal/65">{[g.staff.roomName, g.current?.title.replace(/ growth cycle$/i, " cycle")].filter(Boolean).join("  /  ")}</p>
      </div>
      {soon && (
        <p role="status" className="rounded-2xl bg-charcoal/[0.04] px-4 py-3 text-sm text-charcoal" data-checkin-reminder>
          Check-in with {firstName(soon.withName)} {soon.scheduledOn === g.today ? "today" : "tomorrow"}.
        </p>
      )}
      {!g.current ? (
        <GrowthNotice title="You don't have an open growth cycle" body="Management starts cycles. Earlier cycles stay below, read-only." />
      ) : (
        <section className="rounded-[1.25rem] bg-lilac-50 px-5 py-5" data-my-focus>
          <p className="flex items-center gap-2 font-semibold text-lilac-700">
            <TargetIcon className="h-5 w-5" /> My focus
          </p>
          <p className="mt-2 text-[1.3rem] font-semibold leading-snug text-charcoal">{focus?.description ?? "No focus agreed yet."}</p>
          <p className="mt-3 text-charcoal/65">{g.next ? `Check-in with ${firstName(g.next.withName)} · ${nzDateShort(g.next.scheduledOn, false)}` : g.current.review_date ? `Review ${nzDayMonth(g.current.review_date)}` : "No check-in planned yet"}</p>
        </section>
      )}
      {g.current && (
        <Link href="/my/growth/new" className="btn-primary min-h-[56px] w-full text-[1.05rem]" data-my-add-work>
          <PlusIcon className="h-5 w-5" /> Add work
        </Link>
      )}
      {g.current && (
        <Link href="/my/growth/link" className="-mt-3 inline-flex min-h-[44px] items-center justify-center gap-2 font-semibold text-lilac-700 hover:underline" data-my-link-existing>
          Link existing work
        </Link>
      )}
      <section aria-labelledby="my-work">
        <div className="flex items-center justify-between border-b border-charcoal/10 pb-2">
          <h2 id="my-work" className="text-[1.35rem] font-semibold text-charcoal">My work</h2>
          <Link href="/my/growth/all" className="min-h-[44px] content-center font-semibold text-lilac-700 hover:underline" data-my-view-all>View all</Link>
        </div>
        {mine.length === 0 ? (
          <p className="py-5 text-sm text-charcoal/65">Nothing yet. A sentence is enough to start.</p>
        ) : (
          <ul className="divide-y divide-charcoal/10" data-my-work>
            {mine.slice(0, 5).map((c) => (
              <WorkRow
                key={c.id}
                compact
                row={{
                  id: c.id,
                  title: c.title,
                  typeLabel: c.status === "draft" ? "Draft" : c.authorId === g.viewer?.profileId ? (c.audience === "Only me" ? "Only me" : `Shared with ${c.audience.split(/, | and /).filter((n) => n !== firstName(g.viewer?.name)).join(" and ")}`) : c.typeLabel,
                  workType: c.workType,
                  kind: c.kind,
                  workDate: c.workDate,
                  href: `/my/growth/${c.id}`,
                  meta: c.status === "draft" ? ["Only me"] : [...(c.authorId !== g.viewer?.profileId ? [`From ${firstName(c.authorName)}`] : []), nzDateShort(c.workDate, false)],
                }}
              />
            ))}
          </ul>
        )}
      </section>
      {g.statements.length > 0 && (
        <section aria-labelledby="my-statements" className="card p-4">
          <h2 id="my-statements" className="text-lg font-semibold text-charcoal">Annual statements</h2>
          <ul className="mt-2 divide-y divide-charcoal/10">
            {g.statements.map((s) => (
              <li key={s.id}>
                <Link href={`/my/growth/statements/${s.id}`} className="flex min-h-[56px] items-center justify-between gap-3 py-2" data-my-statement={s.id}>
                  <span>
                    <span className="block font-semibold text-charcoal">{s.cycleTitle}{s.version > 1 ? ` · version ${s.version}` : ""}</span>
                    <span className="block text-sm text-charcoal/65">Issued {nzDateShort(s.issuedOn)}{s.supersededBy ? " · corrected later" : ""}{s.acknowledged ? "" : " · please acknowledge"}</span>
                  </span>
                  <DocumentIcon className="h-5 w-5 text-charcoal/50" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {previous.length > 0 && (
        <section className="card p-4" data-my-previous>
          <h2 className="text-lg font-semibold text-charcoal">Previous cycles</h2>
          <ul className="mt-1 text-sm text-charcoal/75">
            {previous.map((c) => (
              <li key={c.id} className="py-1">
                <Link href={`/my/growth/all?cycle=${c.id}`} className="text-lilac-700 hover:underline">{c.title}</Link> · {c.status === "open" ? "open" : "closed"}
              </li>
            ))}
          </ul>
        </section>
      )}
      {shortcuts}
    </div>
  );
}

function nextDay(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}
