"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PlusIcon } from "@/components/icons";
import { ChangeAvailabilityDrawer, savedMessage, type AvailabilityPerson } from "@/components/roster/change-availability-drawer";
import { loadAvailabilityHistory, saveAvailabilityChanges, type AvailabilityHistoryEntry } from "@/lib/actions/availability-changes";
import { addDays, formatDateTime } from "@/lib/utils";
import { clockTime, longDay, oneOffPattern, patternDay, patternLabel, patternWeekFor, shortDay, usuallyLabel, weekdayKey, type OneOffChange } from "@/lib/staff-availability";
import type { StaffAvailability } from "@/lib/types";

const STATUS = { available: "Available", open_close: "Can open or close", unavailable: "Not available" } as const;
const hours = (c: Pick<OneOffChange, "start_time" | "end_time">) => (c.start_time && c.end_time ? `${clockTime(c.start_time)}–${clockTime(c.end_time)}` : "");
const link = "min-h-[40px] rounded px-1 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline";

/** Under Usual availability: dates still to come where this person's
 * availability is different, with add, edit, remove and the full history.
 * The same records the roster and Leave & availability use. */
export function UpcomingAvailabilityChanges({ person, availability, changes, failed, today }: { person: AvailabilityPerson; availability: StaffAvailability | null; changes: OneOffChange[]; failed: boolean; today: string }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const first = person.full_name.split(" ")[0];
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<{ open: boolean; entries: AvailabilityHistoryEntry[] | null; more: boolean; error: string | null }>({ open: false, entries: null, more: false, error: null });
  const upcoming = [...changes].sort((a, b) => a.on_date.localeCompare(b.on_date));
  const usualOn = (date: string) => patternLabel(patternDay(availability, patternWeekFor(availability, date) ?? 1, weekdayKey(date)!)).toLowerCase();

  function saved(message: string) {
    setNotice(message);
    setHistory((h) => ({ ...h, open: false, entries: null }));
    startTransition(() => router.refresh());
  }

  async function remove(list: OneOffChange[]) {
    setBusy(true);
    setError(null);
    const r = await saveAvailabilityChanges({ staffId: person.id, firstName: first, changes: list.map((c) => ({ date: c.on_date, status: "regular", start: null, end: null, seen: c.updated_at })) }).catch(() => ({ ok: false as const, error: "The change couldn’t be removed. Check your connection and try again." }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setRemoving(null);
    saved(savedMessage(first, r));
  }

  async function toggleHistory() {
    if (history.open) return setHistory((h) => ({ ...h, open: false }));
    setHistory((h) => ({ ...h, open: true, error: null }));
    const r = await loadAvailabilityHistory(person.id).catch(() => ({ ok: false as const, error: "The history couldn’t be loaded. Try again." }));
    setHistory((h) => (r.ok ? { ...h, entries: r.entries, more: r.more, error: null } : { ...h, error: r.error }));
  }

  // Add change opens on this week, or next week once it's the weekend.
  const addWeek = weekdayKey(today) ? today : addDays(today, 2);

  return (
    <section className="rounded-[1.25rem] border border-charcoal/10 bg-white" aria-labelledby="upcoming-availability-heading" data-upcoming-availability>
      <div className="flex items-center justify-between gap-3 px-5 py-4 sm:px-6">
        <div>
          <h2 id="upcoming-availability-heading" className="text-base font-semibold text-charcoal">
            Upcoming availability changes
          </h2>
          {upcoming.length === 0 && !failed && <p className="text-sm text-charcoal/70">None. Usual availability applies.</p>}
        </div>
        <button
          type="button"
          className="btn-secondary min-h-[40px] shrink-0 px-3 py-1.5 text-sm"
          onClick={() => {
            setNotice(null);
            setEditing(addWeek);
          }}
        >
          <PlusIcon className="h-4 w-4" />
          Add change
        </button>
      </div>
      {failed && (
        <p role="alert" className="mx-5 mb-4 rounded-xl bg-status-attentionBg px-3.5 py-2.5 text-sm text-charcoal sm:mx-6">
          These couldn&apos;t be read just now. Refresh the page to try again.
        </p>
      )}
      {notice && (
        <p role="status" className="mx-5 mb-4 rounded-xl bg-status-readyBg px-3.5 py-2.5 text-sm text-charcoal sm:mx-6">
          {notice}
        </p>
      )}
      {upcoming.length > 0 && (
        <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
          {upcoming.map((c) => {
            const partner = c.group_id ? upcoming.find((x) => x.group_id === c.group_id && x.id !== c.id) ?? null : null;
            return (
              <li key={c.id} className="px-5 py-2.5 text-sm sm:px-6" data-change={c.on_date}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <span className="w-20 shrink-0 font-semibold text-charcoal">{shortDay(c.on_date)}</span>
                  <span className="min-w-0 flex-1 text-charcoal">
                    {STATUS[c.status]}
                    {hours(c) && <span className="whitespace-nowrap"> · {hours(c)}</span>}
                    <span className="block text-xs text-charcoal/60">{usuallyLabel({ regular: patternDay(availability, patternWeekFor(availability, c.on_date) ?? 1, weekdayKey(c.on_date)!) }).replace(/^./, (x) => x.toUpperCase())}</span>
                  </span>
                  <span className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      className={link}
                      aria-label={`Edit ${longDay(c.on_date)}`}
                      onClick={() => {
                        setNotice(null);
                        setEditing(c.on_date);
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className={link}
                      aria-label={`Remove ${longDay(c.on_date)}`}
                      onClick={() => {
                        setError(null);
                        setNotice(null);
                        setRemoving(removing === c.id ? null : c.id);
                      }}
                    >
                      Remove
                    </button>
                  </span>
                </div>
                {c.note && <p className="mt-0.5 whitespace-pre-line text-xs text-charcoal/70">Private note: {c.note}</p>}
                {removing === c.id && (
                  <div role="group" aria-label="Remove this change" className="mt-2 rounded-xl bg-canvas px-3.5 py-3">
                    <p className="text-charcoal">
                      {longDay(c.on_date)} goes back to usual: {usualOn(c.on_date)}.{partner ? ` It was recorded as a swap with ${longDay(partner.on_date)}.` : ""} Shifts aren&apos;t changed.
                    </p>
                    {error && (
                      <p role="alert" className="mt-2 rounded-lg bg-status-actionBg px-3 py-2">
                        {error}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-2">
                      {partner && (
                        <button type="button" className="btn-primary min-h-[40px]" disabled={busy} onClick={() => remove([c, partner])}>
                          Remove both days
                        </button>
                      )}
                      <button type="button" className={`${partner ? "btn-secondary" : "btn-primary"} min-h-[40px]`} disabled={busy} onClick={() => remove([c])}>
                        {busy ? "Removing…" : partner ? "Remove this day only" : "Remove change"}
                      </button>
                      <button type="button" className="btn-ghost min-h-[40px]" disabled={busy} onClick={() => setRemoving(null)}>
                        Keep
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="border-t border-charcoal/10 px-5 py-2 sm:px-6">
        <button type="button" className={`${link} -ml-1`} aria-expanded={history.open} onClick={toggleHistory}>
          {history.open ? "Hide history" : "View history"}
        </button>
        {history.open && (
          <div className="pb-3" data-availability-history>
            {history.error ? (
              <p role="alert" className="text-sm text-charcoal">{history.error}</p>
            ) : !history.entries ? (
              <p role="status" className="text-sm text-charcoal/70">Loading…</p>
            ) : history.entries.length === 0 ? (
              <p className="text-sm text-charcoal/70">No one-off changes have been recorded.</p>
            ) : (
              <ol className="divide-y divide-charcoal/10 text-sm">
                {history.entries.map((e) => (
                  <li key={e.id} className="py-2">
                    <p className="text-charcoal">
                      <span className="font-medium">{longDay(e.date, true)}</span>: {historyLine(e)}
                    </p>
                    <p className="text-xs text-charcoal/60">
                      {e.by ?? "Someone"}, {formatDateTime(e.at)}
                    </p>
                    {(e.after ?? e.before)?.note && <p className="whitespace-pre-line text-xs text-charcoal/70">Private note: {(e.after ?? e.before)!.note}</p>}
                  </li>
                ))}
              </ol>
            )}
            {history.more && <p className="pt-1 text-xs text-charcoal/60">Showing the latest 100.</p>}
          </div>
        )}
      </div>
      {editing && (
        <ChangeAvailabilityDrawer
          key={editing}
          person={person}
          weekStartDate={editing}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            saved(message);
          }}
        />
      )}
    </section>
  );
}

const describe = (x: { status: OneOffChange["status"]; start_time: string | null; end_time: string | null }) => patternLabel(oneOffPattern(x)).toLowerCase();

function historyLine(e: AvailabilityHistoryEntry): string {
  if (e.action === "added") return `${describe(e.after!)} added`;
  if (e.action === "removed") return `${describe(e.before!)} removed, back to usual`;
  const from = describe(e.before!);
  const to = describe(e.after!);
  return from === to ? `${to}, note changed` : `changed from ${from} to ${to}`;
}
