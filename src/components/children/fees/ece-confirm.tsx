"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmEceAllocation, eceEarlierWeeks } from "@/lib/actions/fee-agreements";
import { formatShortDate } from "@/lib/utils";
import { DAYS, DAY_SHORT, DAY_LABEL, fmtHours, type Day, type FeeCalc, type PerDay } from "@/lib/fees/agreement";

// "20 Hours ECE to confirm": the suggested hours, day by day, with two
// actions right here. Nothing is recorded as signed until someone says it
// matches the signed agreement (or enters the hours from it). Once
// confirmed, the allocation is used every week — this only comes back if a
// booking change means it no longer fits.

const DAY_MAX = 6;
const WEEK_MAX = 20;

export function EceConfirm({ childId, weekStart, calc, canEdit, idPrefix = "ece" }: { childId: string; weekStart: string; calc: FeeCalc; canEdit: boolean; idPrefix?: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<"view" | "edit">("view");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const suggestion = calc.suggestion;
  const bookedDays = calc.days.filter((d) => d.bookedHours > 0);
  const toText = (h: PerDay<number>) => (v: Day) => String(h[v] || 0);
  const [here, setHere] = useState<Record<Day, string>>(() => Object.fromEntries(DAYS.map((d) => [d, suggestion ? toText(suggestion.here)(d) : "0"])) as Record<Day, string>);
  const [other, setOther] = useState<Record<Day, string>>(() => Object.fromEntries(DAYS.map((d) => [d, suggestion ? toText(suggestion.other)(d) : "0"])) as Record<Day, string>);

  // Earlier weeks this same confirmation could cover (not invoiced yet, same
  // agreement and bookings), so going back week by week isn't needed.
  const [earlier, setEarlier] = useState<{ earliest: string | null; weeks: number; held?: string[] }>({ earliest: null, weeks: 0 });
  // p213: going back to earlier weeks is a decision, so it starts unticked.
  const [useEarlier, setUseEarlier] = useState(false);
  useEffect(() => {
    if (!canEdit || !suggestion) return;
    let live = true;
    eceEarlierWeeks(childId, weekStart, suggestion.here, suggestion.other)
      .then((r) => live && setEarlier(r))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [canEdit, childId, weekStart, suggestion]);

  const save = (hours: PerDay<number>, elsewhere: PerDay<number>, how: "matches" | "edited") => {
    setError(null);
    start(async () => {
      const res = await confirmEceAllocation(childId, weekStart, hours, elsewhere, how, earlier.weeks > 0 && useEarlier ? "earlier" : "this_week");
      if (!res.ok) return setError(res.error);
      const drafts = res.recalculated
        ? ` ${res.recalculated === 1 ? "The flagged draft invoice was" : `${res.recalculated} flagged draft invoices were`} recalculated.`
        : "";
      const fromText = res.effectiveFrom < weekStart ? ` from the week of ${formatShortDate(res.effectiveFrom)}` : "";
      setDone(`Confirmed${fromText} — used automatically every week from then on.${drafts}`);
      setMode("view");
      router.refresh();
    });
  };

  if (done) {
    return (
      <p role="status" className="rounded-xl bg-status-readyBg px-4 py-3 text-sm text-charcoal" data-ece-confirmed>
        {done}
      </p>
    );
  }

  const num = (s: string) => (s.trim() === "" ? 0 : Number(s));
  const editProblems = (): string[] => {
    const out: string[] = [];
    let total = 0;
    for (const d of DAYS) {
      const h = num(here[d]);
      const o = num(other[d]);
      if (!Number.isFinite(h) || !Number.isFinite(o) || h < 0 || o < 0) out.push(`${DAY_LABEL[d]}: check the hours.`);
      const booked = calc.days.find((x) => x.day === d)?.bookedHours ?? 0;
      if (h > booked + 1e-9) out.push(`${DAY_LABEL[d]}: ${fmtHours(h)} is more than the ${fmtHours(booked)} booked.`);
      if (h + o > DAY_MAX + 1e-9) out.push(`${DAY_LABEL[d]}: more than ${DAY_MAX} hours in the day (here and elsewhere).`);
      total += h + o;
    }
    if (total > WEEK_MAX + 1e-9) out.push(`More than ${WEEK_MAX} hours in the week (here and elsewhere).`);
    return out;
  };

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-status-attention/50 bg-status-attentionBg/60 px-4 py-3" aria-labelledby={`${idPrefix}-confirm-title`} data-ece-confirm>
      <div>
        <h4 id={`${idPrefix}-confirm-title`} className="text-sm font-semibold text-charcoal">
          20 Hours ECE to confirm
        </h4>
        <p className="text-sm text-charcoal/80">{calc.confirmReason}</p>
      </div>

      {suggestion && mode === "view" && (
        <p className="text-sm text-charcoal" data-ece-suggested-days>
          {bookedDays.length === 0
            ? "No booked days."
            : bookedDays.map((d, i) => (
                <span key={d.day}>
                  {i > 0 && " · "}
                  <span className="font-medium">{DAY_SHORT[d.day]}</span> {fmtHours(suggestion.here[d.day])}
                  {suggestion.other[d.day] ? ` (+${fmtHours(suggestion.other[d.day])} elsewhere)` : ""}
                </span>
              ))}
        </p>
      )}

      {mode === "edit" && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[22rem] text-sm" data-ece-edit>
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-charcoal/60">
                <th className="py-1 pr-2 font-semibold">Day</th>
                <th className="px-2 py-1 font-semibold">Booked</th>
                <th className="px-2 py-1 font-semibold">ECE here</th>
                <th className="py-1 pl-2 font-semibold">ECE elsewhere</th>
              </tr>
            </thead>
            <tbody>
              {calc.days.map((d) => (
                <tr key={d.day}>
                  <td className="py-1 pr-2 font-medium">{DAY_SHORT[d.day]}</td>
                  <td className="px-2 py-1 tabular-nums text-charcoal/80">{d.bookedHours ? fmtHours(d.bookedHours) : "—"}</td>
                  <td className="px-2 py-1">
                    <input
                      aria-label={`${DAY_LABEL[d.day]} 20 Hours ECE here`}
                      className="input h-10 w-20"
                      inputMode="decimal"
                      value={here[d.day]}
                      disabled={!d.bookedHours}
                      onChange={(e) => setHere({ ...here, [d.day]: e.target.value })}
                      data-ece-here={d.day}
                    />
                  </td>
                  <td className="py-1 pl-2">
                    <input
                      aria-label={`${DAY_LABEL[d.day]} 20 Hours ECE at another service`}
                      className="input h-10 w-20"
                      inputMode="decimal"
                      value={other[d.day]}
                      onChange={(e) => setOther({ ...other, [d.day]: e.target.value })}
                      data-ece-other={d.day}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm font-medium text-status-action">
          {error}
        </p>
      )}

      {canEdit && earlier.weeks > 0 && earlier.earliest && (
        <label className="flex items-start gap-2 text-sm text-charcoal" data-ece-earlier>
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-charcoal" checked={useEarlier} onChange={(e) => setUseEarlier(e.target.checked)} disabled={pending} />
          <span>
            Also use it for the {earlier.weeks === 1 ? "week" : `${earlier.weeks} weeks`} before this (from the week of {formatShortDate(earlier.earliest)}), which {earlier.weeks === 1 ? "isn't" : "aren't"} invoiced yet. Only if the same signed agreement covered {earlier.weeks === 1 ? "it" : "them"}.
            {(earlier.held ?? []).length > 0 && (
              <span className="mt-0.5 block text-charcoal/70" data-ece-held>
                This also recalculates the draft{(earlier.held ?? []).length === 1 ? "" : "s"} on hold for the week{(earlier.held ?? []).length === 1 ? "" : "s"} of {(earlier.held ?? []).map((w) => formatShortDate(w)).join(", ")}. Left unticked, only the week on show changes and {(earlier.held ?? []).length === 1 ? "that draft stays" : "those drafts stay"} on hold.
              </span>
            )}
          </span>
        </label>
      )}

      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          {mode === "view" ? (
            <>
              {suggestion && (
                <button type="button" className="btn-primary h-11" disabled={pending} onClick={() => save(suggestion.here, suggestion.other, "matches")} data-ece-matches>
                  {pending ? "Saving…" : "Matches signed agreement"}
                </button>
              )}
              <button type="button" className="btn-secondary h-11" disabled={pending} onClick={() => setMode("edit")} data-ece-edit-open>
                Edit hours
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn-primary h-11"
                disabled={pending}
                data-ece-save
                onClick={() => {
                  const problems = editProblems();
                  if (problems.length) return setError(problems.join(" "));
                  const h = Object.fromEntries(DAYS.map((d) => [d, num(here[d])])) as PerDay<number>;
                  const o = Object.fromEntries(DAYS.map((d) => [d, num(other[d])])) as PerDay<number>;
                  save(h, o, "edited");
                }}
              >
                {pending ? "Saving…" : "Save hours from the signed agreement"}
              </button>
              <button type="button" className="btn-ghost h-11" disabled={pending} onClick={() => setMode("view")}>
                Cancel
              </button>
            </>
          )}
        </div>
      ) : (
        <p className="text-sm text-charcoal/70">An admin can confirm this against the signed agreement.</p>
      )}
      <p className="text-xs text-charcoal/60">Until it&apos;s confirmed, the fee is an estimate and the family&apos;s draft invoice is flagged so it isn&apos;t sent. Nothing is claimed for funding from a suggestion.</p>
    </section>
  );
}
