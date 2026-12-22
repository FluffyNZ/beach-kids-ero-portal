"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { IE_STAGES, POSSIBLE_CONNECTIONS, SCHEDULE_ROWS, STARTER_2026, ieDate, ieDateTime, stageLabel, suggestSchedule } from "@/lib/evaluation/constants";
import type { IeEvaluation, IePerson } from "@/lib/evaluation/types";
import { ieSaveEvaluation, ieSetLead, ieSetStage } from "@/lib/actions/evaluation";
import { Messages, Sel, TA, TI, newKey, panel, useRun } from "./ui";

type Lead = IePerson & { active: boolean; grantedAt: string; endedAt: string | null };

const EMPTY = { themeTitle: "", shortQuestion: "", fullQuestion: "", whyMatters: "", alreadyWorking: "", progressSigns: "", shapedBy: "", checkBack: "", whariki: "", planYear: "", startDate: "", starter: "" };

function fromEval(e: IeEvaluation) {
  return {
    themeTitle: e.theme_title,
    shortQuestion: e.short_question,
    fullQuestion: e.full_question ?? "",
    whyMatters: e.why_matters ?? "",
    alreadyWorking: e.already_working ?? "",
    progressSigns: e.progress_signs ?? "",
    shapedBy: e.shaped_by ?? "",
    checkBack: e.check_back ?? "",
    whariki: e.whariki ?? "",
    planYear: e.plan_year ? String(e.plan_year) : "",
    startDate: e.start_date ?? "",
    starter: e.starter ?? "",
  };
}

