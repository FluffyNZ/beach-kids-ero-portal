"use client";
// Clear drafts (p209): void unsent draft invoices in one reviewed step. A
// cleared draft keeps its number and history; it is never deleted. Clearing
// a draft does not waive a fee, so weeks that aren't paused are kept apart
// and need their own tick before they're included.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { cn, formatCurrency } from "@/lib/utils";
import { fmtWeek, plural } from "@/lib/finance-format";
import { pauseLabel } from "@/lib/fees/pause";
import { BLOCK_LABEL, BLOCK_NEXT, canReturnToDraft, type UnsentInvoice } from "@/lib/fees/holiday";
import { clearDraftInvoices, loadClearDrafts, returnHolidayInvoicesToDraft, type ClearOutcome } from "@/lib/actions/holiday-fees";
import type { ClearDraftsData } from "@/lib/data/holiday-fees";
import { newRequestKey } from "@/components/finances/holiday-fees";

type Scope = "paused" | "weeks" | "ticked" | "all";
const money = (xs: UnsentInvoice[]) => formatCurrency(Math.round(xs.reduce((s, u) => s + u.total, 0) * 100) / 100);

export function ClearDraftsButton({ tickedIds, autoOpen = false }: { tickedIds: string[]; autoOpen?: boolean }) {
  const [open, setOpen] = useState(autoOpen);
  return (
    <>
      <button type="button" className="btn-secondary px-3 py-1.5" data-clear-drafts-open onClick={() => setOpen(true)}>
        Clear drafts…
      </button>
      {open && <ClearDraftsDialog tickedIds={tickedIds} onClose={() => setOpen(false)} />}
    </>
  );
}

