"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { useUnsavedChanges } from "@/components/checklist/unsaved-guard";
import { saveCentreClosure, saveCentreHours, saveFeeDefaults, updateMyName, type SettingsResult } from "@/lib/actions/settings";
import type { FeeSettings } from "@/lib/types";
import type { CentreHours } from "@/lib/staff-availability";

type Feedback = { tone: "ready" | "error"; text: string } | null;

/** Save changes / Discard for one section, with that section's own feedback. */
function SaveRow({
  dirty,
  pending,
  feedback,
  onDiscard,
  saveLabel = "Save changes",
}: {
  dirty: boolean;
  pending: boolean;
  feedback: Feedback;
  onDiscard: () => void;
  saveLabel?: string;
}) {
  return (
    <div className="flex flex-col gap-3 border-t border-charcoal/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
      <p aria-live="polite" className="flex min-h-[1.25rem] items-center gap-1.5 text-sm">
        {dirty && !pending && !feedback && (
          <>
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-status-attention" />
            <span className="text-charcoal">Unsaved changes</span>
          </>
        )}
        {pending && <span className="text-charcoal">Saving…</span>}
        {!pending && feedback && (
          <span role={feedback.tone === "error" ? "alert" : "status"} className={cn("text-charcoal", feedback.tone === "error" && "font-medium text-status-action")}>
            {feedback.text}
          </span>
        )}
      </p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        {dirty && (
          <button type="button" className="btn-ghost min-h-[44px]" onClick={onDiscard} disabled={pending}>
            Discard
          </button>
        )}
        <button type="submit" className="btn-primary min-h-[44px]" disabled={pending || !dirty}>
          {pending ? "Saving…" : saveLabel}
        </button>
      </div>
    </div>
  );
}

function useSection() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<Feedback>(null);
  function save(task: () => Promise<SettingsResult>, success: string, after: () => void) {
    setFeedback(null);
    startTransition(async () => {
      const result = await task();
      if (!result.ok) {
        setFeedback({ tone: "error", text: `Not saved. ${result.error}` });
        return;
      }
      after();
      setFeedback({ tone: "ready", text: success });
      router.refresh();
    });
  }
  return { pending, feedback, setFeedback, save };
}

// ---------------------------------------------------------------------------
// My account — your name
// ---------------------------------------------------------------------------

export function MyNameForm({ name }: { name: string }) {
  const [saved, setSaved] = useState(name);
  const [value, setValue] = useState(name);
  const { pending, feedback, setFeedback, save } = useSection();
  const dirty = value.trim() !== saved.trim();
  useUnsavedChanges("settings-me", "Your name", dirty);

  return (
    <form
      aria-label="Your details"
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const next = value.replace(/\s+/g, " ").trim();
        save(() => updateMyName(next), "Saved. Your name is updated for your account only.", () => {
          setSaved(next);
          setValue(next);
        });
      }}
    >
      <div className="max-w-md">
        <label className="label" htmlFor="my-name">
          Your name
        </label>
        <input
          id="my-name"
          className="input"
          autoComplete="name"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setFeedback(null);
          }}
        />
        <p className="mt-1 text-xs text-charcoal/70">Shown in the menu and on records you approve or add.</p>
      </div>
      <SaveRow dirty={dirty} pending={pending} feedback={feedback} onDiscard={() => { setValue(saved); setFeedback(null); }} />
    </form>
  );
}

// ---------------------------------------------------------------------------
// Centre details — Christmas closure
// ---------------------------------------------------------------------------

