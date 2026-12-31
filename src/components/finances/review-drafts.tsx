"use client";

// Review drafts (p210): approve the selected service week's drafts, then
// issue them, as two separate, deliberate steps. Approval sends nothing and
// adds nothing to a family's balance. The exact drafts and amounts on screen
// are checked again on the server before anything happens.

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { StatusPill } from "@/components/ui/status-pill";
import { EmptyState } from "@/components/ui/empty-state";
import { approveReviewedDrafts, issueReviewedDrafts } from "@/lib/actions/weekly-fees";
import { fmtWeek, plural } from "@/lib/finance-format";
import { cn, formatCurrency } from "@/lib/utils";

export type ReviewRow = {
  id: string;
  number: string;
  week: string;
  stage: "draft" | "approved";
  billPayerId: string;
  familyName: string;
  children: string;
  total: number;
  /** email: emailed when issued · off: their invoice emails are switched off · none: no address on file. */
  email: "email" | "off" | "none";
  emailTo: string | null;
  /** Family credit already on the account: it goes onto the invoice when it's issued. */
  credit: number;
};

const sum = (rows: ReviewRow[]) => Math.round(rows.reduce((s, r) => s + r.total, 0) * 100) / 100;
const linkClass = "font-medium text-lilac-700 underline-offset-4 hover:underline";

