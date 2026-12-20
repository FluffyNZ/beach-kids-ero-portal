"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createStaffGrowthCycle,
  updateStaffGrowthCycle,
  deleteStaffGrowthCycle,
  addStaffGrowthGoal,
  toggleStaffGrowthGoal,
  deleteStaffGrowthGoal,
} from "@/lib/actions/staff";
import { StatusPill } from "@/components/ui/status-pill";
import { CalendarIcon, ChevronRightIcon, DocumentIcon, EditIcon, PlusIcon, TrashIcon } from "@/components/icons";
import { formatDate } from "@/lib/utils";
import { cn } from "@/lib/utils";
import type { StaffGrowthCycle } from "@/lib/types";

// Staff profile → More → Professional growth (redesign stage 5). The same
// actions as before (start, close or reopen, delete a cycle; add, tick and
// remove goals; review date; reflections), laid out as the concept: the
// current cycle with its goals, and beside it the next review, reflections
// and earlier cycles.

const card = "rounded-[1.25rem] border border-charcoal/10 bg-white";

function longDay(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString("en-NZ", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

function GoalRow({ staffId, goal }: { staffId: string; goal: StaffGrowthCycle["goals"][number] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <li className="group flex items-start justify-between gap-2 py-3" data-goal={goal.id}>
      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          className="mt-0.5 h-5 w-5 shrink-0 rounded border-charcoal/30 accent-lilac-700"
          checked={goal.is_complete}
          disabled={pending}
          onChange={(e) =>
            startTransition(async () => {
              await toggleStaffGrowthGoal(staffId, goal.id, e.target.checked);
              router.refresh();
            })
          }
          data-goal-toggle
        />
        <span className={cn("text-[0.95rem] font-medium", goal.is_complete ? "text-charcoal/60 line-through" : "text-charcoal")}>{goal.description}</span>
      </label>
      <button
        type="button"
        disabled={pending}
        className="shrink-0 rounded-lg p-1.5 text-charcoal/30 hover:bg-status-actionBg hover:text-status-action focus-visible:text-status-action"
        aria-label={`Remove goal: ${goal.description}`}
        onClick={() =>
          startTransition(async () => {
            await deleteStaffGrowthGoal(staffId, goal.id);
            router.refresh();
          })
        }
      >
        <TrashIcon className="h-4 w-4" />
      </button>
    </li>
  );
}

function useCycleActions(staffId: string, cycle: StaffGrowthCycle) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<unknown>) =>
    startTransition(async () => {
      await fn();
      router.refresh();
    });
  return {
    pending,
    setStatus: (status: "open" | "closed") => run(() => updateStaffGrowthCycle(staffId, cycle.id, { status })),
    remove: () => run(() => deleteStaffGrowthCycle(staffId, cycle.id)),
    save: (fields: { reflections?: string | null; review_date?: string | null }) => run(() => updateStaffGrowthCycle(staffId, cycle.id, fields)),
    addGoal: (text: string) => run(() => addStaffGrowthGoal(staffId, cycle.id, text)),
  };
}

/** Delete with a second click to be sure (a cycle can hold goals and reflections someone cares about). */
function DeleteCycle({ onDelete, pending }: { onDelete: () => void; pending: boolean }) {
  const [confirming, setConfirming] = useState(false);
  return confirming ? (
    <span className="flex items-center gap-2 text-sm">
      <span className="text-charcoal/70">Delete this cycle?</span>
      <button type="button" disabled={pending} className="btn-danger px-3 py-1.5 text-sm" onClick={onDelete}>
        {pending ? "Deleting…" : "Delete"}
      </button>
      <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setConfirming(false)}>
        Cancel
      </button>
    </span>
  ) : (
    <button type="button" className="rounded-lg p-2 text-charcoal/40 hover:bg-status-actionBg hover:text-status-action" aria-label="Delete cycle" onClick={() => setConfirming(true)}>
      <TrashIcon className="h-4 w-4" />
    </button>
  );
}

