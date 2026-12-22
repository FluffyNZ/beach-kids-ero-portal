"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createStaffGrowthCycle,
  updateStaffGrowthCycle,
  deleteStaffGrowthCycle,
  addStaffGrowthGoal,
  toggleStaffGrowthGoal,
  deleteStaffGrowthGoal,
} from "@/lib/actions/staff";
import { setAgreedFocus } from "@/lib/actions/growth";
import { StatusPill } from "@/components/ui/status-pill";
import { Drawer } from "@/components/ui/drawer";
import { LinkMenu } from "@/components/staff/directory/menu";
import { AwardIcon, BookOpenIcon, CalendarIcon, CapIcon, ChecklistIcon, DocumentIcon, DotsIcon, EditIcon, PeopleIcon, PlusIcon, RecordsFolderIcon, TargetIcon, TrashIcon, ArrowRightIcon } from "@/components/icons";
import { GrowthNotice, NavRow, WorkRow, growthCard } from "@/components/growth/bits";
import { WorkForm, type FormDone } from "@/components/growth/work-form";
import { CheckinForm } from "@/components/growth/checkin-form";
import { firstName, nzDateLong, nzDateShort, nzDayMonth, nzWeekdayLong } from "@/lib/growth/constants";
import { formatDate, cn } from "@/lib/utils";
import type { StaffGrowthCycle } from "@/lib/types";
import type { ProfileGrowth } from "@/lib/data/growth";

// Staff profile → More → Professional growth. One history per staff member:
// the newest open cycle first, with its agreed focus, the work shared with
// the person looking, the next check-in, and the cycle's goals, reflections
// (management notes, unchanged), professional learning, annual review and
// previous cycles. Add work is the primary action.

const ADD_EVENT = "staff-growth-add-work";
const NEW_CYCLE_EVENT = "staff-growth-new";

function GoalRow({ staffId, goal, cycle, canManage }: { staffId: string; goal: StaffGrowthCycle["goals"][number]; cycle: StaffGrowthCycle; canManage: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<unknown>) => startTransition(async () => { await fn(); router.refresh(); });
  return (
    <li className="flex items-start justify-between gap-2 py-3" data-goal={goal.id}>
      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          className="mt-0.5 h-5 w-5 shrink-0 rounded border-charcoal/30 accent-lilac-700"
          checked={goal.is_complete}
          disabled={pending || !canManage || cycle.status !== "open"}
          onChange={(e) => run(() => toggleStaffGrowthGoal(staffId, goal.id, e.target.checked))}
          data-goal-toggle
        />
        <span>
          <span className={cn("text-[0.95rem] font-medium", goal.is_complete ? "text-charcoal/60 line-through" : "text-charcoal")}>{goal.description}</span>
          {goal.is_focus && <span className="ml-2 rounded-full bg-lilac-50 px-2 py-0.5 text-xs font-semibold text-lilac-700">Agreed focus</span>}
        </span>
      </label>
      {canManage && cycle.status === "open" && (
        <span className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={pending}
            className="rounded-lg px-2 py-1 text-xs font-semibold text-lilac-700 hover:bg-lilac-50"
            onClick={() => run(() => setAgreedFocus(staffId, cycle.id, goal.is_focus ? null : goal.id))}
            data-goal-focus={goal.id}
          >
            {goal.is_focus ? "Clear focus" : "Make agreed focus"}
          </button>
          <button type="button" disabled={pending} className="rounded-lg p-1.5 text-charcoal/30 hover:bg-status-actionBg hover:text-status-action" aria-label={`Remove goal: ${goal.description}`} onClick={() => run(() => deleteStaffGrowthGoal(staffId, goal.id))}>
            <TrashIcon className="h-4 w-4" />
          </button>
        </span>
      )}
    </li>
  );
}

