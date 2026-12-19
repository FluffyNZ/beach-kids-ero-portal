"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { recordSettlingVisit, type RecordVisitInput } from "@/lib/actions/settling";
import { STATUS_LABEL, longDay, timesWords } from "@/lib/settling/plan";
import type { DayVisit } from "@/lib/data/settling";
import { cn } from "@/lib/utils";

const field = "rounded-xl border border-charcoal/15 px-2 py-1.5 text-sm";
const CHOICES: RecordVisitInput["status"][] = ["planned", "confirmed", "attended", "did_not_attend", "cancelled"];

/** Attendance → Settling visits this week (0148). Kept apart from the weekly hours above:
 * a settling visit is never a booking, never counts as confirmed hours and never goes on an invoice. */
export function SettlingVisitsWeek({ visits, today }: { visits: DayVisit[]; today: string }) {
  if (!visits.length) return null;
  return (
    <section className="rounded-2xl border border-charcoal/10 bg-white" data-settling-week-panel>
      <div className="border-b border-charcoal/10 px-5 py-3">
        <h2 className="text-base font-semibold text-charcoal">Settling visits this week</h2>
        <p className="text-sm text-charcoal/70">Record what happened at each visit. These aren&apos;t bookings: they don&apos;t count as confirmed hours and never go on an invoice. Children here for a visit are counted for staffing at their visit times.</p>
      </div>
      <ul className="divide-y divide-charcoal/10">
        {visits.map((v) => <VisitRow key={v.id} v={v} today={today} />)}
      </ul>
    </section>
  );
}

function VisitRow({ v, today }: { v: DayVisit; today: string }) {
  const router = useRouter();
  const [status, setStatus] = useState<RecordVisitInput["status"]>(v.status === "rescheduled" ? "cancelled" : (v.status as RecordVisitInput["status"]));
  const [arrived, setArrived] = useState(v.arrivedAt ?? "");
  const [left, setLeft] = useState(v.leftAt ?? "");
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, start] = useTransition();
  const future = v.date > today;
  const dirty = status !== v.status || (status === "attended" && (arrived !== (v.arrivedAt ?? "") || left !== (v.leftAt ?? "")));
  const badTimes = status === "attended" && arrived && left && left <= arrived;
  const save = () =>
    start(async () => {
      setMsg(null);
      const res = await recordSettlingVisit({ visitId: v.id, childId: v.childId, status, arrived: arrived || null, left: left || null });
      if (!res.ok) { setMsg({ text: res.error, error: true }); return; }
      setMsg({ text: "Saved.", error: false });
      router.refresh();
    });
  return (
    <li className="flex flex-col gap-2 px-5 py-3 lg:flex-row lg:items-center lg:justify-between" data-settling-attend={v.id}>
      <div className="min-w-0">
        <p className="text-sm font-medium text-charcoal">
          {v.childName} <span className="font-normal text-charcoal/70">· {longDay(v.date)} · {timesWords(v.start, v.end) || "times not set"}{v.roomName ? ` · ${v.roomName}` : ""}</span>
        </p>
        {v.parentNote && <p className="text-xs text-charcoal/70">{v.parentNote}</p>}
        <Link href={`/children/${v.childId}?tab=bookings#settling-plan`} className="text-xs font-medium text-lilac-700 hover:underline">Open plan</Link>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col text-xs text-charcoal/70">Status
          <select className={field} value={status} onChange={(e) => { setStatus(e.target.value as RecordVisitInput["status"]); setMsg(null); }} data-settling-attend-status>
            {CHOICES.map((c) => <option key={c} value={c} disabled={future && (c === "attended" || c === "did_not_attend")}>{STATUS_LABEL[c]}</option>)}
          </select>
        </label>
        {status === "attended" && (
          <>
            <label className="flex flex-col text-xs text-charcoal/70">Arrived<input type="time" className={field} value={arrived} onChange={(e) => setArrived(e.target.value)} data-settling-arrived /></label>
            <label className="flex flex-col text-xs text-charcoal/70">Left<input type="time" className={field} value={left} onChange={(e) => setLeft(e.target.value)} data-settling-left /></label>
          </>
        )}
        <button type="button" className="btn-secondary min-h-[38px]" disabled={pending || !dirty || Boolean(badTimes)} onClick={save} data-settling-attend-save>{pending ? "Saving…" : "Save"}</button>
        {badTimes && <span className="text-xs text-charcoal" role="alert">Left needs to be after arrived.</span>}
        {msg && <span role={msg.error ? "alert" : "status"} className={cn("text-xs", msg.error ? "text-charcoal" : "text-charcoal/70")} data-settling-attend-msg>{msg.text}</span>}
      </div>
    </li>
  );
}
