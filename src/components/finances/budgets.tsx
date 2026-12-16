"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Panel } from "@/components/ui/panel";
import { StatusPill } from "@/components/ui/status-pill";
import { FigureStrip } from "@/components/finances/finance-page";
import { Note } from "@/components/finances/expense-review";
import { fmtDate, fmtDateTime, fmtRange } from "@/lib/finance-format";
import { money } from "@/lib/fees/matching";
import { cn } from "@/lib/utils";
import { STATUS_LABEL, parseBudget, type BudgetLine } from "@/lib/expenses/budgets";
import { copyBudgets, saveBudgets } from "@/lib/actions/budgets";
import type { BudgetsData } from "@/lib/data/budgets";

type Ready = Extract<BudgetsData, { state: "ready" }>;

function Status({ l }: { l: BudgetLine }) {
  if (l.status === "none") return <span className="text-xs text-charcoal/60">No budget</span>;
  const tone = l.status === "over" ? "action" : l.status === "heading_over" || l.status === "near" ? "attention" : "ready";
  return <StatusPill tone={tone as any}>{STATUS_LABEL[l.status]}</StatusPill>;
}

function UsedBar({ l }: { l: BudgetLine }) {
  if (l.used === null) return null;
  const pct = Math.min(100, Math.round(l.used * 100));
  const colour = l.status === "over" ? "bg-status-action" : l.status === "heading_over" || l.status === "near" ? "bg-status-attention" : "bg-charcoal/60";
  return (
    <span className="mt-1 block h-1.5 w-full rounded-full bg-charcoal/10" aria-hidden="true">
      <span className={cn("block h-full rounded-full", colour)} style={{ width: `${pct}%` }} />
    </span>
  );
}

