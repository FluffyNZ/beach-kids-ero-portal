"use client";

import { Fragment, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { recordPermissions, savePurposeWording } from "@/lib/actions/child-records";
import {
  ANSWER_LABEL,
  PURPOSE_KEYS,
  answerOf,
  isFamilyAppPurpose,
  permissionFlag,
  questionFor,
  type ContactRow,
  type PermissionAnswer,
  type PermissionState,
} from "@/lib/children/records";
import type { PermissionView } from "@/lib/data/child-records";
import { Field, Notice, RecordSection, fmtDate } from "./shared";
import { cn } from "@/lib/utils";

// Permissions as a Yes / No checklist: one row per permission, two large
// boxes, tick through the list and save once. Unanswered rows stay
// "Not recorded" — never Yes. Each save is a new entry in the permission
// history (who, when, from where), so nothing earlier is overwritten.

const TONE: Record<"yes" | "no" | "none", string> = {
  yes: "bg-status-readyBg text-charcoal",
  no: "bg-status-actionBg text-charcoal",
  none: "bg-charcoal/[0.06] text-charcoal",
};

/** Yes / No / Not recorded, for summaries. */
export function PermissionPill({ state }: { state: PermissionState }) {
  const a = answerOf(state) ?? "none";
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold", TONE[a])}>
      {a === "none" ? ANSWER_LABEL.none : ANSWER_LABEL[a]}
      {state === "withdrawn" ? " (withdrawn)" : ""}
    </span>
  );
}

