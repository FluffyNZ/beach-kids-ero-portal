"use client";
// Holiday fees (p209): pausing weekly fees for the whole centre, switching
// them back on, and "No fees this week" for chosen children. Each change is
// reviewed first and confirmed once; the server rechecks everything before
// it saves, so a stale screen can't change a figure nobody saw.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { addDays, cn, formatCurrency, mondayOfDateString } from "@/lib/utils";
import { fmtWeek, plural } from "@/lib/finance-format";
import { NO_FEE_NOTE_MAX, NO_FEE_REASONS, NO_FEE_REASON_MAX, pauseCovering, pauseDate, pauseLabel, pausedWeeks, type FeePause } from "@/lib/fees/pause";
import { BLOCK_LABEL } from "@/lib/fees/holiday";
import { applyNoFeeWeek, loadNoFeeWeek, previewFeePause, resumeFeePause, startFeePause, withdrawNoFeeWeek, type NoFeeOutcome } from "@/lib/actions/holiday-fees";
import type { HolidayState, NoFeeChild, NoFeeWeek, PausePreview } from "@/lib/data/holiday-fees";

export const newRequestKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

type Dialog = null | { kind: "pause" } | { kind: "resume"; pause: FeePause } | { kind: "nofee"; childIds: string[]; week: string };
type Ctx = { state: HolidayState; week: string; openPause: () => void; openResume: () => void; openNoFee: (opts?: { childIds?: string[]; week?: string }) => void };
const HolidayCtx = createContext<Ctx | null>(null);
export const useHolidayFees = () => useContext(HolidayCtx);

/** Holds the three dialogs so any button on the page can open them. `week` is the billing week on screen. */
export function HolidayFeesProvider({ state, week, children }: { state: HolidayState; week: string; children: React.ReactNode }) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = useCallback(() => setDialog(null), []);
  const ctx = useMemo<Ctx>(
    () => ({
      state,
      week,
      openPause: () => setDialog({ kind: "pause" }),
      // The pause is kept with the dialog: once it's resumed the page no longer has an open pause, and the result must stay on screen.
      openResume: () => state.open && setDialog({ kind: "resume", pause: state.open }),
      openNoFee: (o) => setDialog({ kind: "nofee", childIds: o?.childIds ?? [], week: o?.week ?? week }),
    }),
    [state, week]
  );
  return (
    <HolidayCtx.Provider value={ctx}>
      {children}
      {dialog?.kind === "pause" && <PauseDialog state={state} week={week} onClose={close} />}
      {dialog?.kind === "resume" && <ResumeDialog state={state} pause={dialog.pause} onClose={close} />}
      {dialog?.kind === "nofee" && <NoFeeDialog week={dialog.week} preselect={dialog.childIds} onClose={close} />}
    </HolidayCtx.Provider>
  );
}

/** Beside the week picker: the two ways to stop fees. Admin logins only. */
export function HolidayFeeActions() {
  const h = useHolidayFees();
  // Not offered while the pause can't be read: the banner below says so.
  if (!h || !h.state.isAdmin || !h.state.ok) return null;
  if (!h.state.ready) {
    return (
      <p className="pb-2 text-xs text-charcoal/70" data-holiday-missing>
        Pausing fees needs the 0160 database update.
      </p>
    );
  }
  const paused = pauseCovering(h.state.pauses, h.week);
  return (
    <div className="flex flex-wrap gap-2" data-holiday-actions>
      {!paused && (
        <button type="button" className="btn-secondary" data-no-fee-open onClick={() => h.openNoFee()}>
          No fees this week
        </button>
      )}
      {!h.state.open && (
        <button type="button" className="btn-secondary" data-pause-open onClick={h.openPause}>
          Pause weekly fees
        </button>
      )}
    </div>
  );
}