/** Create or edit the focus. Saving never opens it: that's a separate step. */
export function EvaluationForm({ e, parentId, onSaved }: { e: IeEvaluation | null; parentId?: string | null; onSaved?: (id: string) => void }) {
  const router = useRouter();
  const [f, setF] = React.useState<Record<string, string>>(e ? fromEval(e) : parentId ? { ...EMPTY } : { ...EMPTY });
  const [schedule, setSchedule] = React.useState<Record<string, string>>(e?.schedule ?? {});
  const [invite, setInvite] = React.useState(e?.invite_input ?? true);
  const [key] = React.useState(newKey);
  const { busy, error, done, run } = useRun();
  const set = (k: string) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const suggestion = suggestSchedule(f.startDate);
  return (
    <section className={cn(panel, "flex flex-col gap-4")} aria-labelledby="ie-setup-title" data-ie-setup-form>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="ie-setup-title" className="text-lg font-semibold">Our question</h2>
        {!e && (
          <button type="button" className="btn-secondary" onClick={() => setF({ ...EMPTY, ...Object.fromEntries(Object.entries(STARTER_2026).map(([k, v]) => [k, String(v)])) })} data-ie-starter>
            Use Beach Kids 2026 plan
          </button>
        )}
      </div>
      {f.starter === "beach_kids_2026" && <p className="rounded-xl bg-lilac-50 px-4 py-2 text-sm">Starting from the Beach Kids 2026 plan. Everything here can be edited.</p>}
      <div className="grid gap-3 md:grid-cols-2">
        <TI id="s-theme" label="Title" value={f.themeTitle} onChange={set("themeTitle")} maxLength={200} />
        <TI id="s-year" label="Plan year" type="number" value={f.planYear} onChange={set("planYear")} min={2020} max={2100} />
      </div>
      <TA id="s-full" label="Full evaluation question" value={f.fullQuestion} onChange={set("fullQuestion")} rows={3} optional />
      <TA id="s-short" label="The question we'll start with" hint="Short and everyday. This is what kaiako see on My day." value={f.shortQuestion} onChange={set("shortQuestion")} rows={2} maxLength={300} />
      <div className="grid gap-3 md:grid-cols-2">
        <TA id="s-why" label="Why it matters" value={f.whyMatters} onChange={set("whyMatters")} rows={2} optional />
        <TA id="s-working" label="What's already working" value={f.alreadyWorking} onChange={set("alreadyWorking")} rows={2} optional />
        <TA id="s-signs" label="Signs of progress" value={f.progressSigns} onChange={set("progressSigns")} rows={2} optional />
        <TA id="s-shaped" label="Who shaped it" value={f.shapedBy} onChange={set("shapedBy")} rows={2} optional />
        <TA id="s-check" label="When we'll check back" value={f.checkBack} onChange={set("checkBack")} rows={2} optional />
        <TI id="s-whariki" label="Te Whāriki link" value={f.whariki} onChange={set("whariki")} placeholder="Mana Tangata | Contribution" optional />
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={invite} onChange={(x) => setInvite(x.target.checked)} /> Invite kaiako input once it&apos;s open</label>

      <div className="flex flex-col gap-2 rounded-xl bg-[#FAF8F5] p-3" data-ie-schedule>
        <TI id="s-start" label="Start date" hint="Leave empty to keep it unscheduled. Management confirms the actual dates." type="date" value={f.startDate} onChange={set("startDate")} className="max-w-xs" />
        {suggestion && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">A six-week rhythm (a suggestion)</p>
              <button type="button" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setSchedule(suggestion as Record<string, string>)} data-ie-use-schedule>Use these dates</button>
            </div>
            <ul className="grid gap-2 sm:grid-cols-2">
              {SCHEDULE_ROWS.map((r) => (
                <li key={r.key} className="text-sm">
                  <span className="font-medium">{r.label}:</span> {ieDate((schedule[r.key] ?? (suggestion as any)[r.key]) as string)}
                  {r.to && ` to ${ieDate((schedule[r.to] ?? (suggestion as any)[r.to]) as string)}`}
                  {!schedule[r.key] && <span className="text-charcoal/60"> (suggested)</span>}
                </li>
              ))}
            </ul>
            {Object.keys(schedule).length > 0 && (
              <div className="grid gap-2 sm:grid-cols-3">
                {Object.keys(suggestion).map((k) => (
                  <TI key={k} id={`sch-${k}`} label={k.replace(/([A-Z])/g, " $1").toLowerCase()} type="date" value={schedule[k] ?? ""} onChange={(v) => setSchedule((x) => ({ ...x, [k]: v }))} />
                ))}
              </div>
            )}
          </>
        )}
      </div>
      <Messages error={error} done={done} />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary min-h-[44px]"
          disabled={!!busy}
          data-ie-setup-save
          onClick={async () => {
            const payload = { ...f, planYear: f.planYear || null, startDate: f.startDate || null, schedule: f.startDate ? schedule : {}, inviteInput: invite, starter: f.starter || null };
            const r = await run("s", () => ieSaveEvaluation(e ? { ...payload, id: e.id, expectedVersion: e.version } : { ...payload, clientKey: key, parentId: parentId ?? null }), e ? "Saved. Staff only see it once it's opened." : undefined);
            if (r?.ok && !e) {
              if (onSaved) onSaved((r as any).id);
              else router.push(`/internal-evaluation/${(r as any).id}?tab=setup`);
            }
          }}
        >
          {e ? "Save changes" : "Save draft"}
        </button>
      </div>
    </section>
  );
}