export function CentreClosureForm({ lastDayOpen, reopening }: { lastDayOpen: string | null; reopening: string | null }) {
  const [saved, setSaved] = useState({ start: lastDayOpen ?? "", reopen: reopening ?? "" });
  const [start, setStart] = useState(saved.start);
  const [reopen, setReopen] = useState(saved.reopen);
  const { pending, feedback, setFeedback, save } = useSection();
  const dirty = start !== saved.start || reopen !== saved.reopen;
  useUnsavedChanges("settings-centre", "Christmas closure dates", dirty);

  return (
    <form
      aria-label="Christmas closure"
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save(
          () => saveCentreClosure({ lastDayOpen: start || null, reopening: reopen || null }),
          start ? "Saved. The Calendar and Marketing now use these dates." : "Saved. The closure dates have been cleared.",
          () => setSaved({ start, reopen })
        );
      }}
    >
      <div className="grid max-w-md grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="closure-start">
            Last day open
          </label>
          <input id="closure-start" type="date" className="input" value={start} onChange={(e) => { setStart(e.target.value); setFeedback(null); }} />
        </div>
        <div>
          <label className="label" htmlFor="closure-reopen">
            Reopening date
          </label>
          <input id="closure-reopen" type="date" className="input" value={reopen} min={start || undefined} onChange={(e) => { setReopen(e.target.value); setFeedback(null); }} />
        </div>
      </div>
      {(start || reopen) && (
        <button
          type="button"
          className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline"
          onClick={() => {
            setStart("");
            setReopen("");
            setFeedback(null);
          }}
        >
          Clear both dates
        </button>
      )}
      <SaveRow dirty={dirty} pending={pending} feedback={feedback} onDiscard={() => { setStart(saved.start); setReopen(saved.reopen); setFeedback(null); }} />
    </form>
  );
}

// ---------------------------------------------------------------------------
// Centre details — usual opening hours (opening and closing duties)
// ---------------------------------------------------------------------------

const HOURS_DAYS = [
  { key: "mon", label: "Monday" },
  { key: "tue", label: "Tuesday" },
  { key: "wed", label: "Wednesday" },
  { key: "thu", label: "Thursday" },
  { key: "fri", label: "Friday" },
] as const;
type HoursDay = (typeof HOURS_DAYS)[number]["key"];
type HoursValue = Record<HoursDay, { opens: string; closes: string }>;

export function CentreHoursForm({ hours }: { hours: CentreHours }) {
  const initial = Object.fromEntries(
    HOURS_DAYS.map((d) => [d.key, { opens: hours.byDay?.[d.key]?.opens ?? hours.opens ?? "", closes: hours.byDay?.[d.key]?.closes ?? hours.closes ?? "" }])
  ) as HoursValue;
  const [saved, setSaved] = useState(initial);
  const [v, setV] = useState(initial);
  const { pending, feedback, setFeedback, save } = useSection();
  const dirty = HOURS_DAYS.some((d) => v[d.key].opens !== saved[d.key].opens || v[d.key].closes !== saved[d.key].closes);
  useUnsavedChanges("settings-hours", "Usual opening hours", dirty);
  const set = (day: HoursDay, edge: "opens" | "closes", value: string) => {
    setV((x) => ({ ...x, [day]: { ...x[day], [edge]: value } }));
    setFeedback(null);
  };
  const anySet = HOURS_DAYS.some((d) => v[d.key].opens || v[d.key].closes);

  return (
    <form
      aria-label="Usual opening hours"
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const days = Object.fromEntries(HOURS_DAYS.map((d) => [d.key, { opens: v[d.key].opens || null, closes: v[d.key].closes || null }])) as Record<HoursDay, { opens: string | null; closes: string | null }>;
        save(
          () => saveCentreHours({ days }),
          anySet ? "Saved. The Roster uses these for opening and closing duties." : "Saved. The opening hours have been cleared.",
          () => setSaved(v)
        );
      }}
    >
      <div className="flex max-w-md flex-col gap-2" role="group" aria-label="Hours for each day">
        <div className="grid grid-cols-[6.5rem_1fr_1fr] gap-2 text-xs font-medium text-charcoal/70">
          <span>Day</span>
          <span>Opens</span>
          <span>Closes</span>
        </div>
        {HOURS_DAYS.map((d) => (
          <div key={d.key} className="grid grid-cols-[6.5rem_1fr_1fr] items-center gap-2" data-hours-day={d.key}>
            <span className="text-sm font-medium text-charcoal">{d.label}</span>
            <input aria-label={`${d.label} opens`} type="time" className="input" value={v[d.key].opens} onChange={(e) => set(d.key, "opens", e.target.value)} />
            <input aria-label={`${d.label} closes`} type="time" className="input" value={v[d.key].closes} onChange={(e) => set(d.key, "closes", e.target.value)} />
          </div>
        ))}
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            className="btn-ghost px-3 py-1.5 text-sm"
            disabled={!v.mon.opens || !v.mon.closes}
            onClick={() => {
              setV((x) => Object.fromEntries(HOURS_DAYS.map((d) => [d.key, { ...x.mon }])) as HoursValue);
              setFeedback(null);
            }}
          >
            Copy Monday to every day
          </button>
          {anySet && (
            <button
              type="button"
              className="btn-ghost px-3 py-1.5 text-sm"
              onClick={() => {
                setV(Object.fromEntries(HOURS_DAYS.map((d) => [d.key, { opens: "", closes: "" }])) as HoursValue);
                setFeedback(null);
              }}
            >
              Clear all
            </button>
          )}
        </div>
      </div>
      <SaveRow dirty={dirty} pending={pending} feedback={feedback} onDiscard={() => { setV(saved); setFeedback(null); }} />
    </form>
  );
}

