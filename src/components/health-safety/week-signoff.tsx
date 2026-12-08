"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { signOffWeek, undoWeekSignOff } from "@/lib/actions/health-safety";
import { longDay, nzStamp } from "@/lib/health-safety/dates";
import type { WeeklyChartData } from "@/lib/data/health-safety";
import { SetupNote, Tag } from "./hs-ui";

/** The Friday weekly sign-off for one room's week. Independent of the five
 * daily sign-offs: neither one completes the other. */
export function WeekSignoff({ data }: { data: WeeklyChartData }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [staffId, setStaffId] = useState("");
  const [notes, setNotes] = useState("");
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const daysSigned = data.days.filter((d) => d.state === "signed_off").length;
  const open = data.today >= data.friday;

  function submit() {
    setMessage(null);
    startTransition(async () => {
      const r = await signOffWeek(data.checkId, { staffId, notes: notes || null });
      if (!r.success) {
        setMessage({ error: true, text: r.error });
        return;
      }
      setMessage({ error: false, text: "Week signed off. Daily checks are unchanged." });
      router.refresh();
    });
  }

  function undo() {
    setMessage(null);
    startTransition(async () => {
      const r = await undoWeekSignOff(data.checkId);
      if (!r.success) {
        setMessage({ error: true, text: r.error });
        return;
      }
      setMessage({ error: false, text: "Weekly sign-off removed." });
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-charcoal/70">
        {daysSigned} of 5 daily checks signed off this week. The weekly sign-off is a separate step — it doesn&apos;t sign off any day, and signing off every day
        doesn&apos;t sign off the week.
      </p>
      {!data.schemaReady ? (
        <SetupNote>The weekly sign-off will be available once database update 0070 has been run.</SetupNote>
      ) : data.signoff.signedOff ? (
        <div className="flex flex-wrap items-center gap-2">
          <Tag tone="ready">Week signed off</Tag>
          <span className="text-sm text-charcoal">
            {data.signoff.byName ?? "Staff member not recorded"}
            {data.signoff.at ? ` · ${nzStamp(data.signoff.at)}` : ""}
          </span>
          {data.signoff.notes && <p className="w-full whitespace-pre-wrap text-sm text-charcoal/80">{data.signoff.notes}</p>}
          <button type="button" className="btn-ghost min-h-[40px]" disabled={pending} onClick={undo}>
            Remove weekly sign-off
          </button>
        </div>
      ) : !open ? (
        <p className="text-sm text-charcoal">
          <Tag>Not signed off</Tag> Opens on {longDay(data.friday, data.today)}.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="week-staff">
                Signed off by
              </label>
              <select id="week-staff" className="input" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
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
              <label className="label" htmlFor="week-notes">
                Notes (optional)
              </label>
              <input id="week-notes" className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>
          <button type="button" className="btn-primary min-h-[44px] self-start" disabled={pending} onClick={submit}>
            {pending ? "Saving…" : "Sign off the week"}
          </button>
        </div>
      )}
      {message && (
        <p role={message.error ? "alert" : "status"} className={message.error ? "text-sm text-status-action" : "text-sm text-charcoal"}>
          {message.text}
        </p>
      )}
    </div>
  );
}
