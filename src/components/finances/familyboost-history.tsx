"use client";

// Fees before Earlydesk (1 October – 22 November 2026): review, correct and
// confirm. Tick children (all their weeks) or open a child to see and edit
// each week. Only confirmed weeks will go on FamilyBoost statements.

import { Fragment, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cn, formatCurrency } from "@/lib/utils";
import { fmtDate } from "@/lib/finance-format";
import { SearchField, FilterChips } from "@/components/finances/finance-page";
import { generateHistoricalEstimates, setHistoricalStatus, updateHistoricalWeek } from "@/lib/actions/familyboost-historical";
import type { HistoricalFamily } from "@/lib/data/familyboost-historical";
import type { HistoricalChildSummary, HistoricalRow } from "@/lib/familyboost/historical";

type Filter = "all" | "estimate" | "confirmed";
const STATUS_LABEL = { estimate: "Estimate", confirmed: "Confirmed", mixed: "Part confirmed", excluded: "Excluded" } as const;

function StatusTag({ status }: { status: keyof typeof STATUS_LABEL }) {
  return (
    <span
      className={cn(
        "inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold",
        status === "confirmed" ? "bg-status-readyBg text-status-ready" : status === "excluded" ? "bg-charcoal/5 text-charcoal/70" : "bg-status-attentionBg text-charcoal"
      )}
      data-hist-status={status}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

const fullWeek = (c: HistoricalChildSummary) => {
  const whole = c.rows.filter((r) => r.status !== "excluded" && (r.basis as any)?.share === 1);
  if (!whole.length) return null;
  // The most common full-week fee (before discounts and WINZ).
  const counts = new Map<number, number>();
  for (const r of whole) counts.set(r.fees, (counts.get(r.fees) ?? 0) + 1);
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0];
};

function WeekEditor({ row, onDone }: { row: HistoricalRow; onDone: (msg: string | null, err?: string) => void }) {
  const [fees, setFees] = useState(row.fees.toFixed(2));
  const [discounts, setDiscounts] = useState(row.discounts.toFixed(2));
  const [winz, setWinz] = useState(row.winz.toFixed(2));
  const [note, setNote] = useState(row.note ?? "");
  const [saving, setSaving] = useState(false);
  const num = (s: string) => Number(s.replace(/[$,\s]/g, ""));
  async function save() {
    setSaving(true);
    const res = await updateHistoricalWeek(row.id, { fees: num(fees), discounts: num(discounts), winz: num(winz), note });
    setSaving(false);
    onDone(res.ok ? `Week of ${fmtDate(row.weekStart)} saved.` : null, res.ok ? undefined : res.error);
  }
  const field = (label: string, value: string, set: (v: string) => void, attr: string) => (
    <label className="flex flex-col gap-1 text-xs text-charcoal/80">
      {label}
      <input className="input w-28 tabular-nums" inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} {...{ [attr]: true }} />
    </label>
  );
  return (
    <div className="flex flex-wrap items-end gap-2 py-2" data-hist-editor>
      {field("Fees", fees, setFees, "data-hist-fees")}
      {field("Discounts", discounts, setDiscounts, "data-hist-discounts")}
      {field("WINZ", winz, setWinz, "data-hist-winz")}
      <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-xs text-charcoal/80">
        Note (why it changed)
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} data-hist-note />
      </label>
      <button type="button" className="btn-primary" disabled={saving} onClick={save} data-hist-save>
        Save
      </button>
      <button type="button" className="btn-secondary" disabled={saving} onClick={() => onDone(null)}>
        Cancel
      </button>
    </div>
  );
}

