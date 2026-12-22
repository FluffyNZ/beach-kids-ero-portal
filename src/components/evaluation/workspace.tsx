import Link from "next/link";
import { ArrowLeftIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { WHANAU_PROMPT, ieDate, ieDateTime, ieTime, stageLabel } from "@/lib/evaluation/constants";
import { draftEroSummary, draftWhanauUpdate } from "@/lib/evaluation/outputs";
import type { IeOk } from "@/lib/evaluation/types";
import { FocusCard, Notice, Tabs, ieCard } from "./parts";
import { ContributeButton, type FormContext } from "./contribute";
import { FromTheRooms, type RoomItem } from "./from-rooms";
import { ExamplesTab } from "./examples";
import { KoreroTab } from "./korero";
import { ActionsImpactTab } from "./actions-impact";
import { OutputsTab } from "./outputs";
import { ConnectionsPanel, EvaluationForm, LeadsPanel, StagePanel } from "./setup";

// Rochelle's view (a lead) and management's view share this workspace. What
// each part shows comes from ie_state, which the database already filtered:
// a lead sees the originals shared with them; management sees reviewed
// excerpts, findings and summaries.

export type WorkspaceProps = {
  s: IeOk;
  mode: "management" | "lead";
  base: string;
  tab: string;
  backHref: string;
  sheetHref: string;
  summaryHref: string;
  previewHref?: string;
  newKorero?: boolean;
  focusItem?: string | null;
};

export function formContext(s: IeOk): FormContext | null {
  const e = s.evaluation;
  if (!e || !s.viewer.staffId || !["open", "draft"].includes(e.status)) return null;
  if (e.status === "draft" && !s.viewer.lead && !s.viewer.mgmt) return null;
  return { evaluationId: e.id, question: e.short_question, rooms: s.rooms, today: s.today, viewerId: s.viewer.profileId, defaultRoomId: s.viewer.roomId, audience: s.audience, colleagues: s.colleagues };
}

export function EvaluationWorkspace(p: WorkspaceProps) {
  const { s } = p;
  const e = s.evaluation!;
  const isLead = s.viewer.lead;
  const isMgmt = p.mode === "management" && s.viewer.mgmt;
  const ctx = formContext(s);
  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "examples", label: "Examples", count: isLead ? s.contributions.filter((c) => c.status === "shared").length : s.excerpts.length },
    { key: "korero", label: "Team kōrero" },
    { key: "actions", label: "Actions & impact" },
    { key: "outputs", label: "Outputs" },
    ...(isMgmt ? [{ key: "setup", label: "Set up" }, { key: "history", label: "History" }] : []),
  ];
  const tab = tabs.some((t) => t.key === p.tab) ? p.tab : "overview";
  return (
    <div className="ie-font flex flex-col gap-5 bg-[#FAF8F5]" data-ie-workspace={p.mode}>
      <div className="flex flex-col gap-3">
        <Link href={p.backHref} className="inline-flex min-h-[40px] items-center gap-1.5 self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" data-ie-back>
          <ArrowLeftIcon className="h-4 w-4" /> {p.mode === "management" ? "All evaluations" : "Centre"}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-charcoal md:text-3xl">Internal evaluation</h1>
            {p.mode === "lead" && <p className="mt-1 text-sm text-charcoal/70">You&apos;re an evaluation lead. You see the examples shared with you while you lead.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {(isLead || isMgmt) && (
              <Link href={`${p.base}${p.base.includes("?") ? "&" : "?"}tab=korero&new=1`} className="btn-secondary min-h-[44px]" data-ie-prepare>
                Prepare kōrero
              </Link>
            )}
            {ctx && <ContributeButton ctx={ctx} label="Add an example" />}
          </div>
        </div>
      </div>

      {e.status === "draft" && <Notice tone="lock">This focus is a private draft. Staff don&apos;t see it until management opens it.</Notice>}
      <FocusCard e={e} />
      <Tabs base={p.base} current={tab} tabs={tabs} />

      {tab === "overview" && <Overview {...p} ctx={ctx} isLead={isLead} isMgmt={isMgmt} />}
      {tab === "examples" && <ExamplesTab evaluationId={e.id} rooms={s.rooms} today={s.today} isLead={isLead} canInvite={isLead || isMgmt} contributions={s.contributions} excerpts={s.excerpts} invites={s.invites} responses={s.responses} focusId={p.focusItem} />}
      {tab === "korero" && <KoreroTab evaluationId={e.id} isLead={isLead} isMgmt={isMgmt} canRespond={!!s.viewer.staffId} korero={s.korero} excerpts={s.excerpts} rooms={s.rooms} responses={s.responses} findings={s.findings} openNew={p.newKorero} printHref={p.sheetHref} />}
      {tab === "actions" && <ActionsImpactTab evaluationId={e.id} isLead={isLead} isMgmt={isMgmt} viewerId={s.viewer.profileId} today={s.today} rooms={s.rooms} people={s.people} actions={s.actions} impacts={s.impacts} findings={s.findings} excerpts={s.excerpts} />}
      {tab === "outputs" && <OutputsTab evaluationId={e.id} isMgmt={isMgmt} outputs={s.outputs} releases={s.releases} whanauStart={draftWhanauUpdate(s)} eroStart={draftEroSummary(s)} sheetHref={p.sheetHref} summaryHref={p.summaryHref} />}
      {tab === "setup" && isMgmt && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]">
          <div className="flex flex-col gap-5">
            <EvaluationForm e={e} />
            <ConnectionsPanel />
          </div>
          <div className="flex flex-col gap-5">
            <StagePanel e={e} previewHref={p.previewHref ?? `${p.base}?tab=overview`} />
            <LeadsPanel evaluationId={e.id} leads={s.leads} people={s.people} />
            <section className={cn(ieCard, "p-4")}>
              <h2 className="text-lg font-semibold">New focus, same theme</h2>
              <p className="mt-1 text-sm text-charcoal/70">Starts a new draft that keeps this one, and everything in it, as it is.</p>
              <Link href={`/internal-evaluation?new=1&parent=${e.id}`} className="btn-secondary mt-3" data-ie-new-focus>Start a new focus</Link>
            </section>
          </div>
        </div>
      )}
      {tab === "history" && isMgmt && <History s={s} />}
    </div>
  );
}