export function ReviewDrafts({ rows, week, allWeeks, excluded, hidden }: { rows: ReviewRow[]; week: string; allWeeks: boolean; excluded: { checks: number; issued: number; noCharge: number; scheduled: number }; hidden: string[] }) {
  const router = useRouter();
  const busy = useRef(false);
  const drafts = useMemo(() => rows.filter((r) => r.stage === "draft"), [rows]);
  const approved = useMemo(() => rows.filter((r) => r.stage === "approved"), [rows]);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(rows.map((r) => r.id)));
  const [saving, setSaving] = useState<null | "approve" | "issue">(null);
  const [confirmIssue, setConfirmIssue] = useState(false);
  const [error, setError] = useState<{ message: string; changed?: string[] } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Array<{ label: string; tone: "ready" | "action"; lines: string[] }> | null>(null);

  const chosenDrafts = drafts.filter((r) => picked.has(r.id));
  const chosenApproved = approved.filter((r) => picked.has(r.id));
  const toEmail = chosenApproved.filter((r) => r.email === "email");
  const quiet = chosenApproved.filter((r) => r.email !== "email");
  const back = `/finances/fees?week=${week}`;
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const excludedParts = [excluded.checks ? plural(excluded.checks, "check") : "", excluded.issued ? `${excluded.issued} issued` : "", excluded.noCharge ? `${excluded.noCharge} no charge` : "", excluded.scheduled ? `${excluded.scheduled} scheduled` : ""].filter(Boolean);

  async function approve() {
    if (busy.current || !chosenDrafts.length) return;
    busy.current = true; setSaving("approve"); setError(null); setNotice(null); setOutcome(null);
    try {
      const r = await approveReviewedDrafts({ drafts: chosenDrafts.map((d) => ({ id: d.id, total: d.total, week: d.week })) });
      if (!r.ok) setError({ message: r.error, changed: r.changed });
      else if (!r.result.ok && !r.result.done.length) setError({ message: r.result.message, changed: [...r.result.failed, ...r.result.skipped].map((f) => `${f.number}: ${f.reason ?? "not approved"}`) });
      else {
        const left = [...r.result.failed, ...r.result.skipped];
        setNotice(`${plural(r.result.done.length, "draft")} approved. No email has gone out and nothing has been added to any family's balance.${left.length ? ` ${left.length} couldn't be approved: ${left.map((f) => `${f.number} (${f.reason ?? "skipped"})`).join("; ")}.` : ""}`);
      }
      router.refresh();
    } catch (e) {
      setError({ message: e instanceof Error ? e.message : "Nothing was approved. Try again." });
    } finally { busy.current = false; setSaving(null); }
  }

  async function issue() {
    if (busy.current || !chosenApproved.length) return;
    busy.current = true; setSaving("issue"); setError(null); setNotice(null);
    try {
      const r = await issueReviewedDrafts({ drafts: chosenApproved.map((d) => ({ id: d.id, total: d.total, week: d.week, email: d.email === "email" })) });
      if (!r.ok) setError({ message: r.error, changed: r.changed });
      else {
        const out: NonNullable<typeof outcome> = [];
        const name = (o: { number: string; reason?: string }) => `${o.number}${o.reason ? `: ${o.reason}` : ""}`;
        const emailedDone = r.emailed?.done ?? [], quietDone = r.withoutEmail?.done ?? [];
        if (emailedDone.length) out.push({ label: `${emailedDone.length} issued and emailed`, tone: "ready", lines: emailedDone.map(name) });
        if (quietDone.length) out.push({ label: `${quietDone.length} issued without email`, tone: "ready", lines: quietDone.map(name) });
        const queued = r.emailed?.queued ?? [];
        if (queued.length) out.push({ label: `${queued.length} will send within a few minutes`, tone: "ready", lines: queued.map(name) });
        const failed = [...(r.emailed?.failed ?? []), ...(r.withoutEmail?.failed ?? []), ...(r.emailed?.skipped ?? []), ...(r.withoutEmail?.skipped ?? [])];
        if (failed.length) out.push({ label: `${failed.length} not issued`, tone: "action", lines: failed.map(name) });
        setOutcome(out);
      }
      setConfirmIssue(false);
      router.refresh();
    } catch (e) {
      setError({ message: e instanceof Error ? e.message : "Nothing was issued. Try again." });
    } finally { busy.current = false; setSaving(null); }
  }

  const table = (list: ReviewRow[], caption: string) => (
    <table className="block w-full text-sm md:table" data-review-table={caption}>
      <caption className="sr-only">{caption}</caption>
      <thead className="hidden md:table-header-group">
        <tr className="border-b border-charcoal/10 text-left text-xs font-medium text-charcoal/70">
          <th scope="col" className="w-10 py-2.5 pl-5"><span className="sr-only">Include</span></th>
          <th scope="col" className="px-3 py-2.5 font-medium">Family</th>
          <th scope="col" className="px-3 py-2.5 font-medium">Invoice</th>
          <th scope="col" className="px-3 py-2.5 font-medium">Email preference</th>
          <th scope="col" className="px-5 py-2.5 text-right font-medium">{allWeeks ? "Family fee" : "This week"}</th>
        </tr>
      </thead>
      <tbody className="block md:table-row-group">
        {list.map((r) => (
          <tr key={r.id} data-review-row={r.familyName} className={cn("grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 border-b border-charcoal/10 px-4 py-3 last:border-b-0 md:table-row md:px-0 md:py-0", !picked.has(r.id) && "opacity-60")}>
            <td className="md:py-3 md:pl-5">
              <input type="checkbox" className="mt-0.5 h-5 w-5 rounded border-charcoal/30 accent-lilac-600 md:h-4 md:w-4" aria-label={`Include ${r.familyName}`} data-review-tick={r.familyName} checked={picked.has(r.id)} onChange={() => toggle(r.id)} />
            </td>
            <th scope="row" className="min-w-0 text-left font-normal md:px-3 md:py-3">
              <Link href={`/finances/clients/${r.billPayerId}`} className="font-semibold text-charcoal hover:underline">{r.familyName}</Link>
              <span className="block truncate text-charcoal/70">{r.children}{allWeeks ? ` · ${fmtWeek(r.week)}` : ""}</span>
            </th>
            <td className="row-start-1 col-start-3 text-right md:hidden"><span className="font-semibold tabular-nums text-charcoal">{formatCurrency(r.total)}</span></td>
            <td className="col-span-2 col-start-2 md:px-3 md:py-3">
              <Link href={`/finances/invoices?invoice=${r.id}`} className={cn(linkClass, "text-sm")}>{r.number}</Link>
              <span className="ml-2 md:ml-0 md:mt-1 md:block"><StatusPill tone={r.stage === "approved" ? "ready" : "neutral"}>{r.stage === "approved" ? "Approved" : "Draft"}</StatusPill></span>
            </td>
            <td className="col-span-2 col-start-2 text-charcoal md:px-3 md:py-3" data-review-email={r.email}>
              {r.email === "email" ? <>Email when issued<span className="block truncate text-xs text-charcoal/70">{r.emailTo}</span></> : r.email === "off" ? <>Issue without email<span className="block text-xs text-charcoal/70">Their invoice emails are switched off</span></> : <>Issue without email<span className="block text-xs text-charcoal/70">No email address on file</span></>}
              {r.credit > 0 && <span className="mt-1 block text-xs text-charcoal" data-review-credit>{formatCurrency(r.credit)} family credit goes onto this invoice when it&apos;s issued.</span>}
            </td>
            <td className="hidden whitespace-nowrap px-5 py-3 text-right md:table-cell"><span className="font-semibold tabular-nums text-charcoal">{formatCurrency(r.total)}</span></td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="flex flex-col gap-4 pb-24 md:pb-0" data-review-drafts>
      <dl className="grid gap-3 sm:grid-cols-3" data-review-summary>
        <div className="rounded-2xl border border-charcoal/10 bg-white px-4 py-3">
          <dt className="text-sm font-medium text-charcoal">Selected family fees</dt>
          <dd className="text-2xl font-semibold tabular-nums text-charcoal" data-review-total>{formatCurrency(sum([...chosenDrafts, ...chosenApproved]))}</dd>
          <dd className="text-xs text-charcoal/70">{allWeeks ? "Across all weeks shown" : `Service week ${fmtWeek(week)} only`}</dd>
        </div>
        <div className="rounded-2xl border border-charcoal/10 bg-white px-4 py-3">
          <dt className="text-sm font-medium text-charcoal">Selection</dt>
          <dd className="text-2xl font-semibold tabular-nums text-charcoal" data-review-selected>{chosenDrafts.length + chosenApproved.length} selected · {hidden.length} hidden</dd>
          <dd className="text-xs text-charcoal/70">{rows.length - chosenDrafts.length - chosenApproved.length > 0 ? `${rows.length - chosenDrafts.length - chosenApproved.length} unticked below` : "Everything listed below is included"}</dd>
        </div>
        <div className="rounded-2xl border border-charcoal/10 bg-white px-4 py-3">
          <dt className="text-sm font-medium text-charcoal">Excluded</dt>
          <dd className="text-base font-semibold text-charcoal" data-review-excluded>{excludedParts.length ? excludedParts.join(", ") : "None"}</dd>
          <dd className="text-xs text-charcoal/70">Families on hold, already issued or with nothing to charge are never in a review.</dd>
        </div>
      </dl>

      {hidden.length > 0 && (
        <div role="note" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal" data-review-hidden>
          <p className="font-medium">{plural(hidden.length, "draft")} you chose {hidden.length === 1 ? "isn't" : "aren't"} ready any more, so {hidden.length === 1 ? "it's" : "they're"} left out:</p>
          <ul className="mt-1 list-disc pl-5">{hidden.map((h) => <li key={h}>{h}</li>)}</ul>
        </div>
      )}
      {notice && <p role="status" className="rounded-xl bg-status-readyBg px-4 py-3 text-sm text-charcoal" data-review-notice>{notice}</p>}
      {outcome && (
        <div role="status" className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" data-review-outcome>
          {outcome.map((o) => (
            <div key={o.label} className="mb-1 last:mb-0">
              <p className="font-semibold"><span aria-hidden="true" className={cn("mr-2 inline-block h-2 w-2 rounded-full", o.tone === "ready" ? "bg-status-ready" : "bg-status-action")} />{o.label}</p>
              <p className="pl-4 text-charcoal/80">{o.lines.join(" · ")}</p>
            </div>
          ))}
          <p className="mt-2 text-charcoal/80">Issued invoices are now on the families&apos; accounts. Payments are matched separately in Payments.</p>
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal" data-review-error>
          <p className="font-medium">{error.message}</p>
          {error.changed && error.changed.length > 0 && <ul className="mt-1 list-disc pl-5">{error.changed.map((c) => <li key={c}>{c}</li>)}</ul>}
          <p className="mt-1"><button type="button" className={linkClass} onClick={() => router.refresh()}>Refresh this review</button></p>
        </div>
      )}

      {rows.length === 0 ? (
        <section className="rounded-2xl border border-charcoal/10 bg-white">
          <EmptyState title="No drafts are ready" description={excludedParts.length ? `Nothing is waiting for approval${allWeeks ? "" : " this week"}. Not in this review: ${excludedParts.join(", ")}.` : "There are no drafts waiting for approval."} />
        </section>
      ) : (
        <>
          {drafts.length > 0 && (
            <section aria-label="Drafts to approve" className="rounded-2xl border border-charcoal/10 bg-white" data-review-step="approve">
              <h2 className="border-b border-charcoal/10 px-4 py-3 text-base font-semibold text-charcoal sm:px-5">1. Approve {plural(drafts.length, "draft")}</h2>
              {table(drafts, "Drafts to approve")}
              <div className="border-t border-charcoal/10 px-4 py-3 text-sm text-charcoal sm:px-5" data-after-approval>
                <p className="font-medium">What happens after approval</p>
                <p className="mt-0.5 text-charcoal/80">Approving says these amounts are right. Approval alone sends no email and leaves {chosenDrafts.length === 2 ? "both invoices" : "the invoices"} off family balances. Issuing is the next step, and it&apos;s yours to press.</p>
              </div>
            </section>
          )}
          {approved.length > 0 && (
            <section aria-label="Approved, ready to issue" className="rounded-2xl border border-charcoal/10 bg-white" data-review-step="issue">
              <h2 className="border-b border-charcoal/10 px-4 py-3 text-base font-semibold text-charcoal sm:px-5">{drafts.length ? "2. " : ""}Issue {plural(approved.length, "approved invoice")}</h2>
              {table(approved, "Approved, ready to issue")}
              <div className="grid gap-3 border-t border-charcoal/10 px-4 py-3 text-sm text-charcoal sm:grid-cols-2 sm:px-5" data-issue-plan>
                <div><p className="font-medium">Ready to email ({toEmail.length})</p><p className="text-charcoal/80">{toEmail.length ? toEmail.map((r) => r.familyName).join(", ") : "None"}</p></div>
                <div><p className="font-medium">Ready to issue without email ({quiet.length})</p><p className="text-charcoal/80">{quiet.length ? quiet.map((r) => r.familyName).join(", ") : "None"}</p></div>
              </div>
              {confirmIssue && (
                <div className="border-t border-charcoal/10 bg-lilac-50 px-4 py-3 text-sm text-charcoal sm:px-5" data-confirm-issue>
                  <p className="font-medium">Issue {plural(chosenApproved.length, "invoice")} now?</p>
                  <p className="mt-0.5">{formatCurrency(sum(chosenApproved))} goes onto {chosenApproved.length === 1 ? "this family's balance" : "these families' balances"}. {toEmail.length ? `${plural(toEmail.length, "email")} will be sent` : "No email will be sent"}{quiet.length ? `; ${quiet.length} issued without email` : ""}. This can&apos;t be undone from here.</p>
                  <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row">
                    <button type="button" className="btn-secondary" disabled={saving !== null} onClick={() => setConfirmIssue(false)}>Not yet</button>
                    <button type="button" className="btn-primary" data-issue-confirm disabled={saving !== null} onClick={issue}>{saving === "issue" ? "Issuing…" : `Issue ${plural(chosenApproved.length, "invoice")}`}</button>
                  </div>
                </div>
              )}
              <p className="border-t border-charcoal/10 px-4 py-3 text-xs text-charcoal/70 sm:px-5">To schedule these for later, send yourself a test, or change one first, <Link href="/finances/invoices?status=approved" className={linkClass}>open them in Invoices</Link>.</p>
            </section>
          )}
        </>
      )}

      <aside className="rounded-2xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal sm:px-5" data-three-questions>
        <p className="font-medium">Three separate questions for every invoice</p>
        <ul className="mt-1 grid gap-x-6 gap-y-1 text-charcoal/80 sm:grid-cols-3">
          <li><span className="font-medium text-charcoal">Stage:</span> has it been issued?</li>
          <li><span className="font-medium text-charcoal">Email:</span> was an email sent?</li>
          <li><span className="font-medium text-charcoal">Payment:</span> is money still due?</li>
        </ul>
      </aside>

      {/* On a phone the two actions stay within reach at the bottom, side by side (like the save bar on Moments). */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-charcoal/10 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:static md:justify-end md:border-0 md:bg-transparent md:p-0 [&>*]:flex-1 md:[&>*]:flex-none" data-review-actions>
        <Link href={back} className="btn-secondary text-center" data-review-back>Back to this week</Link>
        {drafts.length > 0 ? (
          <button type="button" className="btn-primary" data-approve-drafts disabled={saving !== null || !chosenDrafts.length} onClick={approve}>{saving === "approve" ? "Approving…" : `Approve ${plural(chosenDrafts.length, "draft")}`}</button>
        ) : approved.length > 0 && !confirmIssue ? (
          <button type="button" className="btn-primary" data-issue-open disabled={saving !== null || !chosenApproved.length} onClick={() => { setError(null); setConfirmIssue(true); }}>Issue {plural(chosenApproved.length, "invoice")}…</button>
        ) : null}
      </div>
    </div>
  );
}