function CycleCard({ staffId, cycle }: { staffId: string; cycle: StaffGrowthCycle }) {
  const a = useCycleActions(staffId, cycle);
  const [newGoal, setNewGoal] = useState("");
  const done = cycle.goals.filter((g) => g.is_complete).length;
  return (
    <section className={card} data-cycle={cycle.id}>
      <div className="flex items-start justify-between gap-3 px-5 pb-2 pt-5 sm:px-6">
        <h2 className="text-lg font-semibold text-charcoal">{cycle.title}</h2>
        <StatusPill tone={cycle.status === "open" ? "ready" : "neutral"}>{cycle.status === "open" ? "Open" : "Closed"}</StatusPill>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 sm:px-6">
        <p className="text-sm text-charcoal/70">{cycle.start_date ? `Started ${formatDate(cycle.start_date)}` : "Start date not recorded"}</p>
        {cycle.goals.length > 0 && (
          <p className="text-sm font-semibold text-charcoal" data-goals-done>
            {done} of {cycle.goals.length} goals complete
          </p>
        )}
      </div>
      {cycle.goals.length > 0 && (
        <div className="flex gap-1.5 px-5 pt-3 sm:px-6" aria-hidden="true">
          {cycle.goals.map((g) => (
            <span key={g.id} className={cn("h-1.5 flex-1 rounded-full", g.is_complete ? "bg-lilac-400" : "bg-lilac-100")} />
          ))}
        </div>
      )}
      <div className="mt-3 border-t border-charcoal/10 px-5 sm:px-6">
        {cycle.goals.length === 0 ? (
          <p className="py-4 text-sm text-charcoal/70">No goals recorded yet.</p>
        ) : (
          <ul className="divide-y divide-charcoal/10">
            {cycle.goals.map((g) => (
              <GoalRow key={g.id} staffId={staffId} goal={g} />
            ))}
          </ul>
        )}
        <form
          className="flex gap-2 border-t border-charcoal/10 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newGoal.trim()) return;
            a.addGoal(newGoal);
            setNewGoal("");
          }}
        >
          <label className="sr-only" htmlFor={`goal-${cycle.id}`}>
            Add a goal
          </label>
          <input id={`goal-${cycle.id}`} className="input" placeholder="Add a goal…" value={newGoal} onChange={(e) => setNewGoal(e.target.value)} data-goal-new />
          <button type="submit" disabled={a.pending || !newGoal.trim()} className="btn-secondary shrink-0">
            <PlusIcon className="h-4 w-4" />
            Add
          </button>
        </form>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-charcoal/10 px-5 py-3.5 sm:px-6">
        <button type="button" disabled={a.pending} className="btn-secondary min-h-[40px] px-3.5 text-sm" onClick={() => a.setStatus(cycle.status === "open" ? "closed" : "open")} data-cycle-status>
          {cycle.status === "open" ? "Close cycle" : "Reopen cycle"}
        </button>
        <DeleteCycle onDelete={a.remove} pending={a.pending} />
      </div>
    </section>
  );
}

function ReviewCard({ staffId, cycle }: { staffId: string; cycle: StaffGrowthCycle }) {
  const a = useCycleActions(staffId, cycle);
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(cycle.review_date ?? "");
  return (
    <section className={card} data-review>
      <div className="flex items-center justify-between gap-3 px-5 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-lilac-50 text-lilac-700">
            <CalendarIcon className="h-5 w-5" />
          </span>
          <div>
            <p className="font-semibold text-charcoal">Next review</p>
            <p className="text-sm text-charcoal/70">{cycle.review_date ? longDay(cycle.review_date) : "No date set"}</p>
          </div>
        </div>
        {!editing && (
          <button type="button" className="btn-secondary min-h-[40px] shrink-0 px-3 text-sm" onClick={() => setEditing(true)} data-review-edit>
            {cycle.review_date ? "Edit date" : "Set date"}
          </button>
        )}
      </div>
      {editing && (
        <form
          className="flex flex-wrap items-end gap-2 border-t border-charcoal/10 px-5 py-4 sm:px-6"
          onSubmit={(e) => {
            e.preventDefault();
            a.save({ review_date: date || null });
            setEditing(false);
          }}
        >
          <label className="flex-1">
            <span className="mb-1.5 block text-sm font-medium text-charcoal">Review date</span>
            <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} data-review-date />
          </label>
          <button type="button" className="btn-ghost" onClick={() => { setDate(cycle.review_date ?? ""); setEditing(false); }}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={a.pending}>
            Save
          </button>
        </form>
      )}
    </section>
  );
}