const WHEN = new Intl.DateTimeFormat("en-NZ", { timeZone: "Pacific/Auckland", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

export type ChecklistRow = {
  key: string;
  question: string;
  state: PermissionState;
  updated?: { by: string | null; at: string; givenBy: string; source: string } | null;
};

type Answers = Record<string, PermissionAnswer | null>;

/** The rows themselves — two big boxes per row, only one can be chosen. */
export function PermissionChecklist({ rows, answers, onAnswer, idPrefix = "perm" }: { rows: ChecklistRow[]; answers: Answers; onAnswer: (key: string, a: PermissionAnswer | null) => void; idPrefix?: string }) {
  return (
    <ul className="flex flex-col divide-y divide-charcoal/10 rounded-xl border border-charcoal/10" aria-label="Permissions" data-permission-checklist>
      {rows.map((r, i) => {
        const familyStart = isFamilyAppPurpose(r.key) && !rows.slice(0, i).some((x) => isFamilyAppPurpose(x.key));
        const saved = answerOf(r.state);
        const chosen = answers[r.key] ?? null;
        const changed = chosen !== saved && chosen !== null;
        const flag = permissionFlag(r.key, r.state);
        const name = `${idPrefix}-${r.key}`;
        const pick = (a: PermissionAnswer) => {
          // Tapping your own unsaved choice again undoes it.
          if (chosen === a && a !== saved) onAnswer(r.key, saved);
          else onAnswer(r.key, a);
        };
        return (
          <Fragment key={r.key}>
          {familyStart && (
            <li className="bg-canvas px-3 py-2 sm:px-4" data-permission-group="family-app">
              <p className="text-sm font-semibold text-charcoal">Family app</p>
              <p className="text-xs text-charcoal/70">For the parent app, which isn&apos;t switched on yet. You can record answers now; nothing is shared with families.</p>
            </li>
          )}
          <li className={cn("flex flex-col gap-2.5 px-3 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-4", flag && !changed && "bg-status-actionBg/40")} data-permission={r.key} data-state={r.state}>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-medium text-charcoal" id={`${name}-q`}>
                {r.question}
              </p>
              <p className="mt-0.5 text-xs text-charcoal/70" data-permission-status>
                {changed ? (
                  <span className="font-medium text-charcoal">
                    Changing to {chosen === "yes" ? "Yes" : "No"} — not saved yet
                  </span>
                ) : saved ? (
                  <>
                    {flag ? <span className="mr-1 rounded-full bg-status-action px-2 py-0.5 font-semibold text-white" data-flag>{flag}</span> : <span className="font-medium text-charcoal">Yes</span>}
                    {r.state === "withdrawn" && " (withdrawn)"}
                    {r.updated && (
                      <>
                        {" "}
                        · updated by {r.updated.by ?? "unknown"}, {WHEN.format(new Date(r.updated.at))}
                      </>
                    )}
                  </>
                ) : (
                  "Not recorded"
                )}
              </p>
            </div>
            <div role="radiogroup" aria-labelledby={`${name}-q`} className="grid shrink-0 grid-cols-2 gap-2 sm:w-[13.5rem]">
              {(["yes", "no"] as const).map((a) => (
                <label
                  key={a}
                  className={cn(
                    "flex h-12 cursor-pointer select-none items-center justify-center gap-2 rounded-xl border-2 text-base font-semibold transition-colors focus-within:ring-2 focus-within:ring-charcoal focus-within:ring-offset-1",
                    chosen === a
                      ? a === "yes"
                        ? "border-status-ready bg-status-readyBg text-charcoal"
                        : "border-status-action bg-status-actionBg text-charcoal"
                      : "border-charcoal/15 bg-white text-charcoal/80 hover:border-charcoal/30"
                  )}
                  data-answer={a}
                  data-checked={chosen === a}
                >
                  <input
                    type="radio"
                    className="sr-only"
                    name={name}
                    value={a}
                    checked={chosen === a}
                    onChange={() => pick(a)}
                    onClick={() => chosen === a && pick(a)}
                  />
                  <span aria-hidden="true" className={cn("flex h-5 w-5 items-center justify-center rounded-md border-2 text-xs", chosen === a ? (a === "yes" ? "border-status-ready bg-status-ready text-white" : "border-status-action bg-status-action text-white") : "border-charcoal/30")}>
                    {chosen === a ? (a === "yes" ? "✓" : "✕") : ""}
                  </span>
                  {a === "yes" ? "Yes" : "No"}
                </label>
              ))}
            </div>
          </li>
          </Fragment>
        );
      })}
    </ul>
  );
}

export type AnswerSource = { given_by: string; given_by_contact_id: string | null; evidence_reference: string; decided_on: string };

/** Who gave the answers, where from and when — once per save. */
export function AnswerSourceFields({ value, onChange, contacts, today, idPrefix = "perm" }: { value: AnswerSource; onChange: (v: AnswerSource) => void; contacts: Array<{ id: string | null; full_name: string }>; today: string; idPrefix?: string }) {
  return (
    <div className="grid grid-cols-1 gap-3 rounded-xl bg-canvas p-3 sm:grid-cols-3" data-answer-source>
      <Field label="Answers given by" htmlFor={`${idPrefix}-by`} hint="The parent or guardian.">
        <input
          id={`${idPrefix}-by`}
          className="input"
          list={`${idPrefix}-people`}
          value={value.given_by}
          autoComplete="off"
          onChange={(e) => {
            const c = contacts.find((x) => x.full_name === e.target.value);
            onChange({ ...value, given_by: e.target.value, given_by_contact_id: c?.id ?? null });
          }}
        />
        <datalist id={`${idPrefix}-people`}>
          {contacts.map((c) => (
            <option key={c.id ?? c.full_name} value={c.full_name} />
          ))}
        </datalist>
      </Field>
      <Field label="From" htmlFor={`${idPrefix}-from`} hint="e.g. Enrolment form, or an email.">
        <input id={`${idPrefix}-from`} className="input" value={value.evidence_reference} onChange={(e) => onChange({ ...value, evidence_reference: e.target.value })} />
      </Field>
      <Field label="Date given" htmlFor={`${idPrefix}-date`}>
        <input id={`${idPrefix}-date`} type="date" max={today} className="input" value={value.decided_on} onChange={(e) => onChange({ ...value, decided_on: e.target.value })} />
      </Field>
    </div>
  );
}

export function changedAnswers(rows: ChecklistRow[], answers: Answers): Record<string, PermissionAnswer> {
  const out: Record<string, PermissionAnswer> = {};
  for (const r of rows) {
    const a = answers[r.key];
    if (a && a !== answerOf(r.state)) out[r.key] = a;
  }
  return out;
}

/** Add child: the same checklist, saved with the child. */
export function newChildChecklistRows(): ChecklistRow[] {
  return PURPOSE_KEYS.map((key) => ({ key, question: questionFor(key), state: "not_recorded" as PermissionState }));
}

export function WordingEditor({ view, onDone }: { view: Pick<PermissionView, "purpose">; onDone: (msg: string) => void }) {
  const [w, setW] = useState(view.purpose.enrolment_wording);
  const [who, setWho] = useState(view.purpose.who_sees ?? "");
  const [confirmed, setConfirmed] = useState(view.purpose.wording_confirmed);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="mt-2 flex flex-col gap-2 rounded-xl bg-white p-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await savePurposeWording(view.purpose.key, { enrolment_wording: w, who_sees: who || null, confirmed });
          if (!res.ok) return setError(res.error);
          onDone(`Wording for “${questionFor(view.purpose.key)}” saved for every child.`);
        });
      }}
    >
      <Field label="Wording on Beach Kids' enrolment form" htmlFor={`w-${view.purpose.key}`}>
        <textarea id={`w-${view.purpose.key}`} rows={3} className="input" value={w} onChange={(e) => setW(e.target.value)} />
      </Field>
      {view.purpose.is_image_use && (
        <Field label="Who will see the images" htmlFor={`who-${view.purpose.key}`}>
          <input id={`who-${view.purpose.key}`} className="input" value={who} onChange={(e) => setWho(e.target.value)} />
        </Field>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        This matches the enrolment form exactly
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <button type="submit" className="btn-secondary self-end" disabled={pending}>
        Save wording
      </button>
    </form>
  );
}