// ---------------------------------------------------------------------------
// Fees & billing — fee defaults
// ---------------------------------------------------------------------------

function asText(n: number): string {
  return String(Math.round(n * 10000) / 10000);
}

export function FeeDefaultsForm({ settings }: { settings: FeeSettings }) {
  const initial = {
    rate: settings.standard_hourly_rate.toFixed(2),
    discount: asText(settings.sibling_discount_percent * 100),
    daily: asText(settings.ece_daily_max_hours),
    weekly: asText(settings.ece_weekly_max_hours),
  };
  const [saved, setSaved] = useState(initial);
  const [v, setV] = useState(initial);
  const { pending, feedback, setFeedback, save } = useSection();
  const dirty = (Object.keys(v) as Array<keyof typeof v>).some((k) => v[k].trim() !== saved[k]);
  useUnsavedChanges("settings-fees", "Fee settings", dirty);

  const field = (key: keyof typeof v, id: string, label: string, opts: { step: string; prefix?: string; suffix?: string; help?: string }) => (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        {opts.prefix && <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-charcoal/60">{opts.prefix}</span>}
        <input
          id={id}
          type="number"
          inputMode="decimal"
          step={opts.step}
          min="0"
          className={cn("input", opts.prefix && "pl-7", opts.suffix && "pr-14")}
          value={v[key]}
          onChange={(e) => {
            setV({ ...v, [key]: e.target.value });
            setFeedback(null);
          }}
        />
        {opts.suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-charcoal/60">{opts.suffix}</span>}
      </div>
      {opts.help && <p className="mt-1 text-xs text-charcoal/70">{opts.help}</p>}
    </div>
  );

  return (
    <form
      aria-label="Fee settings"
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const num = (s: string) => (s.trim() === "" ? NaN : Number(s));
        save(
          () =>
            saveFeeDefaults({
              standardHourlyRate: num(v.rate),
              siblingDiscountPercent: num(v.discount),
              eceDailyMaxHours: num(v.daily),
              eceWeeklyMaxHours: num(v.weekly),
            }),
          "Saved. Fees now use these settings. Invoices already created keep their amounts.",
          () => {
            const clean = { rate: num(v.rate).toFixed(2), discount: asText(num(v.discount)), daily: asText(num(v.daily)), weekly: asText(num(v.weekly)) };
            setSaved(clean);
            setV(clean);
          }
        );
      }}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {field("rate", "fee-rate", "Standard hourly rate", { step: "0.01", prefix: "$", help: "Used unless a child has their own rate." })}
        {field("discount", "fee-discount", "Sibling discount", { step: "0.5", suffix: "%", help: "Taken off when one bill payer has more than one child enrolled." })}
        {field("daily", "fee-daily", "20 Hours ECE daily cap", { step: "0.5", suffix: "hours", help: "Free hours for eligible children, per day." })}
        {field("weekly", "fee-weekly", "20 Hours ECE weekly cap", { step: "0.5", suffix: "hours", help: "Free hours for eligible children, per week." })}
      </div>
      <SaveRow dirty={dirty} pending={pending} feedback={feedback} onDiscard={() => { setV(saved); setFeedback(null); }} />
    </form>
  );
}