function ReflectionsCard({ staffId, cycle }: { staffId: string; cycle: StaffGrowthCycle }) {
  const a = useCycleActions(staffId, cycle);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(cycle.reflections ?? "");
  return (
    <section className={card} data-reflections>
      <h2 className="px-5 pb-2 pt-5 text-lg font-semibold text-charcoal sm:px-6">Reflections</h2>
      {editing ? (
        <form
          className="flex flex-col gap-3 px-5 pb-5 sm:px-6"
          onSubmit={(e) => {
            e.preventDefault();
            a.save({ reflections: text.trim() || null });
            setEditing(false);
          }}
        >
          <textarea className="input min-h-[120px]" placeholder="How this cycle is going, what's been reflected on, evidence to follow up on…" value={text} onChange={(e) => setText(e.target.value)} data-reflections-text />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => { setText(cycle.reflections ?? ""); setEditing(false); }}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={a.pending}>
              Save
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className={cn("whitespace-pre-line px-5 pb-4 text-[0.95rem] sm:px-6", cycle.reflections ? "text-charcoal/80" : "text-charcoal/60")}>
            {cycle.reflections || "No reflections recorded yet."}
          </p>
          <div className="flex items-center justify-between border-t border-charcoal/10 px-5 py-3.5 sm:px-6">
            <span className="text-sm text-charcoal/60">{cycle.updated_at ? formatDate(cycle.updated_at.slice(0, 10)) : ""}</span>
            <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-lilac-700 hover:underline max-sm:min-h-[44px]" onClick={() => setEditing(true)} data-reflections-edit>
              <EditIcon className="h-4 w-4" />
              {cycle.reflections ? "Edit reflection" : "Add a reflection"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function PreviousCycles({ staffId, cycles }: { staffId: string; cycles: StaffGrowthCycle[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (cycles.length === 0) return null;
  return (
    <section className={card} data-previous-cycles>
      <div className="flex items-center gap-3.5 px-5 py-4 sm:px-6">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-charcoal/[0.05] text-charcoal/80">
          <DocumentIcon className="h-5 w-5" />
        </span>
        <div>
          <p className="font-semibold text-charcoal">Previous cycles</p>
          <p className="text-sm text-charcoal/70">{cycles.length === 1 ? "1 cycle" : `${cycles.length} cycles`}</p>
        </div>
      </div>
      <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
        {cycles.map((c) => (
          <li key={c.id}>
            <button type="button" className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left hover:bg-charcoal/[0.02] sm:px-6" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)} data-previous={c.id}>
              <span>
                <span className="block font-medium text-charcoal">{c.title}</span>
                <span className="block text-sm text-charcoal/70">
                  {c.status === "open" ? "Open" : "Closed"} · {c.goals.filter((g) => g.is_complete).length} of {c.goals.length} goals
                </span>
              </span>
              <ChevronRightIcon className={cn("h-4 w-4 text-charcoal/50 transition-transform", open === c.id && "rotate-90")} />
            </button>
            {open === c.id && (
              <div className="bg-canvas/40 px-3 pb-3 sm:px-4">
                <CycleCard staffId={staffId} cycle={c} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function StaffGrowthPanel({ staffId, cycles }: { staffId: string; cycles: StaffGrowthCycle[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [newTitle, setNewTitle] = useState("");
  const [showNewForm, setShowNewForm] = useState(cycles.length === 0);
  // The current cycle: the newest open one, otherwise the newest of any.
  const current = cycles.find((c) => c.status === "open") ?? cycles[0] ?? null;
  // "Start a new cycle" sits beside the Growth | Notes switch and asks for the form by event.
  useEffect(() => {
    const on = () => setShowNewForm(true);
    window.addEventListener("staff-growth-new", on);
    return () => window.removeEventListener("staff-growth-new", on);
  }, []);
  const others = cycles.filter((c) => c !== current);

  const newForm = (
    <form
      className={`${card} flex flex-col gap-3 px-5 py-5 sm:px-6`}
      onSubmit={(e) => {
        e.preventDefault();
        if (!newTitle.trim()) return;
        startTransition(async () => {
          const result = await createStaffGrowthCycle(staffId, { title: newTitle });
          if (result.success) {
            setNewTitle("");
            setShowNewForm(false);
            router.refresh();
          }
        });
      }}
      data-new-cycle
    >
      <h2 className="text-lg font-semibold text-charcoal">Start a growth cycle</h2>
      <label className="sr-only" htmlFor="new-cycle-title">
        Cycle name
      </label>
      <input id="new-cycle-title" className="input" placeholder="e.g. 2027 growth cycle" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} autoFocus />
      <div className="flex justify-end gap-2">
        {cycles.length > 0 && (
          <button type="button" className="btn-ghost" onClick={() => setShowNewForm(false)}>
            Cancel
          </button>
        )}
        <button type="submit" disabled={pending || !newTitle.trim()} className="btn-primary">
          {pending ? "Starting…" : "Start cycle"}
        </button>
      </div>
    </form>
  );

  return (
    <div className="flex flex-col gap-5" data-growth>
      {showNewForm && newForm}
      {current && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <CycleCard staffId={staffId} cycle={current} />
          <div className="flex flex-col gap-5">
            <ReviewCard key={`r-${current.id}-${current.review_date}`} staffId={staffId} cycle={current} />
            <ReflectionsCard key={`f-${current.id}-${current.updated_at}`} staffId={staffId} cycle={current} />
            <PreviousCycles staffId={staffId} cycles={others} />
          </div>
        </div>
      )}
    </div>
  );
}

export function StartCycleButton() {
  return (
    <button type="button" className="btn-secondary min-h-[44px]" onClick={() => window.dispatchEvent(new Event("staff-growth-new"))} data-start-cycle>
      <PlusIcon className="h-4 w-4" />
      Start a new cycle
    </button>
  );
}