/** Section 5 — the checklist on a child's profile and enrolment record. */
export function PermissionsSection({ childId, permissions, contacts, isAdmin, today, wordingHref }: { childId: string; permissions: PermissionView[]; contacts: ContactRow[]; isAdmin: boolean; today: string; /** p213: the wording applies to every child, so it is changed in Settings, not from one child's profile. */ wordingHref?: string }) {
  const router = useRouter();
  const rows: ChecklistRow[] = useMemo(
    () =>
      permissions.map((p) => ({
        key: p.purpose.key,
        question: questionFor(p.purpose.key),
        state: p.state,
        updated: p.current ? { by: p.history[0]?.entered_by_name ?? null, at: p.current.entered_at, givenBy: p.current.given_by, source: p.current.evidence_reference } : null,
      })),
    [permissions]
  );
  const saved = useMemo(() => Object.fromEntries(rows.map((r) => [r.key, answerOf(r.state)])) as Answers, [rows]);
  const [answers, setAnswers] = useState<Answers>(saved);
  useEffect(() => setAnswers(saved), [saved]);
  const guardians = contacts.filter((c) => !c.forbidden_access);
  const firstGuardian = guardians.find((c) => c.is_parent_guardian) ?? null;
  const [source, setSource] = useState<AnswerSource>({ given_by: firstGuardian?.full_name ?? "", given_by_contact_id: firstGuardian?.id ?? null, evidence_reference: "Enrolment form", decided_on: today });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [wording, setWording] = useState<string | null>(null);
  const changes = changedAnswers(rows, answers);
  const count = Object.keys(changes).length;
  const unconfirmed = permissions.filter((p) => !p.purpose.wording_confirmed).length;
  const flags = rows.map((r) => permissionFlag(r.key, r.state)).filter(Boolean) as string[];

  // Don't lose ticks by leaving the page part-way through.
  useEffect(() => {
    if (count === 0) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [count]);

  const save = () => {
    setError(null);
    setNotice(null);
    if (!source.given_by.trim()) {
      setError("Add who gave these answers (the parent or guardian).");
      document.getElementById("perm-by")?.focus();
      return;
    }
    start(async () => {
      const res = await recordPermissions(childId, { answers: changes, ...source });
      if (!res.ok) return setError(res.error);
      setNotice(res.changed === 1 ? "1 permission saved." : `${res.changed} permissions saved.`);
      router.refresh();
    });
  };

  return (
    <RecordSection
      id="permissions"
      title="5. Permissions"
      description="Tick Yes or No for each one, then save once. Each permission is separate — a No to one never changes another. Rows left blank stay Not recorded."
      status={
        flags.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5" aria-label="Permissions declined" data-permission-flags>
            {flags.map((f) => (
              <li key={f} className="rounded-full bg-status-action px-2.5 py-1 text-xs font-semibold text-white">
                {f}
              </li>
            ))}
          </ul>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3">
        <PermissionChecklist rows={rows} answers={answers} onAnswer={(k, a) => setAnswers((cur) => ({ ...cur, [k]: a }))} />

        {count > 0 && <AnswerSourceFields value={source} onChange={setSource} contacts={guardians.map((c) => ({ id: c.id, full_name: c.full_name }))} today={today} />}
        {error && <Notice tone="error">{error}</Notice>}
        {notice && count === 0 && <Notice tone="ok">{notice}</Notice>}

        <div className="sticky bottom-24 z-20 flex items-center justify-between gap-3 rounded-xl border border-charcoal/10 bg-white/95 px-3 py-2 shadow-card backdrop-blur md:bottom-3" data-permission-savebar>
          <span className="whitespace-nowrap text-sm text-charcoal/80">
            {count === 0 ? "No changes" : count === 1 ? "1 change" : `${count} changes`}
            <span className="hidden sm:inline">{count > 0 ? " to save" : ""}</span>
          </span>
          <div className="flex gap-1.5">
            {count > 0 && (
              <button type="button" className="btn-ghost h-11 whitespace-nowrap px-3" onClick={() => setAnswers(saved)} disabled={pending}>
                Undo
              </button>
            )}
            <button type="button" className="btn-primary h-11 whitespace-nowrap px-4" onClick={save} disabled={pending || count === 0} data-save="permissions">
              {pending ? "Saving…" : "Save permissions"}
            </button>
          </div>
        </div>

        <details className="rounded-xl border border-charcoal/10 px-3 py-2 text-sm" data-permission-details>
          <summary className="cursor-pointer font-medium text-lilac-700">Enrolment form wording and history</summary>
          {isAdmin && wordingHref && (
            <p className="mt-2 text-charcoal/70" data-wording-settings>
              The wording is the same for every child. <a href={wordingHref} className="font-medium text-lilac-700 underline underline-offset-4">Change it in Settings</a>.
            </p>
          )}
          {unconfirmed > 0 && (
            <div className="mt-2">
              <Notice tone="attention">
                {unconfirmed === permissions.length ? "The wording is a placeholder" : `${unconfirmed} wordings are placeholders`} — it needs replacing with the exact wording on Beach Kids&apos; enrolment form.
                {isAdmin ? (wordingHref ? " Update it in Settings." : " Use “Edit wording” on each one.") : " An admin can update it."}
              </Notice>
            </div>
          )}
          <ul className="mt-2 flex flex-col gap-3">
            {permissions.map((p) => (
              <li key={p.purpose.key} className="rounded-xl bg-canvas p-3" data-permission-history={p.purpose.key}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-charcoal">{questionFor(p.purpose.key)}</p>
                  <PermissionPill state={p.state} />
                </div>
                <p className="mt-1 text-charcoal/80">“{p.purpose.enrolment_wording}”</p>
                {p.purpose.who_sees && (
                  <p className="mt-1 text-xs text-charcoal/70">
                    <span className="font-medium">Who will see these images:</span> {p.purpose.who_sees}
                  </p>
                )}
                {p.purpose.staff_guidance && <p className="mt-1 text-xs font-medium text-charcoal">{p.purpose.staff_guidance}</p>}
                {p.history.length > 0 && (
                  <ol className="mt-2 flex flex-col gap-1 text-xs text-charcoal">
                    {p.history.map((e) => (
                      <li key={e.id}>
                        <span className="font-semibold">
                          {answerOf(e.decision) === "yes" ? "Yes" : "No"}
                          {e.decision === "withdrawn" ? " (withdrawn)" : ""}
                        </span>{" "}
                        — given by {e.given_by} on {fmtDate(e.decided_on)} · From: {e.evidence_reference}
                        {e.notes && <> · {e.notes}</>}
                        <span className="text-charcoal/60">
                          {" "}
                          · updated by {e.entered_by_name ?? "unknown"}, {WHEN.format(new Date(e.entered_at))}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
                {isAdmin && !wordingHref && (
                  <button type="button" className="mt-2 text-xs font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setWording(wording === p.purpose.key ? null : p.purpose.key)}>
                    Edit wording
                  </button>
                )}
                {wording === p.purpose.key && (
                  <WordingEditor
                    view={p}
                    onDone={(msg) => {
                      setWording(null);
                      setNotice(msg);
                      router.refresh();
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        </details>
      </div>
    </RecordSection>
  );
}
