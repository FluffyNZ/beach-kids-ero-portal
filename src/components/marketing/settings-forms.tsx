"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SaveStatus, useSaveState } from "@/components/ui/save-status";
import { saveMarketingSettings } from "@/lib/actions/marketing";
import type { MarketingSettings } from "@/lib/types";

/** The posting goal: posts per month (default one), with optional weekly tracking. */
export function GoalForm({ settings }: { settings: MarketingSettings }) {
  const router = useRouter();
  const save = useSaveState();
  const [monthly, setMonthly] = useState(String(settings.monthlyGoal));
  const [weeklyOn, setWeeklyOn] = useState(settings.weeklyGoalEnabled);
  const [weekly, setWeekly] = useState(settings.weeklyGoal ? String(settings.weeklyGoal) : "1");

  return (
    <form
      className="flex flex-col gap-4 px-5 pb-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await save.run(async () => {
          const res = await saveMarketingSettings({
            monthly_goal: Number(monthly),
            weekly_goal_enabled: weeklyOn,
            weekly_goal: weeklyOn ? Number(weekly) : null,
          });
          if (!res.ok) throw new Error(res.error);
        });
        if (ok) router.refresh();
      }}
    >
      <div className="max-w-[12rem]">
        <label htmlFor="goal-month" className="mb-1.5 block text-sm font-medium text-charcoal">
          Posts per month
        </label>
        <input id="goal-month" type="number" min={1} max={60} className="input" value={monthly} onChange={(e) => { setMonthly(e.target.value); save.markDirty(); }} />
      </div>
      <label className="flex items-center gap-2 text-sm text-charcoal">
        <input type="checkbox" className="h-4 w-4 accent-charcoal" checked={weeklyOn} onChange={(e) => { setWeeklyOn(e.target.checked); save.markDirty(); }} />
        Also track a weekly goal
      </label>
      {weeklyOn && (
        <div className="max-w-[12rem]">
          <label htmlFor="goal-week" className="mb-1.5 block text-sm font-medium text-charcoal">
            Posts per week
          </label>
          <input id="goal-week" type="number" min={1} max={14} className="input" value={weekly} onChange={(e) => { setWeekly(e.target.value); save.markDirty(); }} />
        </div>
      )}
      {save.error && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
          {save.error}
        </p>
      )}
      <div className="flex items-center gap-3">
        <button type="submit" className="btn-primary" disabled={save.state === "saving"}>
          Save goal
        </button>
        <SaveStatus state={save.state} />
      </div>
    </form>
  );
}

/** Confirmed centre dates that ideas and the planner may use. Left blank
 * until someone enters the real dates — nothing is guessed. */
export function CentreDatesForm({ settings }: { settings: MarketingSettings }) {
  const router = useRouter();
  const save = useSaveState();
  const [lastDay, setLastDay] = useState(settings.christmasClosureStart ?? "");
  const [reopen, setReopen] = useState(settings.christmasReopeningDate ?? "");

  return (
    <form
      className="flex flex-col gap-4 px-5 pb-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await save.run(async () => {
          const res = await saveMarketingSettings({ christmas_closure_start: lastDay || null, christmas_reopening_date: reopen || null });
          if (!res.ok) throw new Error(res.error);
        });
        if (ok) router.refresh();
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="xmas-last" className="mb-1.5 block text-sm font-medium text-charcoal">
            Last day open
          </label>
          <input id="xmas-last" type="date" className="input" value={lastDay} onChange={(e) => { setLastDay(e.target.value); save.markDirty(); }} />
        </div>
        <div>
          <label htmlFor="xmas-reopen" className="mb-1.5 block text-sm font-medium text-charcoal">
            First day back
          </label>
          <input id="xmas-reopen" type="date" className="input" value={reopen} onChange={(e) => { setReopen(e.target.value); save.markDirty(); }} />
        </div>
      </div>
      <p className="text-sm text-charcoal/70">Once both dates are saved, the closure and reopening posts appear in Ideas with these dates filled in.</p>
      {save.error && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
          {save.error}
        </p>
      )}
      <div className="flex items-center gap-3">
        <button type="submit" className="btn-primary" disabled={save.state === "saving"}>
          Save dates
        </button>
        <SaveStatus state={save.state} />
      </div>
    </form>
  );
}