export function Budgets({ data }: { data: Ready }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [copyFrom, setCopyFrom] = useState("");
  const [replace, setReplace] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const t = data.totals;
  const dates = fmtRange(data.period.start, data.period.end);
  const others = data.periods.filter((p) => p.id !== data.period.id);

  const startEditing = () => {
    setDraft(Object.fromEntries(data.lines.map((l) => [l.categoryId, l.budget === null ? "" : l.budget.toFixed(2)])));
    setEditing(true);
    setNotice(null);
  };
  const changes = useMemo(() => {
    if (!editing) return { list: [] as Array<{ categoryId: string; amount: number | null; expectedVersion: number | null }>, bad: [] as string[] };
    const list: Array<{ categoryId: string; amount: number | null; expectedVersion: number | null }> = [];
    const bad: string[] = [];
    for (const l of data.lines) {
      const p = parseBudget(draft[l.categoryId] ?? "");
      if (!p.ok) {
        bad.push(l.name);
        continue;
      }
      if (p.amount !== l.budget) list.push({ categoryId: l.categoryId, amount: p.amount, expectedVersion: l.version });
    }
    return { list, bad };
  }, [editing, draft, data.lines]);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, msg: (r: any) => string, after?: () => void) =>
    start(async () => {
      setError(null);
      setNotice(null);
      const r = await fn();
      if (!r.ok) return setError((r as any).error);
      setNotice(msg(r));
      after?.();
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-5" data-budgets>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="label">Funding period</span>
          <select className="input" value={data.period.id} onChange={(e) => router.push(`/finances/budgets?period=${e.target.value}`)} data-budget-period>
            {data.periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
                {p.current ? " (current)" : ""}
              </option>
            ))}
          </select>
        </label>
        <p className="text-xs text-charcoal/70" data-budget-dates>
          {dates} · {data.progress.share >= 1 ? "ended" : data.progress.elapsedDays === 0 ? "not started" : `day ${data.progress.elapsedDays} of ${data.progress.totalDays}`} · budgets are as paid, including GST
        </p>
      </div>

      {notice && <Note tone="ok">{notice}</Note>}
      {error && <Note tone="error">{error}</Note>}

      <FigureStrip
        figures={[
          { label: "Budgeted", value: money(t.budget), scope: `${data.lines.filter((l) => l.budget !== null).length} categories with a budget`, detail: dates },
          { label: "Spent against budgets", value: money(t.actualBudgeted), scope: "Approved spending in budgeted categories", detail: t.budget > 0 ? `${Math.round((t.actualBudgeted / t.budget) * 100)}% of the budget` : undefined },
          { label: "Remaining", value: money(t.remaining), scope: "Budgeted less spent", emphasis: t.remaining < 0 ? "action" : undefined },
          { label: "Projected at the end (estimate)", value: money(t.projected), scope: "All categories, at today's rate of spending", detail: t.overCount || t.headingOverCount ? `${t.overCount} over, ${t.headingOverCount} heading over` : "None over budget", emphasis: t.overCount ? "action" : t.headingOverCount ? "attention" : undefined },
        ]}
      />
      {(t.unbudgeted > 0 || data.awaiting.count > 0) && (
        <p className="-mt-2 text-xs text-charcoal/70" data-budget-notes>
          {t.unbudgeted > 0 ? `${money(t.unbudgeted)} was spent in categories with no budget. ` : ""}
          {data.awaiting.count > 0 ? (
            <>
              {money(data.awaiting.total)} ({data.awaiting.count} payment{data.awaiting.count === 1 ? "" : "s"}) is still awaiting review and isn&apos;t counted.{" "}
              <Link href="/finances/match-expenses?view=awaiting" className="font-medium text-lilac-700 underline-offset-2 hover:underline">
                Review it
              </Link>
            </>
          ) : null}
        </p>
      )}

      <Panel
        title="Budget by category"
        description="Actual is spending approved in Match expenses; split payments count in each part's category. Projected assumes spending carries on at the same daily rate."
        headerAction={
          !editing ? (
            <button type="button" className="btn-secondary" onClick={startEditing} data-edit-budgets>
              Edit budgets
            </button>
          ) : undefined
        }
        bodyClassName="px-5 pb-5"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] text-left text-sm" data-budget-table>
            <caption className="sr-only">Budget against approved spending by category, {dates}</caption>
            <thead className="text-xs text-charcoal/70">
              <tr>
                <th className="py-2 pr-3 font-medium">Category</th>
                <th className="py-2 pr-3 text-right font-medium">Budget</th>
                <th className="py-2 pr-3 text-right font-medium">Actual</th>
                <th className="py-2 pr-3 text-right font-medium">Remaining</th>
                <th className="py-2 pr-3 text-right font-medium">Used</th>
                <th className="py-2 pr-3 text-right font-medium">Projected</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.lines.map((l) => (
                <tr key={l.categoryId} className="border-t border-charcoal/10 align-top" data-budget-row={l.name} data-status={l.status}>
                  <td className="py-2 pr-3 text-charcoal">
                    {l.name}
                    {l.archived && <span className="ml-1 text-xs text-charcoal/60">(archived)</span>}
                    {l.notes && <span className="block text-xs text-charcoal/60">{l.notes}</span>}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {editing ? (
                      <input
                        className={cn("input w-28 text-right tabular-nums", !parseBudget(draft[l.categoryId] ?? "").ok && "border-status-action")}
                        inputMode="decimal"
                        aria-label={`Budget for ${l.name}`}
                        value={draft[l.categoryId] ?? ""}
                        disabled={l.archived && l.budget === null}
                        onChange={(e) => setDraft((d) => ({ ...d, [l.categoryId]: e.target.value }))}
                        placeholder="None"
                        data-budget-input
                      />
                    ) : l.budget === null ? (
                      "—"
                    ) : (
                      money(l.budget)
                    )}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{money(l.actual)}</td>
                  <td className={cn("py-2 pr-3 text-right tabular-nums", l.remaining !== null && l.remaining < 0 && "font-semibold text-status-action")}>{l.remaining === null ? "—" : money(l.remaining)}</td>
                  <td className="w-24 py-2 pr-3 text-right tabular-nums">
                    {l.used === null ? "—" : `${Math.round(l.used * 100)}%`}
                    <UsedBar l={l} />
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{money(l.projected)}</td>
                  <td className="py-2">
                    <Status l={l} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {editing && (
          <div className="mt-4 flex flex-col gap-3 rounded-xl border border-charcoal/10 p-3" data-budget-editor>
            <label className="flex flex-col gap-1 text-sm">
              <span className="label">Why (optional, kept in the history)</span>
              <input className="input" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. From the 2027 budget meeting" data-budget-note />
            </label>
            {changes.bad.length > 0 && <p className="text-sm text-status-action">Check the amount for {changes.bad.join(", ")}: dollars and cents only, or leave it blank for no budget.</p>}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-primary"
                disabled={pending || changes.bad.length > 0 || changes.list.length === 0}
                data-save-budgets
                onClick={() =>
                  run(
                    () => saveBudgets({ periodId: data.period.id, changes: changes.list, note }),
                    (r) => `${r.changed} budget${r.changed === 1 ? "" : "s"} saved. Each change is in the history below.`,
                    () => {
                      setEditing(false);
                      setNote("");
                    }
                  )
                }
              >
                {pending ? "Saving…" : `Save ${changes.list.length || ""} change${changes.list.length === 1 ? "" : "s"}`}
              </button>
              <button type="button" className="btn-ghost" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
            <p className="text-xs text-charcoal/70">Leave a box empty for no budget. Removing a budget keeps it in the history.</p>
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title="Estimates for the rest of the period" description="Not actual spending and never added to it. They help you see what's coming." bodyClassName="px-5 pb-5">
          <div className="flex flex-col gap-4 text-sm" data-estimates>
            <div data-estimate-wages>
              <p className="font-medium text-charcoal">Rostered wages</p>
              {data.estimates.wages ? (
                <>
                  <p className="text-xl font-semibold tracking-tight text-charcoal">{money(data.estimates.wages.cents / 100)}</p>
                  <p className="text-xs text-charcoal/70">
                    From {data.estimates.wages.weeks} rostered week{data.estimates.wages.weeks === 1 ? "" : "s"} from {fmtDate(data.estimates.wages.firstWeek ?? data.today)}, as Roster → Staff costs works it out: base wages at current pay rates, without KiwiSaver, ACC or holiday premiums.
                    {data.estimates.wages.incomplete ? " Some shifts have no pay rate, so it's short." : ""}
                  </p>
                </>
              ) : (
                <p className="text-xs text-charcoal/70">No roster entered for the rest of this period yet.</p>
              )}
            </div>
            <div data-estimate-stock>
              <p className="font-medium text-charcoal">Stock Orders list</p>
              {data.estimates.stock ? (
                <>
                  <p className="text-xl font-semibold tracking-tight text-charcoal">{money(data.estimates.stock.total)}</p>
                  <p className="text-xs text-charcoal/70">
                    {data.estimates.stock.priced} line{data.estimates.stock.priced === 1 ? "" : "s"} on the list at the prices saved there
                    {data.estimates.stock.unpriced ? `; ${data.estimates.stock.unpriced} more with no price aren't included` : ""}.
                  </p>
                </>
              ) : (
                <p className="text-xs text-charcoal/70">Nothing on the Stock Orders list.</p>
              )}
            </div>
          </div>
        </Panel>

        <Panel title="Copy budgets from another period" description="Adds the other period's budgets here. Categories that already have a budget are left alone unless you tick Replace." bodyClassName="px-5 pb-5">
          {others.length === 0 ? (
            <p className="text-sm text-charcoal/70">There's no other funding period yet. Add one on the Funding page.</p>
          ) : (
            <div className="flex flex-col gap-3 text-sm" data-copy-budgets>
              <label className="flex flex-col gap-1">
                <span className="label">Copy from</span>
                <select className="input" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} data-copy-from>
                  <option value="">Choose a period</option>
                  {others.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} data-copy-replace /> Replace budgets already set here
              </label>
              <button
                type="button"
                className="btn-secondary self-start"
                disabled={pending || !copyFrom}
                data-copy-go
                onClick={() => run(() => copyBudgets({ fromPeriodId: copyFrom, toPeriodId: data.period.id, replace }), (r) => (r.copied ? `${r.copied} budget${r.copied === 1 ? "" : "s"} copied.` : "Nothing to copy: every category already had a budget here (tick Replace to overwrite)."))}
              >
                Copy budgets
              </button>
            </div>
          )}
        </Panel>
      </div>

      <Panel title="History" description="Every budget change for this period, newest first." bodyClassName="px-5 pb-5">
        {data.history.length === 0 ? (
          <p className="text-sm text-charcoal/70">No budgets set for this period yet.</p>
        ) : (
          <ol className="flex flex-col gap-1 text-sm" data-budget-history>
            {data.history.map((h, n) => (
              <li key={n}>
                <span className="font-medium text-charcoal">
                  {h.categoryName}: {h.action === "removed" ? `budget of ${money(h.oldAmount ?? 0)} removed` : h.oldAmount === null ? `${money(h.newAmount ?? 0)} set` : `${money(h.oldAmount)} → ${money(h.newAmount ?? 0)}`}
                  {h.action === "copied" ? " (copied)" : ""}
                </span>
                {h.note ? ` — ${h.note}` : ""}
                <span className="text-charcoal/60">
                  {" "}
                  · {h.actorName ?? "unknown"}, {fmtDateTime(h.at)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
}