export function FamilyBoostHistory({ families, canEdit }: { families: HistoricalFamily[]; canEdit: boolean }) {
  const router = useRouter();
  const busy = useRef(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string; problems?: Array<{ childName: string; weekStart: string; reason: string }> } | null>(null);
  const [working, setWorking] = useState<string | null>(null);

  const children = families.flatMap((f) => f.children.map((c) => ({ family: f, child: c })));
  const q = query.trim().toLowerCase();
  const matches = (x: (typeof children)[number]) =>
    (!q || x.family.familyName.toLowerCase().includes(q) || x.child.childName.toLowerCase().includes(q)) &&
    (filter === "all" || (filter === "confirmed" ? x.child.status === "confirmed" : x.child.status !== "confirmed"));
  const visible = children.filter(matches);
  const allTicked = visible.length > 0 && visible.every((x) => ticked.has(x.child.childId));
  const tickedRows = children.filter((x) => ticked.has(x.child.childId)).flatMap((x) => x.child.rows);

  async function run(label: string, fn: () => Promise<{ ok: true; message: string; problems?: any[] } | { ok: false; error: string }>) {
    if (busy.current) return;
    busy.current = true;
    setWorking(label);
    setNotice(null);
    const res = await fn();
    busy.current = false;
    setWorking(null);
    setNotice(res.ok ? { ok: true, text: res.message, problems: res.problems } : { ok: false, text: res.error });
    if (res.ok) setTicked(new Set());
    router.refresh();
  }

  const options: Array<{ value: Filter; label: string; count: number }> = [
    { value: "all", label: "All", count: children.length },
    { value: "estimate", label: "To review", count: children.filter((x) => x.child.status !== "confirmed").length },
    { value: "confirmed", label: "Confirmed", count: children.filter((x) => x.child.status === "confirmed").length },
  ];

  return (
    <section aria-label="Fees before Earlydesk" className="flex flex-col rounded-2xl border border-charcoal/10 bg-white" data-familyboost-history>
      <div className="flex flex-col gap-3 border-b border-charcoal/10 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SearchField id="hist-search" label="Search" value={query} onChange={setQuery} placeholder="Family or child" />
          {canEdit && (
            <button type="button" className="btn-secondary" disabled={Boolean(working)} onClick={() => run("estimates", generateHistoricalEstimates)} data-hist-generate>
              {working === "estimates" ? "Working out…" : families.length ? "Work out estimates again" : "Work out estimates"}
            </button>
          )}
        </div>
        <FilterChips label="Show children" options={options} value={filter} onChange={setFilter} />
        {notice && (
          <div role={notice.ok ? "status" : "alert"} className={notice.ok ? "rounded-xl bg-status-readyBg px-3 py-2 text-sm text-charcoal" : "rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal"} data-hist-notice>
            {notice.text}
            {notice.problems && notice.problems.length > 0 && (
              <ul className="mt-1 list-disc pl-5 text-xs">
                {notice.problems.map((p, i) => (
                  <li key={i}>
                    {p.childName}, week of {fmtDate(p.weekStart)}: {p.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {canEdit && ticked.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-lilac-50/70 px-3 py-2 text-sm" data-hist-bulk>
            <span className="font-medium text-charcoal">
              {ticked.size} {ticked.size === 1 ? "child" : "children"} ticked · {tickedRows.filter((r) => r.status !== "excluded").length} weeks · {formatCurrency(tickedRows.filter((r) => r.status !== "excluded").reduce((n, r) => n + r.net, 0))} net
            </span>
            <button type="button" className="btn-primary" disabled={Boolean(working)} onClick={() => run("confirm", () => setHistoricalStatus(tickedRows.filter((r) => r.status === "estimate").map((r) => r.id), "confirmed"))} data-hist-confirm>
              {working === "confirm" ? "Confirming…" : "Confirm as charged"}
            </button>
            <button type="button" className="btn-secondary" disabled={Boolean(working)} onClick={() => run("back", () => setHistoricalStatus(tickedRows.filter((r) => r.status === "confirmed").map((r) => r.id), "estimate"))} data-hist-unconfirm>
              Set back to estimate
            </button>
            <button type="button" className="text-sm font-medium text-lilac-700 hover:underline" onClick={() => setTicked(new Set())}>
              Clear
            </button>
          </div>
        )}
      </div>

      {children.length === 0 ? (
        <p className="px-5 py-6 text-sm text-charcoal/70">No weeks yet. Press &ldquo;Work out estimates&rdquo; to work out each current child&apos;s fees for 1 October – 22 November from their current arrangements.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-charcoal/10 text-left text-xs font-medium text-charcoal/70">
                <th scope="col" className="w-10 py-2.5 pl-5 pr-1">
                  {canEdit && (
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-charcoal/30 accent-lilac-600"
                      checked={allTicked}
                      aria-label={`Tick all ${visible.length} shown`}
                      onChange={() =>
                        setTicked((t) => {
                          const n = new Set(t);
                          if (allTicked) visible.forEach((x) => n.delete(x.child.childId));
                          else visible.forEach((x) => n.add(x.child.childId));
                          return n;
                        })
                      }
                      data-hist-tick-all
                    />
                  )}
                </th>
                <th scope="col" className="px-3 py-2.5">Family account</th>
                <th scope="col" className="px-3 py-2.5">Child</th>
                <th scope="col" className="px-3 py-2.5 text-right">Weekly fees</th>
                <th scope="col" className="px-3 py-2.5 text-right">Fees for period</th>
                <th scope="col" className="px-3 py-2.5 text-right">WINZ</th>
                <th scope="col" className="px-3 py-2.5 text-right">Discounts</th>
                <th scope="col" className="px-3 py-2.5 text-right">Net fees for period</th>
                <th scope="col" className="px-3 py-2.5 pr-5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/10">
              {visible.map(({ family, child }) => {
                const isOpen = open === child.childId;
                const weekly = fullWeek(child);
                return (
                  <Fragment key={child.childId}>
                    <tr className={ticked.has(child.childId) ? "bg-lilac-50/60" : "hover:bg-lilac-50"} data-hist-row={child.childName}>
                      <td className="w-10 py-2.5 pl-5 pr-1 align-top">
                        {canEdit && (
                          <input
                            type="checkbox"
                            className="h-4 w-4 rounded border-charcoal/30 accent-lilac-600"
                            checked={ticked.has(child.childId)}
                            aria-label={`Tick ${child.childName}`}
                            onChange={() =>
                              setTicked((t) => {
                                const n = new Set(t);
                                if (n.has(child.childId)) n.delete(child.childId);
                                else n.add(child.childId);
                                return n;
                              })
                            }
                            data-hist-tick={child.childName}
                          />
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-charcoal">{family.familyName}</td>
                      <td className="px-3 py-2.5">
                        <button type="button" className="text-left font-medium text-lilac-700 hover:underline" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : child.childId)} data-hist-open={child.childName}>
                          {child.childName}
                        </button>
                        <span className="block text-xs text-charcoal/70">{child.weeks} week{child.weeks === 1 ? "" : "s"}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{weekly === null ? "—" : formatCurrency(weekly)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(child.fees)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{child.winz ? `−${formatCurrency(child.winz)}` : "—"}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{child.discounts ? `−${formatCurrency(child.discounts)}` : "—"}</td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{formatCurrency(child.net)}</td>
                      <td className="px-3 py-2.5 pr-5">
                        <StatusTag status={child.status} />
                      </td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td />
                        <td colSpan={8} className="px-3 pb-4 pr-5">
                          <table className="w-full text-xs" data-hist-weeks={child.childName}>
                            <thead>
                              <tr className="text-left text-charcoal/70">
                                <th className="py-1.5 pr-2 font-medium">Week</th>
                                <th className="py-1.5 pr-2 font-medium">How it was worked out</th>
                                <th className="py-1.5 pr-2 text-right font-medium">Fees</th>
                                <th className="py-1.5 pr-2 text-right font-medium">Discounts</th>
                                <th className="py-1.5 pr-2 text-right font-medium">WINZ</th>
                                <th className="py-1.5 pr-2 text-right font-medium">Net</th>
                                <th className="py-1.5 font-medium">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-charcoal/10">
                              {child.rows.map((r) => {
                                const b = (r.basis ?? {}) as any;
                                return (
                                  <Fragment key={r.id}>
                                    <tr data-hist-week={r.weekStart}>
                                      <td className="py-1.5 pr-2 align-top whitespace-nowrap">
                                        {fmtDate(r.periodStart)}
                                        {r.periodEnd !== r.periodStart ? ` – ${fmtDate(r.periodEnd)}` : ""}
                                      </td>
                                      <td className="py-1.5 pr-2 align-top text-charcoal/80">
                                        {b.feeType === "fixed" ? "Fixed weekly fee" : b.chargedHours !== undefined ? `${b.chargedHours} h charged at ${formatCurrency(b.hourlyRate ?? 0)}${b.eceHours ? ` · ${b.eceHours} h 20 Hours ECE` : ""}` : ""}
                                        {b.share !== undefined && b.share < 1 ? " · part week" : ""}
                                        {b.estimate20Hours ? " · 20 Hours ECE not confirmed" : ""}
                                        {(b.differences ?? []).map((d: string) => (
                                          <span key={d} className="block">
                                            {d}
                                          </span>
                                        ))}
                                        {r.edited && <span className="block font-medium text-charcoal">Corrected by hand{r.note ? `: ${r.note}` : ""}</span>}
                                      </td>
                                      <td className="py-1.5 pr-2 text-right align-top tabular-nums">{formatCurrency(r.fees)}</td>
                                      <td className="py-1.5 pr-2 text-right align-top tabular-nums">{r.discounts ? `−${formatCurrency(r.discounts)}` : "—"}</td>
                                      <td className="py-1.5 pr-2 text-right align-top tabular-nums">{r.winz ? `−${formatCurrency(r.winz)}` : "—"}</td>
                                      <td className="py-1.5 pr-2 text-right align-top font-semibold tabular-nums">{formatCurrency(r.net)}</td>
                                      <td className="py-1.5 align-top">
                                        <StatusTag status={r.status} />
                                        {canEdit && (
                                          <span className="ml-2 inline-flex gap-2">
                                            {r.status === "estimate" && (
                                              <button type="button" className="font-medium text-lilac-700 hover:underline" onClick={() => setEditing(r.id)} data-hist-edit={r.weekStart}>
                                                Correct
                                              </button>
                                            )}
                                            {r.status === "estimate" && (
                                              <button type="button" className="font-medium text-lilac-700 hover:underline" onClick={() => run("exclude", () => setHistoricalStatus([r.id], "excluded"))} data-hist-exclude={r.weekStart}>
                                                No fee this week
                                              </button>
                                            )}
                                            {r.status !== "estimate" && (
                                              <button type="button" className="font-medium text-lilac-700 hover:underline" onClick={() => run("back", () => setHistoricalStatus([r.id], "estimate"))} data-hist-reopen={r.weekStart}>
                                                Reopen
                                              </button>
                                            )}
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                    {editing === r.id && (
                                      <tr>
                                        <td colSpan={7}>
                                          <WeekEditor
                                            row={r}
                                            onDone={(msg, err) => {
                                              setEditing(null);
                                              if (msg || err) setNotice(msg ? { ok: true, text: msg } : { ok: false, text: err! });
                                              router.refresh();
                                            }}
                                          />
                                        </td>
                                      </tr>
                                    )}
                                  </Fragment>
                                );
                              })}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="border-t border-charcoal/10 px-5 py-3 text-xs text-charcoal/70">
        Worked out from each child&apos;s current arrangements (booked days and hours, rate or fixed fee, 20 Hours ECE, discounts, WINZ), from their start date, with the centre&apos;s closures. Kept apart from invoices, balances, reminders and Xero. Only confirmed weeks go on FamilyBoost statements.
      </p>
    </section>
  );
}
