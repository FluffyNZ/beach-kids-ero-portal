import Link from "next/link";
import { MarketingPage } from "@/components/marketing/marketing-page";
import { PostThumb } from "@/components/marketing/post-thumb";
import { PostStatePill } from "@/components/marketing/post-state-pill";
import { PlatformChips } from "@/components/marketing/platform-chips";
import { EmptyState } from "@/components/ui/empty-state";
import { getMarketingPosts, getPlannerReferences, type PlannerReference } from "@/lib/data/marketing";
import { summarisePost, type PostSummary } from "@/lib/marketing/post-summary";
import { todayIso } from "@/lib/marketing/timezone";
import { nzDay } from "@/lib/marketing/format";
import { addDays, addMonths, cn, mondayOfDateString } from "@/lib/utils";

export const metadata = { title: "Marketing planner" };

export const dynamic = "force-dynamic";

type View = "list" | "month";
type Platform = "all" | "facebook" | "instagram";
type Show = "all" | "scheduled" | "planned" | "published";

const AGENDA_DAYS = 56;

function href(p: { view: View; month?: string; platform: Platform; show: Show }) {
  const q = new URLSearchParams();
  if (p.view !== "list") q.set("view", p.view);
  if (p.month) q.set("month", p.month);
  if (p.platform !== "all") q.set("platform", p.platform);
  if (p.show !== "all") q.set("show", p.show);
  const s = q.toString();
  return `/marketing/planner${s ? `?${s}` : ""}`;
}

function Segmented<T extends string>({ label, value, options, link }: { label: string; value: T; options: { value: T; label: string }[]; link: (v: T) => string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-xl border border-charcoal/10 bg-white p-1">
      {options.map((o) => (
        <Link
          key={o.value}
          href={link(o.value)}
          aria-current={o.value === value ? "true" : undefined}
          className={cn(
            "rounded-lg px-3 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal",
            o.value === value ? "bg-lilac-100 text-charcoal" : "text-charcoal/70 hover:bg-lilac-50 hover:text-charcoal"
          )}
        >
          {o.label}
        </Link>
      ))}
    </div>
  );
}

function ReferenceItem({ r }: { r: PlannerReference }) {
  return (
    <li className="flex items-center gap-3 px-5 py-2.5">
      <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-dashed border-charcoal/25 text-charcoal/60">
        <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.4">
          <rect x="2.5" y="3.5" width="11" height="10" rx="1.5" />
          <path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" strokeLinecap="round" />
        </svg>
      </span>
      <span className="min-w-0 text-sm">
        <span className="text-charcoal">{r.label}</span>
        <span className="ml-2 text-charcoal/70">{r.kind === "public_holiday" ? "Public holiday · for reference, not a post" : "Centre date · for reference"}</span>
      </span>
    </li>
  );
}

function PostItem({ p }: { p: PostSummary }) {
  return (
    <li className="relative flex items-center gap-3 px-5 py-3 hover:bg-lilac-50/60">
      <PostThumb media={p.media} className="h-10 w-10" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Link href={`/marketing/posts/${p.id}`} className="truncate text-sm font-semibold text-charcoal after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-charcoal">
          {p.title}
        </Link>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-charcoal/80">
          <PlatformChips platforms={p.platforms} />
          <span>{p.when}</span>
        </span>
      </span>
      <PostStatePill state={p.state} className="hidden shrink-0 sm:inline-flex" />
    </li>
  );
}

function dayHeading(date: string, today: string) {
  if (date === today) return `Today · ${nzDay(date)}`;
  if (date === addDays(today, 1)) return `Tomorrow · ${nzDay(date)}`;
  return nzDay(date);
}