function ClearDraftsDialog({ tickedIds, onClose }: { tickedIds: string[]; onClose: () => void }) {
  const router = useRouter();
  const key = useRef(newRequestKey());
  const busy = useRef(false);
  const [data, setData] = useState<ClearDraftsData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope | null>(null);
  const [weeks, setWeeks] = useState<Set<string>>(new Set());
  const [others, setOthers] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonTouched, setReasonTouched] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [result, setResult] = useState<{ outcomes: ClearOutcome[]; cleared: number; total: number } | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const r = await loadClearDrafts();
      if (!r.ok) return setLoadError(r.error);
      setData(r.data);
      // Start on the paused weeks when there are drafts in them; otherwise nothing is chosen yet.
      setScope((prev) => prev ?? (r.data.unsent.some((u) => u.paused) ? "paused" : tickedIds.length ? "ticked" : null));
    } catch {
      setLoadError("The drafts couldn't be loaded.");
    }
  }, [tickedIds.length]);
  useEffect(() => {
    load();
  }, [load]);

  const unsent = data?.unsent ?? [];
  const pause = data?.state.open ?? data?.state.current ?? null;
  const weekMap = new Map<string, UnsentInvoice[]>();
  unsent.forEach((u) => weekMap.set(u.week, [...(weekMap.get(u.week) ?? []), u]));
  const byWeek = Array.from(weekMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  const inScope = unsent.filter((u) => (scope === "paused" ? u.paused : scope === "weeks" ? weeks.has(u.week) : scope === "ticked" ? tickedIds.includes(u.id) : scope === "all"));
  // Weeks that aren't paused: only with their own tick.
  const unpaused = inScope.filter((u) => !u.paused);
  const considered = inScope.filter((u) => u.paused || others);
  const toClear = considered.filter((u) => !u.block);
  const blocked = considered.filter((u) => u.block);
  const returnable = blocked.filter((u) => canReturnToDraft(u.block));
  const defaultReason = scope === "paused" && pause ? `Fees paused: ${pause.reason}` : "";
  const shownReason = reasonTouched ? reason : defaultReason;

  async function confirm() {
    if (busy.current || !toClear.length || !shownReason.trim()) return;
    busy.current = true;
    setWorking(true);
    setError(null);
    try {
      const r = await clearDraftInvoices({ invoices: toClear.map((u) => ({ id: u.id, expected: u.total })), reason: shownReason, requestKey: key.current });
      if (!r.ok) setError(r.error);
      else {
        setResult(r);
        router.refresh();
      }
    } catch {
      setError("Earlydesk couldn't confirm the drafts were cleared. Close this and check the Drafts tab before trying again.");
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }
  async function toDraft() {
    if (busy.current || !returnable.length) return;
    busy.current = true;
    setWorking(true);
    setError(null);
    setMessage(null);
    try {
      const r = await returnHolidayInvoicesToDraft(returnable.map((u) => u.id));
      if (!r.ok) setError(r.error);
      else {
        setMessage(`${r.message} Review the list again before clearing.`);
        router.refresh();
        await load();
      }
    } catch {
      setError("Earlydesk couldn't confirm the invoices went back to draft. Reload and check.");
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }
  const option = (value: Scope, title: string, detail: string, disabled = false) => (
    <label className={cn("flex items-start gap-2 rounded-xl border px-3 py-2", scope === value ? "border-lilac-600 bg-lilac-50" : "border-charcoal/15", disabled && "opacity-50")}>
      <input type="radio" name="clear-scope" className="mt-0.5 h-4 w-4 accent-lilac-600" data-clear-scope={value} disabled={disabled} checked={scope === value} onChange={() => { setScope(value); setOthers(false); }} />
      <span>
        <span className="font-medium">{title}</span>
        <span className="block text-charcoal/80">{detail}</span>
      </span>
    </label>
  );
  const pausedDrafts = unsent.filter((u) => u.paused);
  const tickedDrafts = unsent.filter((u) => tickedIds.includes(u.id));

  return (
    <Modal open onClose={onClose} title="Clear drafts" size="lg">
      {result ? (
        <div className="flex flex-col gap-4 text-sm text-charcoal" data-clear-done>
          <p className={cn("rounded-xl px-3 py-2 font-medium", result.cleared ? "bg-status-readyBg" : "bg-status-attentionBg")}>
            {result.cleared ? `${plural(result.cleared, "draft")} cleared (${formatCurrency(result.total)}). Nothing was owed on them and nothing was emailed.` : "Nothing was cleared."}
          </p>
          {result.outcomes.some((o) => !o.done) && (
            <ul className="list-disc pl-5">
              {result.outcomes.filter((o) => !o.done).map((o) => (
                <li key={o.id} data-clear-skipped={o.number}>
                  {o.number} wasn&apos;t cleared: {o.message.toLowerCase()}.
                </li>
              ))}
            </ul>
          )}
          <p className="text-charcoal/80">Cleared drafts keep their invoice numbers and history. You can find them on the Void tab.</p>
          <div className="flex justify-end">
            <button type="button" className="btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 text-sm text-charcoal" data-clear-form>
          {loadError && (
            <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2">
              {loadError}
            </p>
          )}
          {!data && !loadError && <p className="text-charcoal/70">Loading every unsent invoice…</p>}
          {data && !data.state.canManage && <p role="alert" className="rounded-xl bg-status-attentionBg px-3 py-2">{data.state.ready ? "Only an admin login can clear drafts." : "This needs the 0160 database update (holiday fees) first."}</p>}
          {data && data.state.canManage && unsent.length === 0 && <p className="text-charcoal/80">There are no unsent invoices.</p>}
          {data && data.state.canManage && unsent.length > 0 && (
            <>
              <p>
                {pause ? `${pauseLabel(pause)}. ` : ""}
                {plural(unsent.length, "unsent invoice")} across {plural(byWeek.length, "week")}, {money(unsent)} in all. None of it is owed.
              </p>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1.5 font-medium">Which drafts?</legend>
                {option("paused", "The paused weeks", pausedDrafts.length ? `${plural(pausedDrafts.length, "invoice")} · ${money(pausedDrafts)} · ${Array.from(new Set(pausedDrafts.map((u) => fmtWeek(u.week)))).join(", ")}` : pause ? "No unsent invoices in the paused weeks." : "Fees aren't paused.", pausedDrafts.length === 0)}
                {option("weeks", "Weeks I choose", "Tick the weeks below.")}
                {scope === "weeks" && (
                  <div className="ml-6 flex flex-col gap-1" data-clear-weeks>
                    {byWeek.map(([w, list]) => (
                      <label key={w} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-charcoal/30 accent-lilac-600"
                          data-clear-week={w}
                          checked={weeks.has(w)}
                          onChange={() =>
                            setWeeks((prev) => {
                              const next = new Set(prev);
                              if (next.has(w)) next.delete(w);
                              else next.add(w);
                              return next;
                            })
                          }
                        />
                        <span>
                          {fmtWeek(w)} · {plural(list.length, "invoice")} · {money(list)}
                          {list[0].paused ? " · paused" : ""}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
                {tickedIds.length > 0 && option("ticked", `The ${plural(tickedDrafts.length, "invoice")} I ticked`, `${money(tickedDrafts)} · ${Array.from(new Set(tickedDrafts.map((u) => fmtWeek(u.week)))).join(", ")}`, tickedDrafts.length === 0)}
                {option("all", "All eligible drafts across all weeks", `${plural(unsent.length, "invoice")} · ${money(unsent)} · ${plural(byWeek.length, "week")}`)}
              </fieldset>

              {scope && unpaused.length > 0 && (
                <div className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-3 py-2" data-clear-unpaused>
                  <p className="font-medium">
                    {plural(unpaused.length, "of these is", "of these are")} for {plural(new Set(unpaused.map((u) => u.week)).size, "week")} that {new Set(unpaused.map((u) => u.week)).size === 1 ? "isn't" : "aren't"} paused: {Array.from(new Set(unpaused.map((u) => fmtWeek(u.week)))).join(", ")}
                  </p>
                  <p className="mt-0.5">Clearing a draft doesn&apos;t waive the fee. Those weeks can still be drafted again from Fees or by the weekly run. Pause fees or use No fees this week if they shouldn&apos;t be charged.</p>
                  <label className="mt-1.5 flex items-start gap-2 font-medium">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-charcoal/30 accent-lilac-600" data-clear-others checked={others} onChange={(e) => setOthers(e.target.checked)} />
                    <span>Also clear these {plural(unpaused.length, "draft")} ({money(unpaused)})</span>
                  </label>
                </div>
              )}

              {scope && (
                <section className="flex flex-col gap-1.5" data-clear-review>
                  <h3 className="font-semibold">
                    {plural(toClear.length, "draft")} will be cleared · {money(toClear)}
                    {blocked.length > 0 ? ` · ${blocked.length} can't be cleared yet` : ""}
                  </h3>
                  {considered.length > 0 && (
                    <ul className="flex max-h-64 flex-col divide-y divide-charcoal/10 overflow-y-auto rounded-xl border border-charcoal/10">
                      {considered.map((u) => (
                        <li key={u.id} className={cn("px-3 py-2", u.block && "bg-status-attentionBg/60")} data-clear-row={u.number} data-clear-state={u.block ?? "clear"}>
                          <p className="flex flex-wrap justify-between gap-x-4">
                            <span>
                              <span className="font-medium">{u.number}</span> · {u.familyName} · {fmtWeek(u.week)}
                            </span>
                            <span className="tabular-nums">{formatCurrency(u.total)}</span>
                          </p>
                          <p className="text-xs text-charcoal/80">
                            {u.children.join(", ") || "No children"}
                            {u.flags.length ? ` · ${u.flags.join(" · ")}` : ""}
                          </p>
                          {u.block && (
                            <p className="text-xs font-medium text-charcoal">
                              Not cleared: {BLOCK_LABEL[u.block].toLowerCase()}. <span className="font-normal">{BLOCK_NEXT[u.block]}</span>
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {returnable.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-charcoal/10 px-3 py-2" data-clear-return>
                      <p>
                        {plural(returnable.length, "invoice")} {returnable.length === 1 ? "is" : "are"} approved, scheduled or failed. Returning {returnable.length === 1 ? "it" : "them"} to draft cancels the approval and any send time. Nothing is sent.
                      </p>
                      <button type="button" className="btn-secondary px-3 py-1.5" data-clear-return-btn disabled={working} onClick={toDraft}>
                        Return {returnable.length} to draft
                      </button>
                    </div>
                  )}
                </section>
              )}

              {scope && toClear.length > 0 && (
                <label className="flex flex-col gap-1.5">
                  <span className="font-medium">Reason (kept with each cleared draft, staff only)</span>
                  <input className="input" data-clear-reason maxLength={300} value={shownReason} onChange={(e) => { setReasonTouched(true); setReason(e.target.value); }} placeholder="e.g. Drafted before the holiday pause" />
                </label>
              )}
              {!pause && scope && toClear.length > 0 && (
                <p className="text-charcoal/80" data-clear-not-paused>
                  Fees aren&apos;t paused, so clearing these drafts doesn&apos;t stop the fees. <Link href="/finances/fees" className="font-medium text-lilac-700 underline-offset-4 hover:underline">Pause weekly fees first</Link> if these weeks shouldn&apos;t be charged.
                </p>
              )}
            </>
          )}
          {message && <p role="status" className="rounded-xl bg-status-readyBg px-3 py-2">{message}</p>}
          {error && (
            <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2" data-clear-error>
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn-primary" data-clear-confirm disabled={working || toClear.length === 0 || !shownReason.trim()} onClick={confirm}>
              {working ? "Clearing…" : toClear.length ? `Clear ${plural(toClear.length, "draft")}` : "Nothing to clear"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