function GoalsEditor({ staffId, cycle, canManage }: { staffId: string; cycle: StaffGrowthCycle; canManage: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [newGoal, setNewGoal] = useState("");
  const done = cycle.goals.filter((g) => g.is_complete).length;
  return (
    <div data-goals-editor>
      {cycle.goals.length > 0 && <p className="text-sm font-semibold text-charcoal" data-goals-done>{done} of {cycle.goals.length} goals complete</p>}
      {cycle.goals.length === 0 ? (
        <p className="py-4 text-sm text-charcoal/70">No goals recorded yet.</p>
      ) : (
        <ul className="divide-y divide-charcoal/10">
          {cycle.goals.map((g) => (
            <GoalRow key={g.id} staffId={staffId} goal={g} cycle={cycle} canManage={canManage} />
          ))}
        </ul>
      )}
      {canManage && cycle.status === "open" && (
        <form
          className="flex gap-2 border-t border-charcoal/10 pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newGoal.trim()) return;
            const text = newGoal;
            setNewGoal("");
            startTransition(async () => {
              await addStaffGrowthGoal(staffId, cycle.id, text);
              router.refresh();
            });
          }}
        >
          <label className="sr-only" htmlFor={`goal-${cycle.id}`}>Add a goal</label>
          <input id={`goal-${cycle.id}`} className="input min-h-[44px]" placeholder="Add a goal…" value={newGoal} onChange={(e) => setNewGoal(e.target.value)} data-goal-new />
          <button type="submit" disabled={pending || !newGoal.trim()} className="btn-secondary min-h-[44px] shrink-0">
            <PlusIcon className="h-4 w-4" />
            Add
          </button>
        </form>
      )}
      <p className="mt-3 text-xs text-charcoal/60">Removing a goal never removes work linked to it.</p>
    </div>
  );
}

function ReflectionsEditor({ staffId, cycle, canManage }: { staffId: string; cycle: StaffGrowthCycle; canManage: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(cycle.reflections ?? "");
  return (
    <div data-reflections>
      <p className="mb-3 text-sm text-charcoal/65">Management notes for this cycle. They aren&apos;t shown in the staff member&apos;s own My growth.</p>
      {editing ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            startTransition(async () => {
              await updateStaffGrowthCycle(staffId, cycle.id, { reflections: text.trim() || null });
              setEditing(false);
              router.refresh();
            });
          }}
        >
          <textarea className="input min-h-[160px]" value={text} onChange={(e) => setText(e.target.value)} data-reflections-text />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => { setText(cycle.reflections ?? ""); setEditing(false); }}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={pending}>Save</button>
          </div>
        </form>
      ) : (
        <>
          <p className={cn("whitespace-pre-line text-[0.95rem]", cycle.reflections ? "text-charcoal/80" : "text-charcoal/60")}>{cycle.reflections || "No reflections recorded yet."}</p>
          {canManage && (
            <button type="button" className="mt-3 inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-lilac-700 hover:underline" onClick={() => setEditing(true)} data-reflections-edit>
              <EditIcon className="h-4 w-4" />
              {cycle.reflections ? "Edit reflection" : "Add a reflection"}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function ReviewDateEditor({ staffId, cycle, canManage }: { staffId: string; cycle: StaffGrowthCycle; canManage: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [date, setDate] = useState(cycle.review_date ?? "");
  if (!canManage) return <p className="text-sm text-charcoal/70">Review date: {cycle.review_date ? nzDateLong(cycle.review_date) : "not set"}</p>;
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          await updateStaffGrowthCycle(staffId, cycle.id, { review_date: date || null });
          router.refresh();
        });
      }}
      data-review-form
    >
      <label className="flex-1">
        <span className="mb-1.5 block text-sm font-medium text-charcoal">Review date</span>
        <input type="date" className="input min-h-[44px]" value={date} onChange={(e) => setDate(e.target.value)} data-review-date />
      </label>
      <button type="submit" className="btn-secondary min-h-[44px]" disabled={pending}>Save date</button>
    </form>
  );
}