function Overview(p: WorkspaceProps & { ctx: FormContext | null; isLead: boolean; isMgmt: boolean }) {
  const { s } = p;
  const items: RoomItem[] = p.isLead
    ? s.contributions.filter((c) => c.status === "shared").map((c) => ({ id: c.id, roomId: c.roomId, excerpt: c.noticed ?? "", source: c.source, author: c.creditedName ?? c.authorName, date: c.eventDate, href: `${p.base}${p.base.includes("?") ? "&" : "?"}tab=examples&item=${c.id}#ex-${c.id}` }))
    : s.excerpts.map((x) => ({ id: x.id, roomId: x.roomId, excerpt: x.excerpt, source: x.source, author: null, date: x.reviewedAt.slice(0, 10), href: `${p.base}${p.base.includes("?") ? "&" : "?"}tab=examples` }));
  const next =
    s.korero.filter((k) => k.status === "planned" && k.meetDate && k.meetDate >= s.today).sort((a, b) => (a.meetDate! + (a.meetTime ?? "")).localeCompare(b.meetDate! + (b.meetTime ?? "")))[0] ??
    s.korero.find((k) => k.status === "planned" && !k.meetDate) ??
    null;
  const g = s.gaps;
  const gapLines: string[] = [];
  if (g) {
    const empty = g.rooms.filter((r) => r.count === 0).map((r) => r.name);
    if (empty.length) gapLines.push(`No shared examples yet from ${empty.join(", ")}.`);
    if (g.whanau === 0) gapLines.push("No whānau kōrero yet.");
    if (g.childVoice === 0) gapLines.push("No examples of children's own words or choices yet.");
    if (s.evaluation && ["try", "impact"].includes(s.evaluation.stage) && g.followUps === 0) gapLines.push("No follow-up examples since the change.");
  }
  const kHref = `${p.base}${p.base.includes("?") ? "&" : "?"}tab=korero`;
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]" data-ie-overview>
      <section aria-labelledby="ie-rooms-title" className="flex flex-col gap-4">
        <FromTheRooms items={items} rooms={s.rooms} viewerId={s.viewer.profileId} />
        {g && (
          <div className={cn(ieCard, "p-4")} data-ie-gaps>
            <h3 className="text-sm font-semibold">Whose perspective is missing?</h3>
            {gapLines.length ? (
              <ul className="mt-1 list-disc pl-5 text-sm text-charcoal/85">{gapLines.map((l) => <li key={l}>{l}</li>)}</ul>
            ) : (
              <p className="mt-1 text-sm text-charcoal/75">Every room, whānau and tamariki voices are represented so far.</p>
            )}
            <p className="mt-2 text-xs text-charcoal/65">Counts help spot gaps. They aren&apos;t targets, and nobody is compared.</p>
          </div>
        )}
      </section>
      <aside className="flex flex-col gap-4">
        <section aria-labelledby="ie-next-title" className={cn(ieCard, "p-4")} data-ie-next-korero>
          <h2 id="ie-next-title" className="text-base font-semibold">Next team kōrero</h2>
          {next ? (
            <>
              <p className="mt-1 text-sm font-medium">{next.meetDate ? `${ieDate(next.meetDate, { weekday: true })}${next.meetTime ? `, ${ieTime(next.meetTime)}` : ""}` : "Date to be set"} · {next.durationMin} min</p>
              {next.question && <p className="mt-1 text-sm text-charcoal/80">{next.question}</p>}
              <Link href={kHref} className="mt-2 inline-block text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" data-ie-open-guide>Open discussion guide</Link>
            </>
          ) : (
            <>
              <p className="mt-1 text-sm text-charcoal/75">No hui booked yet.</p>
              {(p.isLead || p.isMgmt) && <Link href={`${kHref}&new=1`} className="mt-2 inline-block text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" data-ie-plan-hui>Plan one</Link>}
            </>
          )}
        </section>
        <section aria-labelledby="ie-wh-title" className={cn(ieCard, "p-4")} data-ie-whanau-card>
          <h2 id="ie-wh-title" className="text-base font-semibold">A question for whānau</h2>
          <p className="mt-1 text-sm text-charcoal/85">{WHANAU_PROMPT}</p>
          {p.ctx ? <ContributeButton ctx={p.ctx} label="Record a conversation" variant="secondary" source="whanau" className="mt-3" /> : <p className="mt-2 text-xs text-charcoal/70">Kaiako record these conversations from their own login.</p>}
        </section>
        {s.evaluation?.schedule && Object.keys(s.evaluation.schedule).length > 0 && (
          <section className={cn(ieCard, "p-4 text-sm")}>
            <h2 className="text-base font-semibold">Dates</h2>
            <ul className="mt-1 flex flex-col gap-0.5 text-charcoal/85">
              {s.evaluation.schedule.firstHui && <li>First hui {ieDate(s.evaluation.schedule.firstHui)}</li>}
              {s.evaluation.schedule.discussion && <li>Discussion {ieDate(s.evaluation.schedule.discussion)}</li>}
              {s.evaluation.schedule.trialFrom && <li>Trial {ieDate(s.evaluation.schedule.trialFrom)} to {ieDate(s.evaluation.schedule.trialTo)}</li>}
              {s.evaluation.schedule.followUp && <li>Follow-up from {ieDate(s.evaluation.schedule.followUp)}</li>}
            </ul>
          </section>
        )}
      </aside>
    </div>
  );
}

