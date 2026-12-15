"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addRoomCombination, cancelRoomCombination } from "@/lib/actions/room-combinations";
import { awayDatesLabel, weekdaysBetween } from "@/lib/time-away";
import { combinedLabel, type RoomCombination } from "@/lib/room-combinations";
import { StatusPill } from "@/components/ui/status-pill";

type Room = { id: string; name: string };

/** Roster → Room ratios → Combined rooms (0115). Rooms together on set
 * days. Children and staff keep their own rooms; nothing else changes. */
export function RoomCombinationsPanel({ rooms, items, ready, today, canEdit }: { rooms: Room[]; items: RoomCombination[]; ready: boolean; today: string; canEdit: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [host, setHost] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startT] = useTransition();
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);

  const order = rooms.map((r) => r.id);
  const nameOf = (id: string) => rooms.find((r) => r.id === id)?.name ?? "Room";
  const days = start && end && end >= start ? weekdaysBetween(start, end) : 0;
  const hostOk = picked.includes(host);

  const toggle = (id: string) => {
    const next = picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    setPicked(next);
    if (!next.includes(host)) setHost(next[0] ?? "");
  };

  return (
    <section className="card flex flex-col gap-4 p-4 text-sm" aria-labelledby="combined-title" id="combined-rooms" data-combined-rooms>
      <div>
        <h2 id="combined-title" className="font-display text-lg font-semibold text-charcoal">
          Combined rooms
        </h2>
        <p className="text-charcoal/70">Rooms that are together on set days, for example over the holidays.</p>
      </div>

      {!ready ? (
        <p className="text-charcoal/70" data-combined-not-ready>
          Combining rooms needs the latest database update (migration 0115).
        </p>
      ) : (
        <>
          {items.length === 0 ? (
            <p className="text-charcoal/70" data-combined-none>
              No rooms are combined.
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-charcoal/10" data-combined-list>
              {items.map((c) => (
                <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5" data-combined-item={c.id}>
                  <span>
                    <span className="block font-semibold text-charcoal">{combinedLabel(c, nameOf, order)}</span>
                    <span className="text-charcoal/70">
                      {awayDatesLabel(c.start, c.end)} · {weekdaysBetween(c.start, c.end)} {weekdaysBetween(c.start, c.end) === 1 ? "weekday" : "weekdays"}
                      {c.note ? ` · ${c.note}` : ""}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    {c.start <= today && <StatusPill tone="attention">Combined now</StatusPill>}
                    {canEdit &&
                      (confirmCancel === c.id ? (
                        <span className="flex items-center gap-2">
                          <span className="text-charcoal/70">Stop combining these rooms?</span>
                          <button
                            type="button"
                            className="btn-secondary px-3 py-1"
                            disabled={pending}
                            data-combined-cancel-yes
                            onClick={() =>
                              startT(async () => {
                                const r = await cancelRoomCombination(c.id);
                                if (!r.ok) setError(r.error);
                                setConfirmCancel(null);
                                router.refresh();
                              })
                            }
                          >
                            Yes, cancel it
                          </button>
                          <button type="button" className="btn-ghost px-2 py-1" onClick={() => setConfirmCancel(null)}>
                            Keep
                          </button>
                        </span>
                      ) : (
                        <button type="button" className="btn-ghost px-2 py-1 text-status-action" onClick={() => setConfirmCancel(c.id)} data-combined-cancel>
                          Cancel
                        </button>
                      ))}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {canEdit && !open && (
            <div>
              <button type="button" className="btn-secondary" onClick={() => setOpen(true)} data-combined-add>
                Combine rooms
              </button>
            </div>
          )}

          {canEdit && open && (
            <form
              className="flex flex-col gap-3 rounded-xl border border-charcoal/10 p-4"
              data-combined-form
              onSubmit={(e) => {
                e.preventDefault();
                setError(null);
                startT(async () => {
                  const r = await addRoomCombination({ roomIds: picked, hostRoomId: host, start, end, note });
                  if (!r.ok) return setError(r.error);
                  setOpen(false);
                  setPicked([]);
                  setHost("");
                  setStart("");
                  setEnd("");
                  setNote("");
                  router.refresh();
                });
              }}
            >
              <fieldset className="flex flex-col gap-1.5">
                <legend className="mb-1 font-medium">Rooms to combine</legend>
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  {rooms.map((r) => (
                    <label key={r.id} className="inline-flex items-center gap-2">
                      <input type="checkbox" checked={picked.includes(r.id)} onChange={() => toggle(r.id)} data-combined-room={r.name} />
                      {r.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="flex flex-col gap-1">
                  <span className="font-medium">They&apos;ll be in</span>
                  <select className="input" value={hostOk ? host : ""} onChange={(e) => setHost(e.target.value)} disabled={picked.length < 2} data-combined-host>
                    {picked.length < 2 && <option value="">Choose two rooms first</option>}
                    {picked.map((id) => (
                      <option key={id} value={id}>
                        {nameOf(id)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium">First day</span>
                  <input type="date" className="input" min={today} value={start} onChange={(e) => { setStart(e.target.value); if (!end || end < e.target.value) setEnd(e.target.value); }} required data-combined-start />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium">Last day</span>
                  <input type="date" className="input" min={start || today} value={end} onChange={(e) => setEnd(e.target.value)} required data-combined-end />
                </label>
              </div>
              <label className="flex flex-col gap-1">
                <span className="font-medium">Note (optional)</span>
                <input className="input" maxLength={300} value={note} placeholder="For example: School holidays, low numbers" onChange={(e) => setNote(e.target.value)} data-combined-note />
              </label>
              {picked.length >= 2 && hostOk && days > 0 && (
                <p className="text-charcoal/70" data-combined-summary>
                  {picked.map(nameOf).join(" and ")} will be together in {nameOf(host)} for {days} {days === 1 ? "weekday" : "weekdays"}. Ratios, the booked sessions roll and My day count them as one group. Everyone keeps their own room.
                </p>
              )}
              {error && (
                <p role="alert" className="rounded-lg border border-status-action/40 bg-status-actionBg px-3 py-2" data-combined-error>
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button type="button" className="btn-ghost" onClick={() => { setOpen(false); setError(null); }} disabled={pending}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={pending || picked.length < 2 || !hostOk || !start || !end} data-combined-save>
                  {pending ? "Saving…" : "Combine rooms"}
                </button>
              </div>
            </form>
          )}

          {error && !open && (
            <p role="alert" className="text-status-action">
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