/** "Fees paused from 21 Dec 2026 · Christmas holidays", with Resume fees. The same on Fees and Invoices. */
export function FeePauseBanner({ where }: { where: "fees" | "invoices" }) {
  const h = useHolidayFees();
  if (!h) return null;
  const { state, week } = h;
  if (!state.ok) {
    return (
      <div role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal" data-pause-unknown>
        <p className="font-medium">Earlydesk couldn&apos;t check whether fees are paused.</p>
        <p className="mt-0.5">Drafting, approving and sending are on hold until it can. Refresh the page.</p>
      </div>
    );
  }
  const p = state.open ?? (where === "fees" ? pauseCovering(state.pauses, week) : null) ?? state.current;
  if (!p) return null;
  const open = p.resumes_on === null;
  return (
    <div role="status" className="flex flex-col gap-3 rounded-xl border border-lilac-300 bg-lilac-50 px-4 py-3 text-sm text-charcoal sm:flex-row sm:items-center sm:justify-between" data-pause-banner={open ? "open" : "closed"}>
      <div>
        <p className="font-semibold">{pauseLabel(p)}</p>
        <p className="mt-0.5 text-charcoal/80">
          {open
            ? where === "fees"
              ? "No weekly fees are charged for any child from that week until you switch fees back on. Reopening the centre doesn't switch them on."
              : "Invoices for these weeks can't be created, approved, scheduled or sent. Drafts already made for them aren't owed: clear them from the Drafts tab."
            : `Fees are charged again from the week of ${pauseDate(p.resumes_on as string)}. The paused weeks stay free: nothing is billed for them later.`}
        </p>
        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          <Link href="/finances/fees/holiday" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
            Holiday fees report
          </Link>
          {where === "fees" && open && (
            <Link href="/finances/invoices?status=drafts&clear=1" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              Clear drafts for these weeks
            </Link>
          )}
        </p>
      </div>
      {open && state.canManage && (
        <button type="button" className="btn-primary shrink-0" data-resume-open onClick={h.openResume}>
          Resume fees
        </button>
      )}
    </div>
  );
}

/** A small "No fees this week" link for one child (Fees breakdown, child profile). */
export function NoFeeChildButton({ childId, week, className, label = "No fees this week" }: { childId: string; week?: string; className?: string; label?: string }) {
  const h = useHolidayFees();
  if (!h || !h.state.canManage) return null;
  return (
    <button type="button" data-no-fee-child={childId} className={className ?? "text-xs font-medium text-lilac-700 underline-offset-4 hover:underline"} onClick={() => h.openNoFee({ childIds: [childId], week })}>
      {label}
    </button>
  );
}

const chip = (on: boolean) =>
  cn(
    "rounded-full border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal",
    on ? "border-lilac-600 bg-lilac-100 text-charcoal" : "border-charcoal/15 bg-white text-charcoal hover:bg-lilac-50"
  );

/** The family-facing reason: the usual ones as chips, or a short one typed in. */
export function ReasonPicker({ value, onChange, options = NO_FEE_REASONS as readonly string[] }: { value: string; onChange: (v: string) => void; options?: readonly string[] }) {
  const [other, setOther] = useState(value !== "" && !options.includes(value));
  return (
    <fieldset className="flex flex-col gap-2" data-reason-picker>
      <legend className="mb-1.5 text-sm font-medium text-charcoal">Reason families see</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((r) => (
          <button key={r} type="button" aria-pressed={!other && value === r} data-reason={r} className={chip(!other && value === r)} onClick={() => { setOther(false); onChange(r); }}>
            {r}
          </button>
        ))}
        <button type="button" aria-pressed={other} data-reason="Other" className={chip(other)} onClick={() => { setOther(true); onChange(""); }}>
          Other
        </button>
      </div>
      {other && <input className="input" data-reason-other aria-label="Other reason families see" maxLength={NO_FEE_REASON_MAX} value={value} onChange={(e) => onChange(e.target.value)} placeholder="A few words, e.g. Staff training week" />}
      <p className="text-xs text-charcoal/70">Shown on invoices as “{value.trim() || "…"} · No charge”.</p>
    </fieldset>
  );
}

function PrivateNote({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-charcoal">
        Private note <span className="font-normal text-charcoal/70">(optional, staff only)</span>
      </span>
      <textarea className="input min-h-[4.5rem]" data-private-note maxLength={NO_FEE_NOTE_MAX} value={value} onChange={(e) => onChange(e.target.value)} />
      <span className="text-xs text-charcoal/70">Never shown on invoices, emails or statements.</span>
    </label>
  );
}

function Problem({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal" data-holiday-error>
      {children}
    </p>
  );
}

const Fact = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="rounded-xl bg-canvas px-3 py-2">
    <dt className="text-xs text-charcoal/70">{label}</dt>
    <dd className="text-base font-semibold tabular-nums text-charcoal">{value}</dd>
  </div>
);

// ---------------------------------------------------------------------------
// Pause weekly fees
// ---------------------------------------------------------------------------