function CycleActions({ staffId, cycle, onError }: { staffId: string; cycle: StaffGrowthCycle; onError: (e: string) => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-charcoal/10 pt-3">
      <button
        type="button"
        disabled={pending}
        className="btn-secondary min-h-[44px] px-3.5 text-sm"
        onClick={() => startTransition(async () => { await updateStaffGrowthCycle(staffId, cycle.id, { status: cycle.status === "open" ? "closed" : "open" }); router.refresh(); })}
        data-cycle-status
      >
        {cycle.status === "open" ? "Close cycle" : "Reopen cycle"}
      </button>
      {confirming ? (
        <span className="flex items-center gap-2 text-sm">
          <span className="text-charcoal/70">Delete this cycle?</span>
          <button
            type="button"
            disabled={pending}
            className="btn-danger px-3 py-1.5 text-sm"
            onClick={() =>
              startTransition(async () => {
                const r = await deleteStaffGrowthCycle(staffId, cycle.id);
                setConfirming(false);
                if (r && !r.success && r.error) onError(r.error);
                router.refresh();
              })
            }
            data-cycle-delete-confirm
          >
            Delete
          </button>
          <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setConfirming(false)}>Cancel</button>
        </span>
      ) : (
        <button type="button" className="rounded-lg p-2 text-charcoal/40 hover:bg-status-actionBg hover:text-status-action" aria-label="Delete cycle" onClick={() => setConfirming(true)} data-cycle-delete>
          <TrashIcon className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

type Sheet = null | "goals" | "reflections" | "previous" | "add" | "checkin";

export function StaffGrowthPanel({
  staffId,
  staffName,
  roomName,
  cycles,
  growth,
  canManage,
  initialCycleId,
}: {
  staffId: string;
  staffName: string;
  roomName: string | null;
  cycles: StaffGrowthCycle[];
  growth: ProfileGrowth | null;
  canManage: boolean;
  initialCycleId?: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const open = useMemo(() => cycles.filter((c) => c.status === "open").sort((a, b) => b.created_at.localeCompare(a.created_at)), [cycles]);
  const [cycleId, setCycleId] = useState<string | null>(initialCycleId && cycles.some((c) => c.id === initialCycleId) ? initialCycleId : open[0]?.id ?? null);
  const current = cycles.find((c) => c.id === cycleId) ?? null;
  const [sheet, setSheet] = useState<Sheet>(null);
  const [dirty, setDirty] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [notice, setNotice] = useState<{ text: string; href?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [showNew, setShowNew] = useState(false);
  const caps = new Set(growth?.caps ?? []);
  const canAddWork = Boolean(growth?.ready) && (caps.has("work") || caps.has("coach") || caps.has("mentor"));
  const canPlan = Boolean(growth?.ready) && (caps.has("coach") || caps.has("mentor") || caps.has("work"));
  const canReview = caps.has("review");
  const staffFirst = firstName(staffName);

  useEffect(() => {
    const add = () => setSheet("add");
    const neu = () => setShowNew(true);
    window.addEventListener(ADD_EVENT, add);
    window.addEventListener(NEW_CYCLE_EVENT, neu);
    return () => {
      window.removeEventListener(ADD_EVENT, add);
      window.removeEventListener(NEW_CYCLE_EVENT, neu);
    };
  }, []);

  const requestClose = useCallback(() => {
    if (sheet === "add" && dirty) return setConfirmClose(true);
    setSheet(null);
    setConfirmClose(false);
  }, [sheet, dirty]);

  const cards = (growth?.cards ?? []).filter((c) => c.cycleId === cycleId && !c.archived);
  const recent = cards.slice(0, 3);
  const people = growth?.people ?? [];
  const learning = cards.filter((c) => c.workType === "professional_learning");
  const review = growth?.reviews.find((r) => r.cycleId === cycleId && r.status === "draft") ?? growth?.reviews.find((r) => r.cycleId === cycleId) ?? null;
  const focus = current?.goals.find((g) => g.is_focus) ?? null;
  const next = growth?.nextCheckin && growth.nextCheckin.cycleId === cycleId ? growth.nextCheckin : null;
  const previous = cycles.filter((c) => c.id !== cycleId);

  const newCycleForm = (
    <form
      className={`${growthCard} flex flex-col gap-3 px-5 py-5 sm:px-6`}
      onSubmit={(e) => {
        e.preventDefault();
        if (!newTitle.trim()) return;
        startTransition(async () => {
          const result = await createStaffGrowthCycle(staffId, { title: newTitle });
          if (result.success) {
            setNewTitle("");
            setShowNew(false);
            setCycleId(result.cycleId);
            router.refresh();
          }
        });
      }}
      data-new-cycle
    >
      <h2 className="text-lg font-semibold text-charcoal">Start a growth cycle</h2>
      <label className="sr-only" htmlFor="new-cycle-title">Cycle name</label>
      <input id="new-cycle-title" className="input min-h-[44px]" placeholder="e.g. 2027 growth cycle" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} autoFocus />
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={() => setShowNew(false)}>Cancel</button>
        <button type="submit" disabled={pending || !newTitle.trim()} className="btn-primary">{pending ? "Starting…" : "Start cycle"}</button>
      </div>
    </form>
  );

  const onDone = (r: FormDone) => {
    setSheet(null);
    setDirty(false);
    const backdated = growth && r.workDate < growth.today;
    setNotice({ text: `Added to ${staffFirst}'s profile${backdated ? `, dated ${nzDateLong(r.workDate)} — it's in the list by that date` : ""}.`, href: `/staff/${staffId}/growth/${r.id}` });
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-5" data-growth>
      {notice && (
        <p role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-status-readyBg px-4 py-3 text-sm text-charcoal" data-growth-notice-saved>
          {notice.text}
          {notice.href && (
            <Link href={notice.href} className="font-semibold text-lilac-700 hover:underline">
              View
            </Link>
          )}
        </p>
      )}
      {error && <p role="alert" className="rounded-2xl bg-status-actionBg px-4 py-3 text-sm text-charcoal" data-growth-error>{error}</p>}
      {growth && !growth.ready && <GrowthNotice tone="setup" title="Professional growth isn't fully switched on yet" body="Goals, reflections and review dates work as before. Adding work, check-ins and annual reviews need the 0156 database update." />}
      {showNew && canManage && newCycleForm}
      {open.length > 1 && (
        <label className="flex flex-wrap items-center gap-3 text-sm" data-cycle-chooser>
          <span className="font-semibold text-charcoal">{open.length} cycles are open. Showing</span>
          <select className="input min-h-[44px] w-auto" value={cycleId ?? ""} onChange={(e) => setCycleId(e.target.value)}>
            {open.map((c) => (
              <option key={c.id} value={c.id}>{c.title}</option>
            ))}
          </select>
        </label>
      )}

      {!current ? (
        <GrowthNotice
          title={cycles.length ? "No growth cycle is open" : "No growth cycle yet"}
          body={cycles.length ? "Earlier cycles are kept read-only under Previous cycles." : canManage ? "Start one to agree a focus and begin collecting work." : "Management can start one."}
          action={
            canManage ? (
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" className="btn-primary min-h-[44px]" onClick={() => setShowNew(true)} data-start-first-cycle>
                  <PlusIcon className="h-4 w-4" />
                  Start a growth cycle
                </button>
                {cycles.length > 0 && (
                  <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setSheet("previous")} data-open-previous>
                    Previous cycles
                  </button>
                )}
              </div>
            ) : cycles.length ? (
              <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setSheet("previous")}>Previous cycles</button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
          <section className={cn(growthCard, "px-5 pb-4 pt-5 sm:px-8 sm:pt-7")} data-cycle={current.id}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h2 className="text-[1.6rem] font-semibold tracking-tight text-charcoal">{current.title}</h2>
                <StatusPill tone={current.status === "open" ? "ready" : "neutral"}>{current.status === "open" ? "Open" : "Closed"}</StatusPill>
              </div>
              <p className="text-sm text-charcoal/65">{current.start_date ? `Started ${nzDayMonth(current.start_date)}` : "Start date not recorded"}</p>
            </div>
            <div className="mt-6 flex items-start gap-3.5 rounded-2xl bg-lilac-50 px-5 py-5" data-agreed-focus>
              <TargetIcon className="mt-0.5 h-6 w-6 shrink-0 text-lilac-700" />
              <div>
                <p className="text-sm font-semibold text-lilac-700">Agreed focus</p>
                {focus ? (
                  <p className="mt-1 text-[1.2rem] font-semibold leading-snug text-charcoal">{focus.description}</p>
                ) : (
                  <p className="mt-1 text-charcoal/70">
                    No focus agreed yet.{" "}
                    {canManage && (
                      <button type="button" className="font-semibold text-lilac-700 hover:underline" onClick={() => setSheet("goals")} data-choose-focus>
                        Choose one from the goals
                      </button>
                    )}
                  </p>
                )}
              </div>
            </div>
            <div className="mt-7 flex items-center justify-between gap-3 border-b border-charcoal/10 pb-3">
              <h3 className="text-xl font-semibold text-charcoal">Shared work</h3>
              <span className="inline-flex items-center gap-2 text-sm text-charcoal/65" title="Each entry shows who can read it">
                <PeopleIcon className="h-4 w-4" />
                Access by entry
              </span>
            </div>
            {!growth?.ready ? (
              <p className="py-6 text-sm text-charcoal/65">Work will show here once the database update is run.</p>
            ) : recent.length === 0 ? (
              <p className="py-6 text-sm text-charcoal/65" data-work-empty>
                {canAddWork ? `Nothing shared with you yet. Add a note, a file or a link to ${staffFirst}'s cycle.` : `Nothing has been shared with you. Work is only shown to the people it's shared with.`}
              </p>
            ) : (
              <ul className="divide-y divide-charcoal/10" data-shared-work>
                {recent.map((c) => (
                  <WorkRow
                    key={c.id}
                    row={{
                      id: c.id,
                      title: c.title,
                      typeLabel: c.typeLabel,
                      workType: c.workType,
                      kind: c.kind,
                      workDate: c.workDate,
                      href: `/staff/${staffId}/growth/${c.id}`,
                      meta: [
                        c.mine ? (c.authorId === growth?.viewer.profileId ? (c.kind === "file" ? `Added by you` : "You") : c.authorName) : c.kind === "file" ? `Added by ${firstName(c.authorName)}` : firstName(c.authorName),
                        ...(c.replies ? [`${c.replies} ${c.replies === 1 ? "reply" : "replies"}`] : []),
                        ...(c.fileType ? [c.fileType.toUpperCase()] : []),
                        ...(c.status === "draft" ? ["Draft · only you"] : []),
                      ],
                    }}
                  />
                ))}
              </ul>
            )}
            <div className="border-t border-charcoal/10 pt-4">
              <Link href={`/staff/${staffId}/growth?cycle=${current.id}`} className="inline-flex min-h-[44px] items-center gap-2 font-semibold text-lilac-700 hover:underline" data-view-all>
                View all shared work
                <ArrowRightIcon className="h-4 w-4" />
              </Link>
            </div>
          </section>

          <div className="flex flex-col gap-5">
            <section className={cn(growthCard, "px-5 py-5 sm:px-7")} data-next-checkin>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xl font-semibold text-charcoal">{next ? "Next check-in" : "Next review"}</h3>
                {canPlan && current.status === "open" && (
                  <button type="button" className="rounded-lg p-2 text-charcoal/60 hover:bg-charcoal/5 hover:text-charcoal" aria-label={next ? "Change the next check-in" : "Plan a check-in"} onClick={() => setSheet("checkin")} data-plan-checkin>
                    <EditIcon className="h-5 w-5" />
                  </button>
                )}
              </div>
              <div className="mt-4 flex items-start gap-4">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-lilac-50 text-lilac-700">
                  <CalendarIcon className="h-6 w-6" />
                </span>
                <div className="min-w-0">
                  {next ? (
                    <>
                      <p className="text-lg font-semibold text-charcoal">{nzWeekdayLong(next.scheduledOn)}</p>
                      <p className="text-charcoal/65">{["With " + firstName(next.withName), next.withTitle].filter(Boolean).join(" · ")}</p>
                    </>
                  ) : current.review_date ? (
                    <>
                      <p className="text-lg font-semibold text-charcoal">{nzWeekdayLong(current.review_date)}</p>
                      <p className="text-charcoal/65">Review date for this cycle</p>
                    </>
                  ) : (
                    <p className="pt-3 text-charcoal/65">No check-in or review date yet.</p>
                  )}
                </div>
              </div>
              {next?.purpose && <p className="mt-5 text-charcoal/75">{next.purpose}</p>}
            </section>

            <section className={cn(growthCard, "px-5 pb-2 pt-5 sm:px-7")} data-cycle-notes>
              <h3 className="text-xl font-semibold text-charcoal">Cycle notes</h3>
              <div className="mt-2 divide-y divide-charcoal/10">
                <NavRow icon={<ChecklistIcon className="h-5 w-5" />} label="Goals" detail={current.goals.length ? `${current.goals.filter((g) => g.is_complete).length} of ${current.goals.length} complete` : undefined} onClick={() => setSheet("goals")} data="goals" />
                <NavRow icon={<BookOpenIcon className="h-5 w-5" />} label="Reflections" onClick={() => setSheet("reflections")} data="reflections" />
                <NavRow icon={<CapIcon className="h-5 w-5" />} label="Professional learning" detail={learning.length ? `${learning.length} shared` : undefined} href={`/staff/${staffId}/growth?cycle=${current.id}&type=professional_learning`} data="learning" />
                {canManage && <NavRow icon={<AwardIcon className="h-5 w-5" />} label="Qualifications and renewals" detail="First aid, practising certificate" href={`/staff/${staffId}?tab=qualifications`} data="renewals" />}
              </div>
            </section>

            <section className={cn(growthCard, "px-5 py-1 sm:px-7")}>
              <div className="divide-y divide-charcoal/10">
                <NavRow
                  icon={<DocumentIcon className="h-5 w-5" />}
                  label="Annual review"
                  detail={review ? (review.status === "issued" ? `Issued ${nzDateShort(review.issuedOn)}${review.statementVersion > 1 ? ` · version ${review.statementVersion}` : ""}` : "Draft") : canReview ? "Not started" : undefined}
                  href={`/staff/${staffId}/review?cycle=${current.id}`}
                  data="review"
                />
                <NavRow icon={<RecordsFolderIcon className="h-5 w-5" />} label="Previous cycles" detail={previous.length ? `${previous.length}` : "None"} onClick={() => setSheet("previous")} data="previous" />
              </div>
            </section>
          </div>
        </div>
      )}

      <Drawer open={sheet === "goals" && Boolean(current)} onRequestClose={() => setSheet(null)} title="Goals" description={current?.title}>
        {current && (
          <div className="flex flex-col gap-6">
            <GoalsEditor staffId={staffId} cycle={current} canManage={canManage} />
            <ReviewDateEditor key={`${current.id}-${current.review_date}`} staffId={staffId} cycle={current} canManage={canManage} />
            {canManage && <CycleActions staffId={staffId} cycle={current} onError={setError} />}
          </div>
        )}
      </Drawer>
      <Drawer open={sheet === "reflections" && Boolean(current)} onRequestClose={() => setSheet(null)} title="Reflections" description={current?.title}>
        {current && <ReflectionsEditor key={current.updated_at} staffId={staffId} cycle={current} canManage={canManage} />}
      </Drawer>
      <Drawer open={sheet === "previous"} onRequestClose={() => setSheet(null)} title="Previous cycles" description={`${staffName}'s earlier and other cycles. Closed cycles are read-only.`}>
        {previous.length === 0 ? (
          <p className="text-sm text-charcoal/70">No other cycles.</p>
        ) : (
          <ul className="flex flex-col gap-4" data-previous-cycles>
            {previous.map((c) => (
              <li key={c.id} className="rounded-2xl border border-charcoal/10 p-4" data-previous={c.id}>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-charcoal">{c.title}</p>
                  <StatusPill tone={c.status === "open" ? "ready" : "neutral"}>{c.status === "open" ? "Open" : "Closed"}</StatusPill>
                </div>
                <p className="text-sm text-charcoal/65">
                  {c.start_date ? `Started ${formatDate(c.start_date)} · ` : ""}
                  {c.goals.filter((g) => g.is_complete).length} of {c.goals.length} goals
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="btn-secondary min-h-[40px] text-sm" onClick={() => { setCycleId(c.id); setSheet(null); }} data-show-cycle={c.id}>
                    Show this cycle
                  </button>
                  <Link href={`/staff/${staffId}/growth?cycle=${c.id}`} className="btn-ghost min-h-[40px] text-sm">Its work</Link>
                </div>
                {canManage && <div className="mt-3"><CycleActions staffId={staffId} cycle={c} onError={setError} /></div>}
              </li>
            ))}
          </ul>
        )}
      </Drawer>
      <Drawer open={sheet === "add"} onRequestClose={requestClose} title="Add work">
        {sheet === "add" && growth && current && (
          <>
            {confirmClose && (
              <div role="alertdialog" aria-label="Unsaved work" className="mb-4 rounded-2xl border border-status-attention/40 bg-status-attentionBg p-4" data-unsaved>
                <p className="font-semibold text-charcoal">Discard this work?</p>
                <p className="text-sm text-charcoal/75">What you&apos;ve entered hasn&apos;t been added yet.</p>
                <div className="mt-3 flex justify-end gap-2">
                  <button type="button" className="btn-ghost min-h-[44px]" onClick={() => setConfirmClose(false)} data-keep-editing>Keep editing</button>
                  <button type="button" className="btn-danger min-h-[44px]" onClick={() => { setConfirmClose(false); setDirty(false); setSheet(null); }} data-discard>Discard</button>
                </div>
              </div>
            )}
            {canAddWork ? (
              <WorkForm
                mode="lead"
                staff={{ id: staffId, name: staffName, roomName }}
                me={{ profileId: growth.viewer.profileId, name: growth.viewer.name }}
                cycles={open.map((c) => ({ id: c.id, title: c.title, status: c.status }))}
                defaultCycleId={current.status === "open" ? current.id : null}
                goals={open.flatMap((c) => c.goals.map((g) => ({ id: g.id, cycleId: c.id, description: g.description, isFocus: Boolean(g.is_focus) })))}
                people={people}
                today={growth.today}
                onDone={onDone}
                onCancel={requestClose}
                onDirtyChange={setDirty}
              />
            ) : (
              <GrowthNotice
                tone="denied"
                title="You can't add work for this staff member yet"
                body={growth.viewer.isAdmin ? "Give your login work access for them in Settings → Users & access → Professional growth." : "Ask an admin to give you work access for them."}
                action={growth.viewer.isAdmin ? <Link href="/settings#users" className="btn-secondary min-h-[44px]">Open Users & access</Link> : undefined}
              />
            )}
          </>
        )}
      </Drawer>
      <Drawer open={sheet === "checkin"} onRequestClose={() => setSheet(null)} title={next ? "Next check-in" : "Plan a check-in"} description={`With ${staffName}`}>
        {sheet === "checkin" && growth && current && (
          <CheckinForm
            staffId={staffId}
            staffName={staffName}
            cycleId={current.id}
            me={growth.viewer.profileId}
            people={people}
            existing={next && next.withProfileId === growth.viewer.profileId ? next : null}
            today={growth.today}
            onDone={() => { setSheet(null); router.refresh(); }}
          />
        )}
      </Drawer>
    </div>
  );
}

/** Beside the Professional growth | Notes switch: Add work, and the rest under ⋯. */
export function GrowthAsideActions({ canManage }: { canManage: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <button type="button" className="btn-primary min-h-[48px] px-5 text-[0.95rem]" onClick={() => window.dispatchEvent(new Event(ADD_EVENT))} data-add-work>
        <PlusIcon className="h-4 w-4" />
        Add work
      </button>
      {canManage && (
        <LinkMenu
          title="Professional growth"
          items={[{ key: "new-cycle", label: "Start a new cycle", onSelect: () => window.dispatchEvent(new Event(NEW_CYCLE_EVENT)) }]}
          trigger={<DotsIcon className="h-5 w-5" />}
          buttonLabel="More growth actions"
          buttonClassName="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-charcoal/15 bg-white text-charcoal hover:bg-charcoal/5"
          dataAttr={{ "data-growth-more": "1" }}
        />
      )}
    </div>
  );
}

/** Kept for anything still importing it. */
export function StartCycleButton() {
  return <GrowthAsideActions canManage />;
}