export function LeadsPanel({ evaluationId, leads, people }: { evaluationId: string; leads: Lead[]; people: IePerson[] }) {
  const [pick, setPick] = React.useState("");
  const { busy, error, done, run } = useRun();
  const active = leads.filter((l) => l.active);
  const candidates = people.filter((x) => !active.some((l) => l.profileId === x.profileId));
  return (
    <section className={cn(panel, "flex flex-col gap-3")} aria-labelledby="ie-leads-title" data-ie-leads>
      <h2 id="ie-leads-title" className="text-lg font-semibold">Evaluation leads</h2>
      <p className="text-sm text-charcoal/70">Leads read the examples shared with them while they&apos;re a lead. A new lead doesn&apos;t see what was shared before they started. Only current staff with an active, linked login can be chosen.</p>
      {active.length === 0 ? (
        <p className="rounded-xl bg-status-attentionBg px-4 py-2 text-sm" data-ie-no-leads>No active lead. Kaiako can still save private drafts, but nothing can be shared until there&apos;s a lead.</p>
      ) : (
        <ul className="flex flex-col gap-2" data-ie-lead-list>
          {active.map((l) => (
            <li key={l.profileId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-charcoal/10 px-3 py-2 text-sm" data-ie-lead={l.profileId}>
              <span><span className="font-medium">{l.name}</span> <span className="text-charcoal/70">· since {ieDateTime(l.grantedAt)}</span></span>
              <button type="button" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" disabled={!!busy} onClick={() => run("x", () => ieSetLead(evaluationId, l.profileId, false), "Lead access ended.")} data-ie-lead-end>
                End lead access
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <Sel id="ie-lead-pick" label="Add a lead" value={pick} onChange={setPick} placeholder="Choose a login…" options={candidates.map((x) => ({ value: x.profileId, label: `${x.name}${x.role ? ` (${x.role})` : ""}` }))} className="min-w-[14rem]" />
        <button type="button" className="btn-secondary min-h-[44px]" disabled={!pick || !!busy} onClick={() => run("a", () => ieSetLead(evaluationId, pick, true), "Lead added.").then((r) => r?.ok && setPick(""))} data-ie-lead-add>
          Add lead
        </button>
      </div>
      {leads.some((l) => !l.active) && <p className="text-xs text-charcoal/70">Earlier leads: {leads.filter((l) => !l.active).map((l) => `${l.name} (ended ${ieDateTime(l.endedAt)})`).join(", ")}</p>}
      <Messages error={error} done={done} />
    </section>
  );
}

/** Official stage and status. Management only, always with a reason. */
export function StagePanel({ e, previewHref }: { e: IeEvaluation; previewHref: string }) {
  const [stage, setStage] = React.useState(e.stage);
  const [reason, setReason] = React.useState("");
  const { busy, error, done, run } = useRun();
  const go = (st: string | null, status: string | null, msg: string) => run("g", () => ieSetStage(e.id, e.version, st, status, reason), msg).then((r) => r?.ok && setReason(""));
  return (
    <section className={cn(panel, "flex flex-col gap-3")} aria-labelledby="ie-stage-title" data-ie-stage-panel>
      <h2 id="ie-stage-title" className="text-lg font-semibold">Stage and sharing</h2>
      <p className="text-sm text-charcoal/70">Steps can move back and forth. Only management changes the official stage, and the record keeps who, when and why.</p>
      {e.status === "draft" && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#FAF8F5] p-3">
          <p className="flex-1 text-sm">This focus is a private draft. Staff can&apos;t see it yet.</p>
          <Link className="btn-secondary" href={previewHref} data-ie-preview>Preview the staff view</Link>
          <button type="button" className="btn-primary" disabled={!!busy} onClick={() => go("notice", "open", "Opened. Staff can now see the question and add examples.")} data-ie-open-focus>
            Open this focus
          </button>
        </div>
      )}
      {e.status !== "draft" && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Sel id="ie-stage" label="Official stage" value={stage} onChange={setStage} options={IE_STAGES.map((s) => ({ value: s.key, label: s.label }))} />
            <TI id="ie-stage-why" label="Why" value={reason} onChange={setReason} maxLength={1000} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={!!busy || stage === e.stage} onClick={() => go(stage, null, `Stage set to ${stageLabel(stage)}.`)} data-ie-stage-save>Change stage</button>
            {e.status === "open" && <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => go(null, "completed", "Marked complete.")} data-ie-complete>Mark complete</button>}
            {(e.status === "completed" || e.status === "archived") && <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => go(null, "open", "Reopened.")} data-ie-reopen>Reopen</button>}
            {e.status !== "archived" && <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => go(null, "archived", "Archived. It's kept, and hidden from staff.")} data-ie-archive>Archive</button>}
          </div>
        </>
      )}
      <Messages error={error} done={done} />
    </section>
  );
}

export function ConnectionsPanel() {
  return (
    <section className={cn(panel, "flex flex-col gap-2")} aria-labelledby="ie-conn-title" data-ie-connections>
      <h2 id="ie-conn-title" className="text-lg font-semibold">Possible connections</h2>
      <p className="text-sm text-charcoal/70">Not verified and not linked. These are prompts for management to check against current official wording. Nothing here marks a criterion as met, and this evaluation isn&apos;t added to the ERO Checklist automatically.</p>
      <ul className="flex flex-col gap-1 text-sm">
        {POSSIBLE_CONNECTIONS.map((c) => (
          <li key={c.code}><span className="font-medium">{c.code}</span> <span className="text-charcoal/75">· {c.note}</span> <span className="ml-1 rounded-full bg-status-attentionBg px-2 py-0.5 text-xs">Needs checking</span></li>
        ))}
      </ul>
    </section>
  );
}
