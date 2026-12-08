"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { saveDailyCheck, removeDailySignOff } from "@/lib/actions/health-safety";
import {
  CATEGORY_LABEL,
  CATEGORY_ORDER,
  nzNowTime,
  nzStamp,
  shortDay,
  timeLabel,
  weekStartOf,
  type ItemCategory,
} from "@/lib/health-safety/dates";
import type { DailyCheckData } from "@/lib/data/health-safety";
import { DayStatePill, SetupNote } from "./hs-ui";
import { HazardList } from "./hazard-list";

type Notice = { tone: "ready" | "info" | "error"; text: string } | null;

function initialTicks(d: DailyCheckData): string[] {
  if (d.day?.itemsChecked) {
    const ids = new Set(d.day.itemsChecked);
    return d.items.filter((i) => i.id && ids.has(i.id)).map((i) => i.key);
  }
  const legacyRecorded = d.state === "saved" || d.state === "signed_off";
  if (!d.schemaReady || legacyRecorded) return d.items.filter((i) => i.weekTicked).map((i) => i.key);
  return [];
}

/** One room's check for one day: room and date first, then the checklist,
 * hazards found, who did it, and Save / Save and sign off. A signed-off
 * record opens read-only and can be reopened for editing. */
export function DailyCheck({ data }: { data: DailyCheckData }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [mode, setMode] = useState<"edit" | "view">(data.state === "signed_off" ? "view" : "edit");
  const [ticks, setTicks] = useState<string[]>(() => initialTicks(data));
  const [staffId, setStaffId] = useState(data.day?.staffId ?? "");
  const [time, setTime] = useState(() => (data.day?.completedTime ? data.day.completedTime.slice(0, 5) : data.date === data.today ? nzNowTime() : ""));
  const [notes, setNotes] = useState(data.day?.notes ?? "");
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  // A different room or date is a different record: start from its own data.
  const recordKey = `${data.room.id}/${data.date}`;
  useEffect(() => {
    setTicks(initialTicks(data));
    setStaffId(data.day?.staffId ?? "");
    setTime(data.day?.completedTime ? data.day.completedTime.slice(0, 5) : data.date === data.today ? nzNowTime() : "");
    setNotes(data.day?.notes ?? "");
    setDirty(false);
    setMode(data.state === "signed_off" ? "view" : "edit");
    setNotice(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordKey]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const tickSet = useMemo(() => new Set(ticks), [ticks]);
  const groups = useMemo(() => {
    const map = new Map<ItemCategory, typeof data.items>();
    data.items.forEach((i) => map.set(i.category, [...(map.get(i.category) ?? []), i]));
    return CATEGORY_ORDER.filter((c) => map.has(c)).map((c) => ({ category: c, items: map.get(c)! }));
  }, [data.items]);

  const change = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setDirty(true);
    setNotice(null);
  };
  const toggle = (key: string) => change(setTicks)(tickSet.has(key) ? ticks.filter((k) => k !== key) : [...ticks, key]);

  function save(signOff: boolean) {
    setNotice(null);
    startTransition(async () => {
      const result = await saveDailyCheck({
        roomId: data.room.id,
        date: data.date,
        checkedKeys: ticks,
        staffId: staffId || null,
        completedTime: time || null,
        notes: notes || null,
        signOff,
      });
      if (!result.success) {
        setNotice({ tone: "error", text: `Not saved. ${result.error}` });
        return;
      }
      setDirty(false);
      if (result.signedOff) {
        setMode("view");
        setNotice({ tone: "ready", text: signOff ? "Saved and signed off." : "Changes saved. The check is still signed off." });
      } else {
        setNotice({ tone: "info", text: "Saved. This check isn't signed off yet." });
      }
      router.refresh();
    });
  }

  function unsign() {
    setNotice(null);
    startTransition(async () => {
      const result = await removeDailySignOff(data.room.id, data.date);
      if (!result.success) {
        setNotice({ tone: "error", text: result.error });
        return;
      }
      setMode("edit");
      setNotice({ tone: "info", text: "Sign-off removed. The record is kept and can be signed off again." });
      router.refresh();
    });
  }

  function go(roomId: string, date: string) {
    if (dirty) {
      setNotice({ tone: "error", text: "Save or discard your changes before switching room or date." });
      return;
    }
    router.push(`/records/hazards/rooms/${roomId}/${date}`);
  }

  function discard() {
    setTicks(initialTicks(data));
    setStaffId(data.day?.staffId ?? "");
    setTime(data.day?.completedTime ? data.day.completedTime.slice(0, 5) : data.date === data.today ? nzNowTime() : "");
    setNotes(data.day?.notes ?? "");
    setDirty(false);
    setNotice(null);
    if (data.state === "signed_off") setMode("view");
  }

  const staffName = data.staff.find((s) => s.id === (data.day?.staffId ?? ""))?.name ?? data.day?.staffName ?? null;
  const tickedCount = data.items.filter((i) => tickSet.has(i.key)).length;
  const legacyTicks = !data.day?.itemsChecked && (data.state === "saved" || data.state === "signed_off" || !data.schemaReady);

  return (
    <div className="flex flex-col gap-5">
      {/* Room and date */}
      <section aria-label="Room and date" className="card flex flex-col gap-3 p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="check-room">
              Room
            </label>
            <select id="check-room" className="input" value={data.room.id} onChange={(e) => go(e.target.value, data.date)}>
              {data.rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="check-date">
              Date
            </label>
            <input
              id="check-date"
              type="date"
              className="input"
              max={data.today}
              value={data.date}
              onChange={(e) => e.target.value && go(data.room.id, e.target.value)}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DayStatePill state={data.state} />
          {dirty && <span className="inline-flex items-center gap-1.5 text-sm text-charcoal"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-status-attention" />Unsaved changes</span>}
          {!dirty && data.day?.savedAt && data.state !== "signed_off" && <span className="text-sm text-charcoal/70">Last saved {nzStamp(data.day.updatedAt ?? data.day.savedAt)}</span>}
        </div>
      </section>

      {notice && (
        <p
          role={notice.tone === "error" ? "alert" : "status"}
          className={cn(
            "rounded-xl px-3.5 py-2.5 text-sm text-charcoal",
            notice.tone === "error" ? "bg-status-actionBg" : notice.tone === "ready" ? "bg-status-readyBg" : "bg-lilac-50"
          )}
        >
          {notice.text}
        </p>
      )}

      {mode === "view" ? (
        <>
          <section aria-labelledby="who" className="card p-4 sm:p-5">
            <h2 id="who" className="text-base font-semibold text-charcoal">
              Recorded
            </h2>
            <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-charcoal/60">Completed by</dt>
                <dd className="font-medium text-charcoal">{staffName ?? "Not recorded"}</dd>
              </div>
              <div>
                <dt className="text-charcoal/60">Time</dt>
                <dd className="font-medium text-charcoal">{timeLabel(data.day?.completedTime) ?? "Not recorded"}</dd>
              </div>
              <div>
                <dt className="text-charcoal/60">Signed off</dt>
                <dd className="font-medium text-charcoal">{data.day?.signedOff ? nzStamp(data.day.signedOffAt) ?? "Yes" : "Not signed off"}</dd>
              </div>
              {data.day?.notes && (
                <div className="sm:col-span-2">
                  <dt className="text-charcoal/60">Notes</dt>
                  <dd className="whitespace-pre-wrap text-charcoal">{data.day.notes}</dd>
                </div>
              )}
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setMode("edit")}>
                Edit record
              </button>
              {data.day?.signedOff && (
                <button type="button" className="btn-ghost min-h-[44px]" disabled={pending} onClick={unsign}>
                  Remove sign-off
                </button>
              )}
            </div>
          </section>

          <section aria-labelledby="checked" className="card p-4 sm:p-5">
            <h2 id="checked" className="text-base font-semibold text-charcoal">
              What was checked
            </h2>
            <p className="mt-1 text-sm text-charcoal/70">
              {tickedCount} of {data.items.length} items ticked
              {legacyTicks ? " — ticks are from the week's chart, which was kept once per week" : ""}
            </p>
            <div className="mt-3 flex flex-col gap-4">
              {groups.map((g) => (
                <div key={g.category}>
                  <h3 className="text-sm font-semibold text-charcoal">{CATEGORY_LABEL[g.category]}</h3>
                  <ul className="mt-1.5 flex flex-col gap-1">
                    {g.items.map((i) => (
                      <li key={i.key} className="flex items-start gap-2 text-sm text-charcoal">
                        <span aria-hidden="true" className={cn("mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded text-[10px] font-bold", tickSet.has(i.key) ? "bg-charcoal text-white" : "border border-charcoal/30")}>
                          {tickSet.has(i.key) ? "✓" : ""}
                        </span>
                        <span>
                          {i.text}
                          <span className="sr-only">{tickSet.has(i.key) ? " — ticked" : " — not ticked"}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        </>
      ) : (
        <section aria-labelledby="items" className="card p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="items" className="text-base font-semibold text-charcoal">
              Check items
            </h2>
            <span className="text-sm text-charcoal/70" aria-live="polite">
              {tickedCount} of {data.items.length} ticked
            </span>
          </div>
          {!data.schemaReady && <SetupNote>Until database update 0070 is run, ticks are kept once for the whole week, as on the paper chart.</SetupNote>}
          <div className="mt-2 flex gap-4">
            <button type="button" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => change(setTicks)(data.items.map((i) => i.key))}>
              Tick all
            </button>
            <button type="button" className="text-sm font-medium text-charcoal/70 underline-offset-4 hover:underline" onClick={() => change(setTicks)([])}>
              Clear
            </button>
          </div>
          <div className="mt-3 flex flex-col gap-4">
            {groups.map((g) => (
              <fieldset key={g.category}>
                <legend className="text-sm font-semibold text-charcoal">{CATEGORY_LABEL[g.category]}</legend>
                <div className="mt-1.5 flex flex-col">
                  {g.items.map((i) => (
                    <label key={i.key} className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-lg px-2 py-2.5 text-sm text-charcoal hover:bg-lilac-50/70">
                      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 rounded accent-charcoal" checked={tickSet.has(i.key)} onChange={() => toggle(i.key)} />
                      <span>{i.text}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="found" className="card p-4 sm:p-5">
        <h2 id="found" className="text-base font-semibold text-charcoal">
          {data.hazardsScope === "day" ? "Hazards found" : "Hazards on this week's chart"}
        </h2>
        <p className="mb-3 mt-1 text-sm text-charcoal/70">Each hazard stays open until its follow-up is completed, even after the check is signed off.</p>
        <HazardList
          hazards={data.hazards}
          today={data.today}
          schemaReady={data.schemaReady}
          addTo={{ roomId: data.room.id, date: data.date }}
          emptyText={data.hazardsScope === "day" ? "No hazards recorded for this check." : "No hazards on this week's chart."}
          onChanged={(text) => setNotice({ tone: "info", text })}
        />
      </section>

      {mode === "edit" && (
        <section aria-labelledby="signoff" className="card p-4 sm:p-5">
          <h2 id="signoff" className="text-base font-semibold text-charcoal">
            Who completed it
          </h2>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="check-staff">
                Completed by
              </label>
              <select id="check-staff" className="input" value={staffId} onChange={(e) => change(setStaffId)(e.target.value)}>
                <option value="">Choose a staff member…</option>
                {data.staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.former ? " (former)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="check-time">
                Time
              </label>
              <input id="check-time" type="time" className="input" value={time} onChange={(e) => change(setTime)(e.target.value)} />
            </div>
            {data.schemaReady && (
              <div className="sm:col-span-2">
                <label className="label" htmlFor="check-notes">
                  Notes (optional)
                </label>
                <textarea id="check-notes" rows={2} className="input" value={notes} onChange={(e) => change(setNotes)(e.target.value)} />
              </div>
            )}
          </div>
          {data.items.length - tickedCount > 0 && (
            <p className="mt-3 text-sm text-charcoal/70">
              {data.items.length - tickedCount} item{data.items.length - tickedCount === 1 ? " isn't" : "s aren't"} ticked.
            </p>
          )}
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {dirty && (
              <button type="button" className="btn-ghost min-h-[44px]" onClick={discard}>
                Discard changes
              </button>
            )}
            <button type="button" className="btn-secondary min-h-[44px]" disabled={pending} onClick={() => save(false)}>
              {pending ? "Saving…" : data.state === "signed_off" ? "Save changes" : "Save"}
            </button>
            {data.state !== "signed_off" && (
              <button type="button" className="btn-primary min-h-[44px]" disabled={pending} onClick={() => save(true)}>
                {pending ? "Saving…" : "Save and sign off"}
              </button>
            )}
          </div>
          <p className="mt-2 text-xs text-charcoal/60 sm:text-right">Save keeps your progress. Signing off marks today&apos;s check complete.</p>
        </section>
      )}

      <section aria-label="More" className="flex flex-col gap-1.5 text-sm">
        <p className="text-charcoal/70">
          Paper checklist?{" "}
          {data.checkId ? (
            <Link href={`/records/hazards/${data.checkId}#paper`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              {data.hasPhoto ? "View the photo on the week's chart" : "Attach a photo to the week's chart"}
            </Link>
          ) : (
            <Link href="/records/hazards#import" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              Import from a photo
            </Link>
          )}
        </p>
        {data.checkId && (
          <p className="text-charcoal/70">
            <Link href={`/records/hazards/${data.checkId}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              View {data.room.name}&apos;s week of {shortDay(weekStartOf(data.date), data.today)}
            </Link>
          </p>
        )}
      </section>
    </div>
  );
}
