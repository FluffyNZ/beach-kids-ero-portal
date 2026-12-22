"use client";

import { useState } from "react";
import { saveCheckin } from "@/lib/actions/growth";
import type { CheckinView, GrowthPerson } from "@/lib/data/growth";
import { firstName } from "@/lib/growth/constants";

const key = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(16).padStart(8, "0")}-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, "0")}`);

/** Plan, move, complete or cancel a check-in with the staff member. Kept
 * short on purpose: the purpose line shows on both people's screens, so
 * sensitive detail belongs in the conversation, not here. */
export function CheckinForm({
  staffId,
  staffName,
  cycleId,
  me,
  people,
  existing,
  today,
  entryId,
  mentoring = false,
  onDone,
}: {
  staffId: string;
  staffName: string;
  cycleId: string;
  me: string;
  people: GrowthPerson[];
  existing: CheckinView | null;
  today: string;
  entryId?: string | null;
  mentoring?: boolean;
  onDone: () => void;
}) {
  const [date, setDate] = useState(existing?.scheduledOn ?? "");
  const [time, setTime] = useState(existing?.scheduledTime?.slice(0, 5) ?? "");
  const [purpose, setPurpose] = useState(existing?.purpose ?? "");
  const [nextStep, setNextStep] = useState(existing?.nextStep ?? "");
  const [owner, setOwner] = useState(existing?.nextStepOwner ?? "teacher");
  const [due, setDue] = useState(existing?.nextStepDue ?? "");
  const [status, setStatus] = useState<"proposed" | "agreed">(existing?.status === "proposed" ? "proposed" : "agreed");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clientKey] = useState(key);
  const mine = people.find((p) => p.profileId === me);
  const assigned = Boolean(mine && mine.capabilities.length);

  async function submit(next?: "completed" | "cancelled") {
    setError(null);
    if (!date) return setError("Choose a date for the check-in.");
    setBusy(true);
    const res = await saveCheckin({
      id: existing?.id ?? null,
      clientKey,
      staffId,
      cycleId,
      withProfileId: existing?.withProfileId ?? me,
      // A mentor (not also a coach) records Tōmua mentoring meetings.
      kind: existing?.kind ?? (mentoring || (mine?.capabilities.includes("mentor") && !mine.capabilities.includes("coach")) ? "mentoring" : "checkin"),
      scheduledOn: date,
      scheduledTime: time || null,
      purpose,
      nextStep,
      nextStepOwner: nextStep ? owner : null,
      nextStepDue: nextStep && due ? due : null,
      status: next ?? status,
      entryId: entryId ?? existing?.entryId ?? null,
      expectedVersion: existing?.version ?? null,
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onDone();
  }

  if (!assigned && !existing) return <p className="text-sm text-charcoal/70">Only someone assigned to {firstName(staffName)} can plan check-ins with them.</p>;

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      data-checkin-form
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-charcoal">Date</span>
          <input type="date" className="input min-h-[44px]" min={existing ? undefined : today} value={date} onChange={(e) => setDate(e.target.value)} data-checkin-date />
        </label>
        <label className="block">
          <span className="mb-1.5 flex justify-between text-sm font-semibold text-charcoal">Time<span className="font-normal text-charcoal/55">Optional</span></span>
          <input type="time" className="input min-h-[44px]" value={time} onChange={(e) => setTime(e.target.value)} data-checkin-time />
        </label>
      </div>
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold text-charcoal">What it&apos;s for</span>
        <input className="input min-h-[44px]" maxLength={500} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Review the water play observation" data-checkin-purpose />
        <span className="mt-1 block text-xs text-charcoal/60">Both of you see this line. Keep anything sensitive for the conversation.</span>
      </label>
      <fieldset className="rounded-2xl border border-charcoal/10 p-4">
        <legend className="px-1 text-sm font-semibold text-charcoal">Next step <span className="font-normal text-charcoal/55">Optional</span></legend>
        <textarea className="input min-h-[72px]" maxLength={1000} value={nextStep} onChange={(e) => setNextStep(e.target.value)} placeholder="Notice who gets a turn to respond" data-checkin-next />
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-sm text-charcoal">Who</span>
            <select className="input min-h-[44px]" value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="teacher">{firstName(staffName)}</option>
              <option value="lead">Me</option>
              <option value="both">Both of us</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm text-charcoal">By</span>
            <input type="date" className="input min-h-[44px]" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
        </div>
      </fieldset>
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="sr-only">Agreed or proposed</legend>
        <label className="flex min-h-[40px] items-center gap-2"><input type="radio" className="accent-lilac-700" checked={status === "agreed"} onChange={() => setStatus("agreed")} />Agreed</label>
        <label className="flex min-h-[40px] items-center gap-2"><input type="radio" className="accent-lilac-700" checked={status === "proposed"} onChange={() => setStatus("proposed")} />Proposed</label>
      </fieldset>
      {error && <p role="alert" className="rounded-xl bg-status-actionBg px-4 py-3 text-sm text-charcoal" data-checkin-error>{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {existing && (
          <>
            <button type="button" className="btn-ghost mr-auto min-h-[44px]" disabled={busy} onClick={() => void submit("cancelled")} data-checkin-cancel>Cancel check-in</button>
            <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => void submit("completed")} data-checkin-complete>Mark as done</button>
          </>
        )}
        <button type="submit" className="btn-primary min-h-[44px]" disabled={busy} data-checkin-save>{busy ? "Saving…" : existing ? "Save changes" : "Plan check-in"}</button>
      </div>
      <p className="text-xs text-charcoal/60">Shown on Calendar and in My growth for the two of you only. No email is sent.</p>
    </form>
  );
}