export default async function MarketingPlannerPage({ searchParams }: { searchParams: { view?: string; month?: string; platform?: string; show?: string } }) {
  const view: View = searchParams.view === "month" ? "month" : "list";
  const platform: Platform = searchParams.platform === "facebook" || searchParams.platform === "instagram" ? searchParams.platform : "all";
  const show: Show = (["scheduled", "planned", "published"] as const).find((s) => s === searchParams.show) ?? "all";
  const today = todayIso();
  const monthKey = searchParams.month && /^\d{4}-\d{2}$/.test(searchParams.month) ? searchParams.month : today.slice(0, 7);
  const nowMs = Date.now();

  const monthStart = `${monthKey}-01`;
  const monthEnd = addMonths(monthStart, 1);
  const gridStart = mondayOfDateString(monthStart);
  let gridEnd = mondayOfDateString(monthEnd);
  if (gridEnd < monthEnd) gridEnd = addDays(gridEnd, 7);
  const rangeStart = view === "list" ? today : gridStart;
  const rangeEnd = view === "list" ? addDays(today, AGENDA_DAYS) : gridEnd;

  const [allPosts, references] = await Promise.all([getMarketingPosts(), getPlannerReferences(rangeStart, rangeEnd)]);
  const summaries = allPosts
    .map((p) => summarisePost(p, nowMs, today))
    .filter((p) => p.date && (platform === "all" || p.platforms.includes(platform)))
    .filter((p) =>
      show === "all"
        ? p.state !== "draft"
        : show === "scheduled"
          ? p.state === "scheduled" || p.state === "publishing"
          : show === "planned"
            ? p.state === "planned"
            : p.state === "published"
    );
  const overdue = view === "list" ? summaries.filter((p) => p.state === "planned" && p.date! < today) : [];
  const inRange = summaries.filter((p) => p.date! >= rangeStart && p.date! < rangeEnd && (view === "month" || p.state !== "published" || p.date! >= today));

  const byDate = new Map<string, { refs: PlannerReference[]; posts: PostSummary[] }>();
  const slot = (d: string) => byDate.get(d) ?? byDate.set(d, { refs: [], posts: [] }).get(d)!;
  for (const r of references) slot(r.date).refs.push(r);
  for (const p of inRange) slot(p.date!).posts.push(p);
  Array.from(byDate.values()).forEach((v) => v.posts.sort((a, b) => a.sortIso.localeCompare(b.sortIso)));

  const base = { view, month: view === "month" ? monthKey : undefined, platform, show };
  const monthName = new Date(`${monthStart}T12:00:00Z`).toLocaleDateString("en-NZ", { month: "long", year: "numeric", timeZone: "UTC" });

  const filters = (
    <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:justify-between">
      <Segmented label="View" value={view} options={[{ value: "list", label: "List" }, { value: "month", label: "Month" }]} link={(v) => href({ ...base, view: v, month: v === "month" ? monthKey : undefined })} />
      <div className="flex flex-wrap gap-2">
        <Segmented
          label="Accounts"
          value={platform}
          options={[
            { value: "all", label: "All accounts" },
            { value: "facebook", label: "Facebook" },
            { value: "instagram", label: "Instagram" },
          ]}
          link={(v) => href({ ...base, platform: v })}
        />
        <Segmented
          label="Status"
          value={show}
          options={[
            { value: "all", label: "Everything" },
            { value: "scheduled", label: "Scheduled" },
            { value: "planned", label: "Planned" },
            { value: "published", label: "Published" },
          ]}
          link={(v) => href({ ...base, show: v })}
        />
      </div>
    </div>
  );

  const legend = (
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-charcoal/80" aria-label="Key">
      <li className="flex items-center gap-2"><span aria-hidden="true" className="h-3 w-5 rounded bg-lilac-600" />Scheduled — will be posted</li>
      <li className="flex items-center gap-2"><span aria-hidden="true" className="h-3 w-5 rounded border border-dashed border-charcoal/50 bg-white" />Planned draft — not scheduled</li>
      <li className="flex items-center gap-2"><span aria-hidden="true" className="h-3 w-5 rounded bg-status-readyBg ring-1 ring-status-ready/40" />Published</li>
      <li className="flex items-center gap-2"><span aria-hidden="true" className="h-3 w-5 rounded bg-status-actionBg" />Needs attention</li>
      <li className="flex items-center gap-2"><span aria-hidden="true" className="h-3 w-5 rounded border border-dashed border-charcoal/25" />Reference date — not a post</li>
    </ul>
  );

  const dates = Array.from(byDate.keys()).sort();

  return (
    <MarketingPage title="Planner" description="What's going out and when, in New Zealand time. Earlydesk publishes scheduled posts once a day.">
      {filters}
      {view === "list" ? (
        <section aria-label="Upcoming" className="flex flex-col rounded-2xl border border-charcoal/10 bg-white">
          {overdue.length > 0 && (
            <div className="border-b border-charcoal/10">
              <h2 className="px-5 pb-1 pt-4 text-sm font-semibold text-charcoal">Target date passed</h2>
              <ul className="divide-y divide-charcoal/10">
                {overdue.map((p) => (
                  <PostItem key={p.id} p={p} />
                ))}
              </ul>
            </div>
          )}
          {dates.length === 0 ? (
            <EmptyState title="Nothing in the next eight weeks" description="Give a draft a target date, or schedule a post, and it will appear here." />
          ) : (
            dates.map((d) => {
              const day = byDate.get(d)!;
              return (
                <div key={d} className="border-b border-charcoal/10 last:border-b-0">
                  <h2 className="px-5 pb-1 pt-4 text-sm font-semibold text-charcoal">{dayHeading(d, today)}</h2>
                  <ul className="divide-y divide-charcoal/10 pb-1">
                    {day.refs.map((r) => (
                      <ReferenceItem key={`${r.kind}-${r.label}`} r={r} />
                    ))}
                    {day.posts.map((p) => (
                      <PostItem key={p.id} p={p} />
                    ))}
                  </ul>
                </div>
              );
            })
          )}
        </section>
      ) : (
        <section aria-label={monthName} className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-charcoal">{monthName}</h2>
            <div className="flex gap-1">
              <Link href={href({ ...base, month: addMonths(monthStart, -1).slice(0, 7) })} className="btn-secondary px-3 py-1.5" aria-label="Previous month">
                ← <span className="hidden sm:inline">Previous</span>
              </Link>
              <Link href={href({ ...base, month: today.slice(0, 7) })} className="btn-ghost px-3 py-1.5">
                This month
              </Link>
              <Link href={href({ ...base, month: addMonths(monthStart, 1).slice(0, 7) })} className="btn-secondary px-3 py-1.5" aria-label="Next month">
                <span className="hidden sm:inline">Next</span> →
              </Link>
            </div>
          </div>
          {legend}
          <div className="hidden overflow-hidden rounded-2xl border border-charcoal/10 bg-white sm:block">
            <div className="grid grid-cols-7 border-b border-charcoal/10 bg-canvas text-center text-xs font-medium text-charcoal/70">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                <div key={d} className="py-2">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {Array.from({ length: Math.round((new Date(gridEnd).getTime() - new Date(gridStart).getTime()) / 86400000) }, (_, i) => addDays(gridStart, i)).map((d) => {
                const day = byDate.get(d);
                const inMonth = d >= monthStart && d < monthEnd;
                return (
                  <div key={d} className={cn("flex min-h-[7rem] min-w-0 flex-col gap-1 border-b border-r border-charcoal/10 p-1.5 [&:nth-child(7n)]:border-r-0", !inMonth && "bg-canvas", d === today && "bg-lilac-50")}>
                    <p className={cn("text-xs", inMonth ? "text-charcoal/80" : "text-charcoal/50", d === today && "font-semibold text-charcoal")}>{Number(d.slice(8))}</p>
                    {day?.refs.map((r) => (
                      <p key={r.label} className="truncate rounded border border-dashed border-charcoal/25 px-1 py-0.5 text-xs text-charcoal/70" title={`${r.label} (reference date, not a post)`}>
                        {r.label}
                      </p>
                    ))}
                    {day?.posts.map((p) => (
                      <Link
                        key={p.id}
                        href={`/marketing/posts/${p.id}`}
                        title={`${p.title} — ${p.when}`}
                        className={cn(
                          "truncate rounded px-1 py-0.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal",
                          p.state === "scheduled" || p.state === "publishing"
                            ? "bg-lilac-600 text-white"
                            : p.state === "planned"
                              ? "border border-dashed border-charcoal/50 bg-white text-charcoal"
                              : p.state === "published"
                                ? "bg-status-readyBg text-charcoal ring-1 ring-status-ready/40"
                                : "bg-status-actionBg text-charcoal"
                        )}
                      >
                        {p.title}
                      </Link>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="flex flex-col rounded-2xl border border-charcoal/10 bg-white sm:hidden">
            {dates.filter((d) => d >= monthStart && d < monthEnd).length === 0 ? (
              <EmptyState title={`Nothing in ${monthName}`} />
            ) : (
              dates
                .filter((d) => d >= monthStart && d < monthEnd)
                .map((d) => (
                  <div key={d} className="border-b border-charcoal/10 last:border-b-0">
                    <h3 className="px-5 pb-1 pt-4 text-sm font-semibold text-charcoal">{dayHeading(d, today)}</h3>
                    <ul className="divide-y divide-charcoal/10 pb-1">
                      {byDate.get(d)!.refs.map((r) => (
                        <ReferenceItem key={r.label} r={r} />
                      ))}
                      {byDate.get(d)!.posts.map((p) => (
                        <PostItem key={p.id} p={p} />
                      ))}
                    </ul>
                  </div>
                ))
            )}
          </div>
        </section>
      )}
    </MarketingPage>
  );
}
