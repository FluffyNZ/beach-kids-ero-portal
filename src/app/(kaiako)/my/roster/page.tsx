import Link from "next/link";
import { redirect } from "next/navigation";
import { getMyContext, getRosterWeek } from "@/lib/data/my";
import { addDays, cn, formatShortDate, mondayOfDateString, nzTodayDateString } from "@/lib/utils";

export const metadata = { title: "Roster" };
export const dynamic = "force-dynamic";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export default async function MyRosterPage({ searchParams }: { searchParams?: { week?: string } }) {
  const me = await getMyContext();
  if (!me) redirect("/login");
  if (me.state !== "ok") return null;

  const today = nzTodayDateString();
  const thisWeek = mondayOfDateString(today);
  const asked = searchParams?.week && ISO.test(searchParams.week) && !Number.isNaN(Date.parse(`${searchParams.week}T00:00:00Z`)) ? mondayOfDateString(searchParams.week) : thisWeek;
  const week = await getRosterWeek(asked, me.staff?.id ?? null, today);
  const mine = week.days.flatMap((d) => [
    ...d.mine.map((s) => ({ id: s.id, label: d.label, text: `${s.hours}${s.tag ? ` · ${s.tag}` : ""}` })),
    ...d.onCall.filter((o) => o.isMe).map((o) => ({ id: o.id, label: d.label, text: `On call ${o.time.replace(/^All/, "all")}` })),
  ]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-charcoal">Roster</h1>
          <p className="mt-0.5 text-sm text-charcoal/70">
            Week of {formatShortDate(asked)} – {formatShortDate(addDays(asked, 4))}
            {asked === thisWeek ? " (this week)" : ""}
          </p>
        </div>
        <nav aria-label="Week" className="flex items-center gap-2 print:hidden">
          <Link href={`/my/roster?week=${addDays(asked, -7)}`} className="btn-secondary min-h-[44px]">
            ← Earlier
          </Link>
          {asked !== thisWeek && (
            <Link href="/my/roster" className="btn-secondary min-h-[44px]">
              This week
            </Link>
          )}
          <Link href={`/my/roster?week=${addDays(asked, 7)}`} className="btn-secondary min-h-[44px]">
            Later →
          </Link>
        </nav>
      </div>

      {!week.published ? (
        <div className="card p-5">
          <h2 className="text-base font-semibold text-charcoal">Not published yet</h2>
          <p className="mt-1 text-sm text-charcoal/70">The roster for this week hasn&apos;t been published. It will show here as soon as your manager approves it.</p>
        </div>
      ) : (
        <>
          {me.staff && (
            <section aria-labelledby="mine-title" className="card p-4">
              <h2 id="mine-title" className="text-sm font-semibold text-charcoal">
                Your shifts this week
              </h2>
              {mine.length === 0 ? (
                <p className="mt-1 text-sm text-charcoal/70">You&apos;re not rostered on this week.</p>
              ) : (
                <ul className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm text-charcoal sm:grid-cols-2">
                  {mine.map((s) => (
                    <li key={s.id} className="flex justify-between gap-3">
                      <span className="text-charcoal/70">{s.label}</span>
                      <span className="font-semibold">{s.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {week.onCallFailed && <p role="alert" className="card px-4 py-3 text-sm text-charcoal">Who&apos;s on call couldn&apos;t be loaded just now. Refresh the page to try again.</p>}

          <div className="flex flex-col gap-4">
            {week.days.map((day) => {
              const status = week.statuses[day.date];
              const closed = status?.kind === "closed" || status?.kind === "holiday";
              return (
                <section key={day.date} aria-labelledby={`day-${day.date}`} className={cn("card overflow-hidden", day.isToday && "ring-2 ring-lilac-400")}>
                  <h2 id={`day-${day.date}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-charcoal/10 px-4 py-2.5 text-sm font-semibold text-charcoal">
                    <span>
                      {day.label}
                      {day.isToday && <span className="ml-2 font-normal text-charcoal/70">Today</span>}
                    </span>
                    {status?.label && <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium", closed ? "bg-status-actionBg" : "bg-status-attentionBg")}>{status.label}</span>}
                  </h2>
                  <div className="px-4 py-3">
                    {day.count === 0 ? (
                      <p className="text-sm text-charcoal/70">{closed ? "Centre closed — nobody rostered." : "Nobody rostered."}</p>
                    ) : (
                      <div className="flex flex-col gap-3">
                        {day.groups.map((g) => (
                          <div key={g.id}>
                            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-charcoal/70">
                              {g.color && <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: g.color }} />}
                              {g.name}
                            </h3>
                            <ul className="mt-1 flex flex-col">
                              {g.entries.map((e) => (
                                <li key={e.id} className={cn("flex flex-wrap items-baseline justify-between gap-x-3 rounded-md px-2 py-1.5 text-sm text-charcoal", e.isMe && "bg-lilac-50 font-semibold")}>
                                  <span className="min-w-0">
                                    {e.name}
                                    {e.isMe && <span className="ml-1.5 font-normal text-charcoal/70">(you)</span>}
                                    {e.tag && <span className="ml-2 rounded bg-charcoal/[0.06] px-1.5 py-0.5 text-xs font-medium">{e.tag}</span>}
                                    {e.note && <span className="block text-xs font-normal text-charcoal/70">{e.note}</span>}
                                  </span>
                                  <span className="tabular-nums">{e.hours}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    )}
                    {day.onCall.length > 0 && (
                      <p className="mt-3 border-t border-charcoal/10 pt-2 text-sm text-charcoal" data-day-on-call={day.date}>
                        On call: {day.onCall.map((o) => `${o.name}${o.isMe ? " (you)" : ""}, ${o.time.replace(/^All/, "all")}${o.note ? ` (${o.note})` : ""}`).join("; ")}
                      </p>
                    )}
                    {day.away.length > 0 && <p className="mt-3 border-t border-charcoal/10 pt-2 text-sm text-charcoal/70">Away: {day.away.join(", ")}</p>}
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
