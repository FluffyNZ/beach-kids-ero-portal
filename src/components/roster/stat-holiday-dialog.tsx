"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { applyStatHoliday, loadStatHolidayPlan } from "@/lib/actions/public-holiday-leave";
import { formatShortDate } from "@/lib/utils";
import type { StatPlan, StatPlanRow } from "@/lib/data/public-holiday-leave";

const STATUS_LABEL: Record<StatPlanRow["status"], { text: string; tone: string }> = {
  suggested: { text: "Suggested", tone: "bg-status-readyBg text-status-ready" },
  check: { text: "Check", tone: "bg-status-attentionBg text-charcoal" },
  recorded: { text: "Already recorded", tone: "bg-sky-100 text-sky-800" },
  not_suggested: { text: "Not suggested", tone: "bg-charcoal/5 text-charcoal/70" },
  not_eligible: { text: "Not employed yet", tone: "bg-charcoal/5 text-charcoal/70" },
};

/** Roster: the week's public holidays, each with "Apply statutory holiday to
 * staff". Only for public holidays — an ordinary centre closure isn't one. */
export function StatHolidayBar({ holidays }: { holidays: Array<{ date: string; name: string; recorded: number }> }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!holidays.length) return null;
  return (
    <div className="card flex flex-col gap-2 px-4 py-3 text-sm print:hidden" data-stat-bar>
      {holidays.map((h) => (
        <div key={h.date} className="flex flex-wrap items-center justify-between gap-2">
          <span>
            <span className="font-semibold text-charcoal">{h.name}</span>
            <span className="text-charcoal/70">
              {" "}
              · public holiday {formatShortDate(h.date)}
              {h.recorded > 0 ? ` · statutory holiday recorded for ${h.recorded} ${h.recorded === 1 ? "person" : "people"}` : ""}
            </span>
          </span>
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => setOpen(h.date)} data-stat-apply={h.date}>
            Apply statutory holiday to staff
          </button>
        </div>
      ))}
      {open && <StatHolidayDialog date={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function StatHolidayDialog({ date, onClose }: { date: string; onClose: () => void }) {
  const router = useRouter();
  const [plan, setPlan] = useState<StatPlan | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [hours, setHours] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const [pending, startT] = useTransition();

  useEffect(() => {
    loadStatHolidayPlan(date)
      .then((p) => {
        if ("error" in p) return setLoadError(p.error);
        setPlan(p);
        setTicked(Object.fromEntries(p.rows.map((r) => [r.staffId, r.ticked])));
        setHours(Object.fromEntries(p.rows.map((r) => [r.staffId, r.hours === null ? "" : String(r.hours)])));
      })
      .catch(() => setLoadError("Couldn't load the staff list. Try again."));
  }, [date]);

  const chosen = plan ? plan.rows.filter((r) => ticked[r.staffId] && r.status !== "recorded" && r.status !== "not_eligible") : [];
  const missingHours = chosen.filter((r) => !(Number(hours[r.staffId]) > 0));

  const save = () => {
    if (!plan) return;
    setError(null);
    setProblems({});
    if (missingHours.length) return setError(`Enter the paid hours for ${missingHours.map((r) => r.name).join(", ")}.`);
    startT(async () => {
      const r = await applyStatHoliday(
        date,
        // A ticked row with a shift that day was ticked with its warning showing.
        chosen.map((row) => ({ staffId: row.staffId, hours: Number(hours[row.staffId]), confirmShift: true }))
      );
      if (!r.ok) {
        setError(r.error);
        setProblems(r.problems ?? {});
        return;
      }
      setDone(r.saved);
      router.refresh();
    });
  };

  return (
    <Modal open onClose={onClose} title={plan ? `${plan.holidayName} · ${formatShortDate(date)}` : "Apply statutory holiday to staff"} size="lg">
      {loadError ? (
        <p className="text-sm text-status-action">{loadError}</p>
      ) : !plan ? (
        <p className="text-sm text-charcoal/70">Working out who usually works {formatShortDate(date)}…</p>
      ) : done !== null ? (
        <div className="flex flex-col gap-3 text-sm" data-stat-done>
          <p className="text-charcoal">
            Statutory Holiday Taken recorded for {done} {done === 1 ? "person" : "people"}. It shows on the roster as STAT – Paid. Smartly does the pay.
          </p>
          <div className="flex justify-end">
            <button type="button" className="btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 text-sm" data-stat-dialog>
          <p className="text-charcoal/80">
            A public holiday is paid when it falls on a day the person would otherwise work. Earlydesk suggests from usual hours and recent rosters; nobody is assumed entitled.
            Tick who should get it, check the hours, then save. Paid hours take off a 30-minute unpaid break on days over 5 hours.
          </p>
          <div className="max-h-[55vh] overflow-y-auto rounded-xl border border-charcoal/10">
            <table className="w-full text-left">
              <thead className="sticky top-0 bg-canvas text-xs text-charcoal/70">
                <tr>
                  <th className="w-10 px-3 py-2">
                    <span className="sr-only">Record</span>
                  </th>
                  <th className="px-2 py-2 font-medium">Staff member</th>
                  <th className="px-2 py-2 font-medium">Why</th>
                  <th className="w-28 px-2 py-2 font-medium">Paid hours</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/10">
                {plan.rows.map((r) => {
                  const locked = r.status === "recorded" || r.status === "not_eligible";
                  return (
                    <tr key={r.staffId} data-stat-row={r.name} data-status={r.status} className={problems[r.staffId] ? "bg-status-actionBg" : undefined}>
                      <td className="px-3 py-2 align-top">
                        <input
                          type="checkbox"
                          aria-label={`Record statutory holiday for ${r.name}`}
                          className="h-4 w-4 accent-charcoal"
                          checked={Boolean(ticked[r.staffId]) && !locked}
                          disabled={locked}
                          onChange={(e) => setTicked((t) => ({ ...t, [r.staffId]: e.target.checked }))}
                          data-stat-tick
                        />
                      </td>
                      <td className="px-2 py-2 align-top">
                        <span className="block font-medium text-charcoal">{r.name}</span>
                        <span className="text-xs text-charcoal/60">{r.roomName ?? "No usual room"}</span>
                        <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_LABEL[r.status].tone}`}>{STATUS_LABEL[r.status].text}</span>
                      </td>
                      <td className="px-2 py-2 align-top text-xs text-charcoal/80">
                        {r.reason}
                        {r.flag && (
                          <span className="mt-1 block font-medium text-charcoal" data-stat-flag>
                            ⚠ {r.flag}
                          </span>
                        )}
                        {problems[r.staffId] && (
                          <span className="mt-1 block font-medium text-status-action" role="alert" data-stat-problem>
                            {problems[r.staffId]}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2 align-top">
                        {locked ? (
                          <span className="text-xs text-charcoal/60">{r.status === "recorded" && r.hours ? `${r.hours}h` : "—"}</span>
                        ) : (
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0.25"
                            max="24"
                            step="0.25"
                            aria-label={`Paid hours for ${r.name}`}
                            className="input w-24 py-1"
                            value={hours[r.staffId] ?? ""}
                            onChange={(e) => setHours((h) => ({ ...h, [r.staffId]: e.target.value }))}
                            data-stat-hours
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {error && (
            <p className="rounded-lg bg-status-actionBg px-3 py-2 text-status-action" role="alert" data-stat-error>
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-charcoal/60">Nothing is saved until you press the button. Existing shifts and leave aren&apos;t changed.</p>
            <div className="flex gap-2">
              <button type="button" className="btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="btn-primary" disabled={pending || chosen.length === 0} onClick={save} data-stat-save>
                {pending ? "Saving…" : `Record statutory holiday for ${chosen.length} ${chosen.length === 1 ? "person" : "people"}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