function PauseDialog({ state, week, onClose }: { state: HolidayState; week: string; onClose: () => void }) {
  const router = useRouter();
  const key = useRef(newRequestKey());
  const busy = useRef(false);
  const month = Number(state.today.slice(5, 7));
  const [startsOn, setStartsOn] = useState(week);
  const [reason, setReason] = useState(month === 12 || month === 1 ? "Christmas holidays" : "Holiday");
  const [note, setNote] = useState("");
  const [mention, setMention] = useState(true);
  const [preview, setPreview] = useState<PausePreview | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ startsOn: string; reason: string; drafts: number } | null>(null);

  async function review() {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    setError(null);
    try {
      const r = await previewFeePause(startsOn);
      if (!r.ok) setError(r.error);
      else setPreview(r.preview);
    } catch {
      setError("The preview couldn't be loaded. Nothing was changed.");
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }
  async function confirm() {
    if (busy.current || !preview) return;
    busy.current = true;
    setWorking(true);
    setError(null);
    try {
      const r = await startFeePause({ startsOn, reason, note, mention, requestKey: key.current });
      if (!r.ok) setError(r.error);
      else {
        setDone({ startsOn: r.startsOn, reason: r.reason, drafts: preview.unsent.length });
        router.refresh();
      }
    } catch {
      setError("Earlydesk couldn't confirm the pause was saved. Refresh the page to check before trying again.");
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }

  const clearable = preview?.unsent.filter((u) => !u.block) ?? [];
  const locked = preview?.unsent.filter((u) => u.block) ?? [];
  const wouldCharge = preview?.weeks.reduce((s, w) => s + w.parentPays, 0) ?? 0;

  return (
    <Modal open onClose={onClose} title="Pause weekly fees" size="lg">
      {done ? (
        <div className="flex flex-col gap-4 text-sm text-charcoal" data-pause-done>
          <p className="rounded-xl bg-status-readyBg px-3 py-2 font-medium">
            Fees are paused from {pauseDate(done.startsOn)} · {done.reason}.
          </p>
          <p>Nothing is charged for any child from that week until you choose Resume fees.</p>
          {done.drafts > 0 && <p>{plural(done.drafts, "unsent invoice")} already made for these weeks {done.drafts === 1 ? "is" : "are"} still there. {done.drafts === 1 ? "It isn't" : "They aren't"} owed and can&apos;t be sent. Clear {done.drafts === 1 ? "it" : "them"} next.</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Close
            </button>
            {done.drafts > 0 && (
              <Link href="/finances/invoices?status=drafts&clear=1" className="btn-primary" data-go-clear>
                Clear drafts
              </Link>
            )}
          </div>
        </div>
      ) : !preview ? (
        <div className="flex flex-col gap-5 text-sm text-charcoal" data-pause-form>
          <p>Stops weekly fees for every child, whether they attend or not, including children who start while fees are paused. Nothing builds up to be charged later.</p>
          <label className="flex flex-col gap-1.5">
            <span className="font-medium">First week not charged</span>
            <input type="date" className="input w-44" data-pause-start value={startsOn} onChange={(e) => e.target.value && setStartsOn(mondayOfDateString(e.target.value))} />
            <span className="text-xs text-charcoal/70">Monday {pauseDate(startsOn)} ({fmtWeek(startsOn)}). Earlier weeks stay exactly as they are.</span>
          </label>
          <ReasonPicker value={reason} onChange={setReason} options={["Christmas holidays", "Holiday", "Centre closure"]} />
          <div className="rounded-xl bg-canvas px-3 py-2">
            <p className="font-medium">Until I switch fees back on</p>
            <p className="text-charcoal/80">There&apos;s no end date. Fees stay paused, even after the centre reopens, until you choose Resume fees.</p>
          </div>
          <PrivateNote value={note} onChange={setNote} />
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-charcoal/30 accent-lilac-600" checked={mention} onChange={(e) => setMention(e.target.checked)} data-pause-mention />
            <span>Mention the no-fee weeks on each family&apos;s next invoice</span>
          </label>
          {error && <Problem>{error}</Problem>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn-primary" data-pause-review disabled={working || !reason.trim()} onClick={review}>
              {working ? "Checking…" : "Review"}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 text-sm text-charcoal" data-pause-preview>
          <p>
            <span className="font-semibold">From Monday {pauseDate(startsOn)}</span> · {reason.trim()} · until you switch fees back on
          </p>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Fact label={startsOn > preview.thisWeek ? "Weeks shown" : "Weeks so far"} value={preview.weeks.length} />
            <Fact label="Children" value={Math.max(0, ...preview.weeks.map((w) => w.children))} />
            <Fact label="Family accounts" value={Math.max(0, ...preview.weeks.map((w) => w.families))} />
            <Fact label={startsOn > preview.thisWeek ? "Not charged" : "Not charged so far"} value={formatCurrency(wouldCharge)} />
          </dl>
          <ul className="flex flex-col divide-y divide-charcoal/10 rounded-xl border border-charcoal/10" data-pause-weeks>
            {preview.weeks.map((w) => (
              <li key={w.week} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-3 py-2">
                <span className="font-medium">
                  {fmtWeek(w.week)}
                  {w.week > preview.thisWeek ? " (next week)" : w.week === preview.thisWeek ? " (this week)" : ""}
                </span>
                <span className="text-charcoal/80">
                  {plural(w.children, "child", "children")} · {plural(w.families, "family account")} · would have been {formatCurrency(w.parentPays)}
                  {w.needsChecking > 0 ? ` · ${w.needsChecking} with a fee to check` : ""}
                </span>
              </li>
            ))}
            <li className="px-3 py-2 text-charcoal/80">Every later week is free too, until you resume.</li>
          </ul>

          <section className="flex flex-col gap-1.5" data-pause-unsent>
            <h3 className="font-semibold">Unsent invoices for these weeks</h3>
            {preview.unsent.length === 0 ? (
              <p className="text-charcoal/80">None.</p>
            ) : (
              <>
                <p>
                  {plural(clearable.length, "draft")} ({formatCurrency(clearable.reduce((s, u) => s + u.total, 0))}) can be cleared once fees are paused
                  {locked.length ? `; ${locked.length} ${locked.length === 1 ? "needs" : "need"} a step first` : ""}. Pausing doesn&apos;t remove them: they simply can&apos;t be approved or sent. Clearing is your next step.
                </p>
                {locked.length > 0 && (
                  <ul className="list-disc pl-5 text-charcoal/80">
                    {locked.map((u) => (
                      <li key={u.id}>
                        {u.number} · {u.familyName} · {formatCurrency(u.total)} · {BLOCK_LABEL[u.block!]}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>

          <section className="flex flex-col gap-1.5" data-pause-issued>
            <h3 className="font-semibold">Already issued for these weeks</h3>
            {preview.issued.length === 0 ? (
              <p className="text-charcoal/80">None. No family has been charged for these weeks.</p>
            ) : (
              <>
                <p>The pause never changes an issued invoice. Review each one yourself:</p>
                <ul className="flex flex-col gap-1.5">
                  {preview.issued.map((i) => (
                    <li key={i.id} className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-3 py-2">
                      <Link href={`/finances/invoices?invoice=${i.id}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                        {i.number}
                      </Link>{" "}
                      · {i.familyName} · {fmtWeek(i.week)} · {formatCurrency(i.total)}
                      <span className="block text-charcoal/80">{i.proposal}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <p className="rounded-xl bg-canvas px-3 py-2 text-charcoal/80">
            Fee agreements, bookings, attendance, 20 Hours ECE, WINZ on file, absences and every payment and credit stay exactly as they are. A family&apos;s own automatic payment at their bank isn&apos;t stopped by this: if one arrives it&apos;s kept as their credit.
          </p>

          {preview.problems.map((p) => (
            <Problem key={p}>{p}</Problem>
          ))}
          {error && <Problem>{error}</Problem>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary" disabled={working} onClick={() => { setPreview(null); setError(null); }}>
              Back
            </button>
            <button type="button" className="btn-primary" data-pause-confirm disabled={working || preview.problems.length > 0} onClick={confirm}>
              {working ? "Pausing…" : `Pause fees from ${pauseDate(startsOn)}`}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Resume fees
// ---------------------------------------------------------------------------

function ResumeDialog({ state, pause, onClose }: { state: HolidayState; pause: FeePause; onClose: () => void }) {
  const router = useRouter();
  const key = useRef(newRequestKey());
  const busy = useRef(false);
  const next = addDays(state.thisWeek, 7);
  const [choice, setChoice] = useState<"this" | "next" | "other" | null>(null);
  const [other, setOther] = useState(addDays(state.thisWeek, 14));
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const resumesOn = choice === "this" ? state.thisWeek : choice === "next" ? next : choice === "other" ? other : null;
  const valid = resumesOn !== null && resumesOn >= pause.starts_on;
  const free = resumesOn && valid ? pausedWeeks({ ...pause, resumes_on: resumesOn }, addDays(resumesOn, -7)) : [];

  async function confirm() {
    if (busy.current || !resumesOn || !valid) return;
    busy.current = true;
    setWorking(true);
    setError(null);
    try {
      const r = await resumeFeePause({ pauseId: pause.id, resumesOn, requestKey: key.current });
      if (!r.ok) setError(r.error);
      else {
        setDone(r.resumesOn);
        router.refresh();
      }
    } catch {
      setError("Earlydesk couldn't confirm fees were switched back on. Refresh the page to check before trying again.");
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }
  const option = (value: "this" | "next" | "other", label: string, disabled = false) => (
    <label className={cn("flex items-center gap-2 rounded-xl border px-3 py-2", choice === value ? "border-lilac-600 bg-lilac-50" : "border-charcoal/15", disabled && "opacity-50")}>
      <input type="radio" name="resume-week" className="h-4 w-4 accent-lilac-600" disabled={disabled} checked={choice === value} onChange={() => setChoice(value)} data-resume-choice={value} />
      <span>{label}</span>
    </label>
  );

  return (
    <Modal open onClose={onClose} title="Resume fees">
      {done ? (
        <div className="flex flex-col gap-4 text-sm text-charcoal" data-resume-done>
          <p className="rounded-xl bg-status-readyBg px-3 py-2 font-medium">Fees are charged again from the week of {pauseDate(done)}.</p>
          <p>The paused weeks stay free. {done <= state.thisWeek ? "If Tuesday's automatic drafts have already run for this week, create this week's drafts from Fees." : "Drafts are created as usual on the Tuesday of that week."}</p>
          <div className="flex justify-end">
            <button type="button" className="btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 text-sm text-charcoal" data-resume-form>
          <p>
            {pauseLabel(pause)}. Choose the first week to charge again.
          </p>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 font-medium">First week to charge again</legend>
            {option("this", `This week · Monday ${pauseDate(state.thisWeek)}`, state.thisWeek < pause.starts_on)}
            {option("next", `Next week · Monday ${pauseDate(next)}`, next < pause.starts_on)}
            {option("other", "Another Monday")}
            {choice === "other" && <input type="date" className="input w-44" data-resume-other aria-label="First Monday to charge again" value={other} min={pause.starts_on} onChange={(e) => e.target.value && setOther(mondayOfDateString(e.target.value))} />}
          </fieldset>
          {resumesOn && !valid && <Problem>Choose a Monday on or after {pauseDate(pause.starts_on)}.</Problem>}
          {resumesOn && valid && (
            <div className="rounded-xl bg-canvas px-3 py-2" data-resume-summary>
              {free.length === 0 ? (
                <p>This cancels the pause: no weeks are free, and the week of {pauseDate(resumesOn)} is charged as usual.</p>
              ) : (
                <>
                  <p className="font-medium">
                    {plural(free.length, "week")} not charged: {free.map((w) => pauseDate(w)).join(", ")}
                  </p>
                  <p className="text-charcoal/80">These stay free for good. There&apos;s no catch-up billing, and they can&apos;t be drafted later by mistake.</p>
                </>
              )}
              <p className="mt-1 text-charcoal/80">Fees are charged from the week of {pauseDate(resumesOn)}. Each child&apos;s own no-fee weeks are kept.</p>
            </div>
          )}
          {error && <Problem>{error}</Problem>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Keep fees paused
            </button>
            <button type="button" className="btn-primary" data-resume-confirm disabled={working || !valid} onClick={confirm}>
              {working ? "Saving…" : resumesOn && valid ? `Charge fees from ${pauseDate(resumesOn)}` : "Choose a week"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// No fees this week
// ---------------------------------------------------------------------------

const STATUS_NOTE: Record<Exclude<NoFeeChild["status"], "ok">, string> = {
  paused: "Fees paused this week",
  waived: "Already no fees this week",
  partial_waiver: "Has a part waiver",
  needs_checking: "Fee needs checking first",
  already_free: "Already $0 this week",
};

function NoFeeDialog({ week: initialWeek, preselect, onClose }: { week: string; preselect: string[]; onClose: () => void }) {
  const router = useRouter();
  const key = useRef(newRequestKey());
  const busy = useRef(false);
  const [week, setWeek] = useState(initialWeek);
  const [data, setData] = useState<NoFeeWeek | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set(preselect));
  const [query, setQuery] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [mention, setMention] = useState(true);
  const [step, setStep] = useState<"choose" | "review" | "done">("choose");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ outcomes: NoFeeOutcome[]; waived: number; total: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async (w: string) => {
    setData(null);
    setLoadError(null);
    try {
      const r = await loadNoFeeWeek(w);
      if (!r.ok) setLoadError(r.error);
      else setData(r.data);
    } catch {
      setLoadError("This week's fees couldn't be loaded.");
    }
  }, []);
  useEffect(() => {
    load(week);
  }, [week, load]);

  const children = data?.children ?? [];
  const eligible = children.filter((c) => c.status === "ok");
  const chosen = eligible.filter((c) => picked.has(c.childId));
  const q = query.trim().toLowerCase();
  const shown = children
    .filter((c) => !q || c.name.toLowerCase().includes(q) || c.familyName.toLowerCase().includes(q))
    .sort((a, b) => Number(preselect.includes(b.childId)) - Number(preselect.includes(a.childId)));
  const shownEligible = shown.filter((c) => c.status === "ok");
  const everyone = eligible.length > 0 && chosen.length === eligible.length;
  const hidden = chosen.filter((c) => !shown.includes(c)).length;
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Each chosen child's family: what the family pays this week now, and after.
  const familyMap = new Map<string, { name: string; kids: NoFeeChild[] }>();
  chosen.forEach((c) => {
    const k = c.familyId ?? `none-${c.childId}`;
    if (!familyMap.has(k)) familyMap.set(k, { name: c.familyName, kids: children.filter((x) => (x.familyId ?? `none-${x.childId}`) === k) });
  });
  const families = Array.from(familyMap.values()).sort((a, b) => a.name.localeCompare(b.name));
  const sum = (xs: NoFeeChild[], f: (c: NoFeeChild) => number) => Math.round(xs.reduce((s, c) => s + f(c), 0) * 100) / 100;

  async function confirm() {
    if (busy.current || !chosen.length) return;
    busy.current = true;
    setWorking(true);
    setError(null);
    try {
      const r = await applyNoFeeWeek({ weekStart: week, children: chosen.map((c) => ({ childId: c.childId, expected: c.feeTotal })), reason, note, mention, requestKey: key.current });
      if (!r.ok) setError(r.error);
      else {
        setResult(r);
        setStep("done");
        router.refresh();
      }
    } catch {
      setError("Earlydesk couldn't confirm this was saved. Close this and check the week before trying again.");
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }
  async function withdraw(c: NoFeeChild) {
    if (busy.current || !c.waiverId) return;
    busy.current = true;
    setWorking(true);
    setError(null);
    setMessage(null);
    try {
      const r = await withdrawNoFeeWeek(c.waiverId, newRequestKey());
      if (!r.ok) setError(r.error);
      else {
        setMessage(`${c.name}: ${r.message}`);
        router.refresh();
        await load(week);
      }
    } catch {
      setError("Earlydesk couldn't confirm the withdrawal. Reload and check.");
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="No fees this week" size="lg">
      {step === "done" && result ? (
        <div className="flex flex-col gap-4 text-sm text-charcoal" data-no-fee-done>
          <p className={cn("rounded-xl px-3 py-2 font-medium", result.waived ? "bg-status-readyBg" : "bg-status-attentionBg")}>
            {result.waived ? `${plural(result.waived, "child", "children")} won't be charged for ${fmtWeek(week)} (${formatCurrency(result.total)} of fees waived).` : "Nothing was changed."}
          </p>
          <ul className="flex flex-col divide-y divide-charcoal/10 rounded-xl border border-charcoal/10">
            {result.outcomes.map((o) => (
              <li key={o.childId} className="px-3 py-2" data-no-fee-outcome={o.done ? "done" : "skipped"}>
                <span className="font-medium">{o.name}</span>
                <span className="text-charcoal/70"> · {o.familyName}</span>
                <span className={cn("block", o.done ? "text-charcoal/80" : "font-medium text-status-action")}>{o.done ? o.message : `Not changed: ${o.message}`}</span>
              </li>
            ))}
          </ul>
          <p className="text-charcoal/80">No invoice was emailed and no payment or credit was touched.</p>
          <div className="flex justify-end">
            <button type="button" className="btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      ) : step === "review" ? (
        <div className="flex flex-col gap-4 text-sm text-charcoal" data-no-fee-review>
          <p>
            <span className="font-semibold">{fmtWeek(week)}</span> · {reason.trim()} · this week only
          </p>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Fact label="Children" value={chosen.length} />
            <Fact label="Family accounts" value={families.length} />
            <Fact label="Fees waived" value={formatCurrency(sum(chosen, (c) => c.feeTotal))} />
            <Fact label="Families pay less" value={formatCurrency(sum(chosen, (c) => c.parentPays))} />
          </dl>
          <ul className="flex flex-col gap-2" data-no-fee-families>
            {families.map((f) => {
              const now = sum(f.kids, (c) => c.parentPays);
              const after = sum(f.kids.filter((c) => !picked.has(c.childId) || c.status !== "ok"), (c) => c.parentPays);
              const inv = f.kids.find((c) => c.invoice)?.invoice ?? null;
              return (
                <li key={f.name + f.kids[0].childId} className="rounded-xl border border-charcoal/10 px-3 py-2" data-no-fee-family={f.name}>
                  <p className="font-medium">{f.name}</p>
                  <ul className="mt-1 flex flex-col gap-0.5">
                    {f.kids.map((c) =>
                      picked.has(c.childId) && c.status === "ok" ? (
                        <li key={c.childId} className="flex flex-wrap justify-between gap-x-4">
                          <span>
                            {c.name} · <span className="font-medium text-lilac-700">{reason.trim()} · No charge</span>
                            {c.winz > 0 ? <span className="text-charcoal/70"> · {formatCurrency(c.winz)} WINZ not applied</span> : null}
                          </span>
                          <span className="tabular-nums">
                            <span className="text-charcoal/60 line-through">{formatCurrency(c.feeTotal)}</span> {formatCurrency(0)}
                          </span>
                        </li>
                      ) : (
                        <li key={c.childId} className="flex flex-wrap justify-between gap-x-4 text-charcoal/80">
                          <span>
                            {c.name} · {c.status === "ok" ? "charged as usual" : STATUS_NOTE[c.status].toLowerCase()}
                          </span>
                          <span className="tabular-nums">{formatCurrency(c.parentPays)}</span>
                        </li>
                      )
                    )}
                  </ul>
                  <p className="mt-1 flex flex-wrap justify-between gap-x-4 border-t border-charcoal/10 pt-1 font-medium">
                    <span>Family pays this week</span>
                    <span className="tabular-nums">
                      {formatCurrency(now)} → {formatCurrency(after)}
                    </span>
                  </p>
                  {inv && (
                    <p className="mt-0.5 text-xs text-charcoal/80">
                      {inv.block === "issued"
                        ? `${inv.number} is already issued and won't be changed. Review it with the family.`
                        : inv.block
                        ? `${inv.number}: ${BLOCK_LABEL[inv.block].toLowerCase()}, so it won't be changed. Return it to draft and recalculate it before it's sent.`
                        : inv.held
                        ? `${inv.number} is on hold, so it won't be changed. Recalculate it once the held fee is checked.`
                        : inv.edited
                        ? `${inv.number} has a fee edited by hand, so it won't be changed. Recalculate or edit it yourself.`
                        : after <= 0
                        ? `Draft ${inv.number} will have nothing left to charge, so it's cleared. The no-fee record is kept.`
                        : `Draft ${inv.number} is updated for this family only. Other children's lines and discounts stay as they are.`}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="rounded-xl bg-canvas px-3 py-2 text-charcoal/80">Bookings, attendance, absences, 20 Hours ECE and WINZ on file aren&apos;t changed. No credit is used and nothing is refunded. It ends after this week.</p>
          {error && <Problem>{error}</Problem>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary" disabled={working} onClick={() => { setStep("choose"); setError(null); }}>
              Back
            </button>
            <button type="button" className="btn-primary" data-no-fee-confirm disabled={working} onClick={confirm}>
              {working ? "Saving…" : `No fees for ${plural(chosen.length, "child", "children")}`}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 text-sm text-charcoal" data-no-fee-choose>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="font-medium">Week</span>
              <input type="date" className="input w-44" data-no-fee-week value={week} onChange={(e) => { if (e.target.value) { setWeek(mondayOfDateString(e.target.value)); setPicked(new Set(preselect)); } }} />
            </label>
            <p className="pb-2 text-charcoal/70">Mon–Fri {fmtWeek(week)}</p>
          </div>
          {loadError && <Problem>{loadError}</Problem>}
          {!data && !loadError && <p className="text-charcoal/70">Loading this week&apos;s fees…</p>}
          {data && !data.state.ready && <Problem>This needs the 0160 database update (holiday fees) first.</Problem>}
          {data && !data.complete && <Problem>Fee pauses and waivers couldn&apos;t be checked for this week. Try again in a moment.</Problem>}
          {data && data.paused && <p className="rounded-xl bg-lilac-50 px-3 py-2">{pauseLabel(data.paused)}. Every child is already free this week.</p>}
          {data && data.complete && data.state.ready && !data.paused && (
            <>
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-charcoal/30 accent-lilac-600"
                      data-no-fee-all
                      checked={everyone}
                      disabled={eligible.length === 0}
                      onChange={() => setPicked(everyone ? new Set() : new Set(eligible.map((c) => c.childId)))}
                    />
                    All children for this week ({eligible.length})
                  </label>
                  <input type="search" className="input w-full sm:w-56" data-no-fee-search aria-label="Search children" placeholder="Search child or family" value={query} onChange={(e) => setQuery(e.target.value)} />
                </div>
                {q && shownEligible.length > 0 && (
                  <button type="button" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" data-no-fee-select-shown onClick={() => setPicked((prev) => new Set([...Array.from(prev), ...shownEligible.map((c) => c.childId)]))}>
                    Select the {shownEligible.length} shown by this search
                  </button>
                )}
                <ul className="flex max-h-72 flex-col divide-y divide-charcoal/10 overflow-y-auto rounded-xl border border-charcoal/10" data-no-fee-list>
                  {shown.length === 0 && <li className="px-3 py-3 text-charcoal/70">No children match.</li>}
                  {shown.map((c) => (
                    <li key={c.childId} className={cn("flex items-start gap-3 px-3 py-2", picked.has(c.childId) && c.status === "ok" && "bg-lilac-50/70")} data-no-fee-row={c.name}>
                      <input
                        type="checkbox"
                        className="mt-1 h-4 w-4 rounded border-charcoal/30 accent-lilac-600"
                        aria-label={`${c.name} (${c.familyName})`}
                        data-no-fee-tick={c.childId}
                        disabled={c.status !== "ok"}
                        checked={c.status === "ok" && picked.has(c.childId)}
                        onChange={() => toggle(c.childId)}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{c.name}</p>
                        <p className="text-xs text-charcoal/70">{c.familyName}</p>
                        {c.status !== "ok" && (
                          <p className="text-xs text-charcoal/80" data-no-fee-status={c.status}>
                            {STATUS_NOTE[c.status]}
                            {c.status === "waived" && c.reason ? ` · ${c.reason}` : ""}
                            {c.status === "waived" && c.waiverId && (
                              <>
                                {" · "}
                                <button type="button" className="font-medium text-status-action underline-offset-4 hover:underline" data-no-fee-withdraw={c.childId} disabled={working} onClick={() => withdraw(c)}>
                                  Withdraw
                                </button>
                              </>
                            )}
                          </p>
                        )}
                      </div>
                      <div className="text-right tabular-nums">
                        <p className="font-medium">{formatCurrency(c.parentPays)}</p>
                        {c.winz > 0 && <p className="text-xs text-charcoal/70">after {formatCurrency(c.winz)} WINZ</p>}
                      </div>
                    </li>
                  ))}
                </ul>
                <p aria-live="polite" className="font-medium" data-no-fee-count>
                  {chosen.length === 0
                    ? "No children selected"
                    : everyone
                    ? `Everyone is selected: all ${eligible.length} children who are charged this week`
                    : `${plural(chosen.length, "child", "children")} selected${hidden > 0 ? ` (${hidden} not shown by this search)` : ""}`}
                  {children.length > eligible.length && <span className="font-normal text-charcoal/70"> · {children.length - eligible.length} can&apos;t be selected</span>}
                </p>
              </div>
              <ReasonPicker value={reason} onChange={setReason} />
              <PrivateNote value={note} onChange={setNote} />
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-charcoal/30 accent-lilac-600" checked={mention} onChange={(e) => setMention(e.target.checked)} />
                <span>If a family has no fees at all this week, mention it on their next invoice</span>
              </label>
            </>
          )}
          {message && <p role="status" className="rounded-xl bg-status-readyBg px-3 py-2">{message}</p>}
          {error && <Problem>{error}</Problem>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn-primary" data-no-fee-review-btn disabled={!data || chosen.length === 0 || !reason.trim()} onClick={() => { setError(null); setStep("review"); }}>
              {chosen.length === 0 ? "Choose children" : !reason.trim() ? "Choose a reason" : `Review ${plural(chosen.length, "child", "children")}`}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