const HISTORY_WORDS: Record<string, string> = {
  created: "Created",
  edited: "Edited the focus",
  stage: "Changed the stage",
  status: "Changed the status",
  lead_added: "Added a lead",
  lead_ended: "Ended a lead's access",
  shared: "An example was shared",
  corrected: "An example was corrected",
  withdrawn: "An example was withdrawn",
  excerpt_reviewed: "Reviewed an excerpt",
  korero_planned: "Planned a kōrero",
  korero_moved: "Moved a kōrero",
  korero_held: "Held a kōrero",
  korero_cancelled: "Cancelled a kōrero",
  finding_drafted: "Drafted a finding",
  finding_edited: "Edited a finding",
  finding_confirmed: "Confirmed a finding",
  finding_published: "Shared a team summary",
  action_agreed: "Agreed a change",
  action_changed: "Changed a trial",
  task_linked: "Added a trial to Tasks",
  impact_recorded: "Recorded an impact check",
  decision: "Made a decision",
  whanau_invited: "Recorded a whānau invitation",
  output_approved: "Approved an output",
  released: "Released a summary",
  release_withdrawn: "Withdrew a release",
};

function History({ s }: { s: IeOk }) {
  const label = (h: IeOk["history"][number]) => {
    const base = HISTORY_WORDS[h.action] ?? h.action;
    if (h.action === "stage" && h.to) return `${base} to ${stageLabel(h.to)}`;
    if (h.action === "status" && h.to) return `${base} to ${h.to}`;
    return base;
  };
  return (
    <section className={cn(ieCard, "p-4")} aria-labelledby="ie-hist-title" data-ie-history>
      <h2 id="ie-hist-title" className="text-lg font-semibold">History</h2>
      <p className="mt-1 text-sm text-charcoal/70">Who did what, and when. The words people wrote aren&apos;t repeated here.</p>
      <ol className="mt-3 flex flex-col gap-1.5 text-sm">
        {s.history
          .slice()
          .reverse()
          .map((h, i) => (
            <li key={i}>
              <span className="text-charcoal/65">{ieDateTime(h.at)}</span> · {h.actorName ?? "Someone"}: {label(h)}
              {h.reason ? <span className="text-charcoal/75"> — {h.reason}</span> : null}
            </li>
          ))}
      </ol>
    </section>
  );
}
