"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { applyTransition, undoTransition, type TransitionResult } from "@/lib/actions/finance-transition";
import { fmtDate, fmtDateTime, plural } from "@/lib/finance-format";
import { formatCurrency, cn } from "@/lib/utils";
import type { TransitionRun } from "@/lib/data/finance-transition";

export type ApplySummary = {
  fingerprint: string;
  weeks: Array<{ week: string; count: number; total: number }>;
  createCount: number;
  createTotal: number;
  setAsideCount: number;
  setAsideTotal: number;
  leftAlone: string[];
  waiting: Array<{ familyName: string; week: string; why: "decision" | "confirm" }>;
  dueDays: number;
};

const RUN_LABEL: Record<TransitionRun["status"], string> = { applying: "Didn't finish", applied: "Applied", failed: "Failed — nothing kept", undone: "Undone" };

/** The only part of Starting balances that can change anything: create the
 * historical invoices as shown (after ticking that they've been reviewed
 * and confirming), and undo a run. */
export function TransitionApply({ summary, ready, runs }: { summary: ApplySummary; ready: boolean; runs: TransitionRun[] }) {
  const router = useRouter();
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [undoing, setUndoing] = useState<string | null>(null);
  const [result, setResult] = useState<TransitionResult | null>(null);
  const nothing = summary.createCount === 0 && summary.setAsideCount === 0;

  async function run(action: () => Promise<TransitionResult>) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setResult(null);
    try {
      const r = await action();
      setResult(r);
      setConfirming(false);
      setUndoing(null);
      setReviewed(false);
      router.refresh();
    } catch (err) {
      setResult({ ok: false, message: err instanceof Error ? err.message : "Something went wrong. Refresh to see what was changed, if anything." });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="tr-apply" className="rounded-2xl border border-charcoal/10 bg-white px-5 py-4 text-sm text-charcoal" data-transition-apply>
      <h2 id="tr-apply" className="text-base font-semibold">
        Apply the starting balances
      </h2>

      {result && (
        <p role={result.ok ? "status" : "alert"} data-transition-result className={cn("mt-2 rounded-xl px-3 py-2", result.ok ? "bg-status-readyBg" : "border border-status-action/40 bg-status-actionBg")}>
          {result.message}
        </p>
      )}

      {!ready ? (
        <p className="mt-2 rounded-xl border border-status-attention/40 bg-status-attentionBg px-3 py-2" data-transition-not-ready>
          Applying needs a database update first: run <code>supabase/migrations/0100_finance_transition_runs.sql</code> in the Supabase SQL Editor. Until then this page is a preview only.
        </p>
      ) : nothing ? (
        <p className="mt-2 text-charcoal/80" data-transition-nothing>
          There&apos;s nothing to create or set aside right now{summary.waiting.length ? ` — ${plural(summary.waiting.length, "family week")} still waiting on a fee to confirm or your decision` : ""}.
        </p>
      ) : (
        <>
          <ul className="mt-2 list-disc pl-5">
            <li>
              <span className="font-medium">
                Create {plural(summary.createCount, "historical invoice")} totalling {formatCurrency(summary.createTotal)}
              </span>{" "}
              ({summary.weeks.map((w) => `week of ${fmtDate(w.week)}: ${w.count} for ${formatCurrency(w.total)}`).join("; ")}). They count as owed straight away, are dated today and due in {summary.dueDays} days, and are <span className="font-medium">not emailed</span>.
            </li>
            {summary.setAsideCount > 0 && (
              <li>
                Set aside {plural(summary.setAsideCount, "unpaid invoice")} from before the start date ({formatCurrency(summary.setAsideTotal)}). They stay in the list as void and are no longer owed.
              </li>
            )}
            {summary.leftAlone.length > 0 && <li>Left alone for your review (payments are matched to them): {summary.leftAlone.join(", ")}.</li>}
            {summary.waiting.length > 0 && (
              <li>
                Not created yet: {summary.waiting.map((w) => `${w.familyName} (week of ${fmtDate(w.week)} — ${w.why === "decision" ? "needs your decision" : "fee to confirm"})`).join("; ")}. Apply again for those afterwards.
              </li>
            )}
            <li>No statements are sent, and nothing in Xero is changed. A family already invoiced for a week is skipped, so nothing is duplicated.</li>
          </ul>
          {!confirming ? (
            <div className="mt-3 flex flex-col gap-2">
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-charcoal/30 accent-lilac-600" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} data-transition-reviewed />
                <span>I&apos;ve reviewed the figures on this page and approve them.</span>
              </label>
              <div>
                <button type="button" className="btn-primary" disabled={!reviewed || saving} onClick={() => setConfirming(true)} data-transition-create>
                  Create {plural(summary.createCount, "historical invoice")}…
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex flex-col gap-2 rounded-xl border border-charcoal/10 bg-canvas p-3" data-transition-confirm>
              <p>
                Create {plural(summary.createCount, "invoice")} for {formatCurrency(summary.createTotal)} now, without emailing anyone? A backup copy is kept and the run can be undone below.
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" className="btn-secondary" disabled={saving} onClick={() => setConfirming(false)}>
                  Cancel
                </button>
                <button type="button" className="btn-primary" disabled={saving} onClick={() => run(() => applyTransition(summary.fingerprint))} data-transition-confirm-go>
                  {saving ? "Creating…" : `Create ${summary.createCount} now`}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {runs.length > 0 && (
        <div className="mt-4 border-t border-charcoal/10 pt-3" data-transition-runs>
          <h3 className="text-sm font-semibold">Runs so far</h3>
          <ul className="mt-1 divide-y divide-charcoal/10">
            {runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-transition-run={r.status}>
                <span>
                  {fmtDateTime(r.createdAt)} · <span className="font-medium">{RUN_LABEL[r.status]}</span> · {plural(r.createdCount, "invoice")} created ({formatCurrency(r.createdTotal)})
                  {r.setAsideCount ? `, ${r.setAsideCount} set aside` : ""}
                  {r.undoneAt ? ` · undone ${fmtDateTime(r.undoneAt)}` : ""}
                  {r.error && r.status === "failed" ? <span className="block text-xs text-charcoal/70">{r.error}</span> : null}
                </span>
                {(r.status === "applied" || r.status === "applying") &&
                  (undoing === r.id ? (
                    <span className="flex flex-wrap items-center gap-2">
                      <span>Void this run&apos;s invoices and restore what it set aside?</span>
                      <button type="button" className="btn-secondary px-3 py-1" disabled={saving} onClick={() => setUndoing(null)}>
                        Cancel
                      </button>
                      <button type="button" className="btn-danger px-3 py-1" disabled={saving} onClick={() => run(() => undoTransition(r.id))} data-transition-undo-go>
                        {saving ? "Undoing…" : "Undo this run"}
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="btn-secondary px-3 py-1" disabled={saving} onClick={() => setUndoing(r.id)} data-transition-undo>
                      Undo…
                    </button>
                  ))}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
