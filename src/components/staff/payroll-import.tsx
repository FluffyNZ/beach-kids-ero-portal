"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { applyLeaveRefresh, applyStaffReview, previewLeaveRefresh, previewStaffReview, publishPayrollImport, type ApplyResult, type PreviewResult } from "@/lib/actions/payroll";
import { LEAVE_FIELDS, parseCsv, suggestColumns, type ColumnMap, type LeaveField } from "@/lib/payroll/leave-csv";
import type { BalanceFigures, Plan, PlanRow } from "@/lib/payroll/smartly";
import { fmtDays, fmtHours, fmtPayDate, fmtWeeks } from "@/lib/payroll/format";
import type { ImportSummary } from "@/lib/data/payroll";
import { StatusPill } from "@/components/ui/status-pill";
import { cn } from "@/lib/utils";

// Staff → Import from Smartly. The file is read in the browser and sent
// once to work out a preview; it's never stored. Nothing changes until the
// rows are approved, and staff see nothing until the import is published.

type Mode = "review" | "refresh";

const annualText = (f: BalanceFigures) => (f.annual_reported ? `${fmtWeeks(f.annual_balance_weeks)}${f.annual_equivalent_hours !== null ? ` (${fmtHours(f.annual_equivalent_hours)})` : ""}` : "Not reported");
const sickText = (f: BalanceFigures) => (f.sick_reported ? fmtDays(f.sick_balance_days) : "Not reported");

function Change({ from, to }: { from: string; to: string }) {
  return (
    <span>
      <span className="text-charcoal/60 line-through decoration-charcoal/30">{from}</span> <span aria-hidden="true">→</span> <span className="font-medium">{to}</span>
    </span>
  );
}

function RowDetail({ r }: { r: PlanRow }) {
  const b = r.balance;
  return (
    <div className="flex flex-col gap-0.5 text-sm">
      {r.name && (
        <span data-plan-name>
          Name: <Change from={r.name.from} to={r.name.to} />
        </span>
      )}
      {r.start && (
        <span data-plan-start={r.start.kind}>
          Started: <Change from={r.start.from ? fmtPayDate(r.start.from) : "blank"} to={fmtPayDate(r.start.to)} />
        </span>
      )}
      {r.link === "new" && <span className="text-charcoal/70">Link to Smartly code {r.code}</span>}
      {b && b.kind !== "same" && (
        <span data-plan-balance={b.kind}>
          {b.kind === "correction" && b.previous ? (
            <>
              Annual: <Change from={annualText(b.previous)} to={annualText(b.figures)} /> · Sick: <Change from={sickText(b.previous)} to={sickText(b.figures)} />
            </>
          ) : (
            <>
              Annual: {annualText(b.figures)} · Sick: {sickText(b.figures)}
            </>
          )}
          {b.olderThanCurrent && <span className="block text-xs text-charcoal/70">Newer figures (to {fmtPayDate(b.olderThanCurrent)}) stay current; these are kept as history.</span>}
        </span>
      )}
      {r.notes.map((n, i) => (
        <span key={i} className={cn("text-xs", r.status === "held" ? "text-status-action" : "text-status-attention")} data-plan-note>
          {n}
        </span>
      ))}
    </div>
  );
}

function PlanView({
  plan,
  importedBefore,
  read,
  onApply,
}: {
  plan: Plan;
  importedBefore: string | null;
  read?: { noFigures: string[]; periodFromFile: string | null };
  onApply: (approved: Array<{ code: string; fingerprint: string }>, confirmEmployer: boolean) => Promise<ApplyResult>;
}) {
  const ready = plan.rows.filter((r) => r.status === "ready");
  const check = plan.rows.filter((r) => r.status === "check");
  const held = plan.rows.filter((r) => r.status === "held");
  const unchanged = plan.rows.filter((r) => r.status === "unchanged");
  const [allReady, setAllReady] = useState(true);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [employerOk, setEmployerOk] = useState(false);
  const [result, setResult] = useState<ApplyResult | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const approved = [...(allReady ? ready : []), ...check.filter((r) => ticked.has(r.code))].map((r) => ({ code: r.code, fingerprint: r.fingerprint }));
  const c = plan.counts;

  if (result?.ok) return <Imported result={result} />;

  return (
    <div className="flex flex-col gap-4" data-plan>
      <div className="rounded-xl bg-lilac-50 px-4 py-3 text-sm text-charcoal">
        <p className="font-semibold" data-plan-period>
          {plan.kind === "staff_review" ? "Confirmed staff review" : "Leave balances refresh"} · figures to {fmtPayDate(plan.periodEnd)}
          {plan.printedOn ? ` · printed ${fmtPayDate(plan.printedOn)}` : ""}
        </p>
        <p className="mt-1 text-charcoal/80" data-plan-summary>
          {[
            c.fill && `${c.fill} Started ${c.fill === 1 ? "date" : "dates"} to fill`,
            c.correct && `${c.correct} to correct`,
            c.names && `${c.names} name ${c.names === 1 ? "correction" : "corrections"}`,
            c.newLinks && `${c.newLinks} to link to Smartly`,
            c.balancesNew && `${c.balancesNew} new ${c.balancesNew === 1 ? "balance" : "balances"}`,
            c.balancesCorrected && `${c.balancesCorrected} balance ${c.balancesCorrected === 1 ? "correction" : "corrections"}`,
            c.held && `${c.held} held`,
            c.unchanged && `${c.unchanged} unchanged`,
          ]
            .filter(Boolean)
            .join(" · ") || "Nothing to change."}
        </p>
        {importedBefore && <p className="mt-1 text-charcoal/70" data-plan-before>This exact file was imported on {new Date(importedBefore).toLocaleDateString("en-NZ")}. Anything already there is shown as unchanged.</p>}
      </div>

      {plan.blocked && (
        <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm" data-plan-blocked>
          {plan.blocked}
        </p>
      )}

      {!plan.blocked && plan.employer.needsConfirm && (
        <label className="flex items-start gap-2 rounded-xl border border-charcoal/15 px-4 py-3 text-sm" data-plan-employer>
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-charcoal" checked={employerOk} onChange={(e) => setEmployerOk(e.target.checked)} />
          <span>
            <span className="font-medium">{plan.employer.file}</span> is this centre&apos;s payroll employer in Smartly. Later files must be for the same employer.
          </span>
        </label>
      )}

      {ready.length > 0 && (
        <section className="card overflow-hidden" data-plan-group="ready">
          <label className="flex items-center gap-2 border-b border-charcoal/10 bg-canvas px-4 py-3 text-sm font-semibold">
            <input type="checkbox" className="h-4 w-4 accent-charcoal" checked={allReady} onChange={(e) => setAllReady(e.target.checked)} data-plan-all-ready />
            Approve these {ready.length} together
          </label>
          <ul className="divide-y divide-charcoal/10">
            {ready.map((r) => (
              <li key={r.code} className="grid grid-cols-[6rem_1fr] gap-3 px-4 py-3 sm:grid-cols-[6rem_12rem_1fr]" data-plan-row={r.code}>
                <span className="font-mono text-sm">{r.code}</span>
                <span className="text-sm font-medium">{r.profileName}</span>
                <RowDetail r={r} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {check.length > 0 && (
        <section className="card overflow-hidden" data-plan-group="check">
          <p className="border-b border-charcoal/10 bg-status-attentionBg px-4 py-3 text-sm font-semibold">Check these first: tick each one you want to import</p>
          <ul className="divide-y divide-charcoal/10">
            {check.map((r) => (
              <li key={r.code} className="grid grid-cols-[2rem_6rem_1fr] gap-3 px-4 py-3 sm:grid-cols-[2rem_6rem_12rem_1fr]" data-plan-row={r.code}>
                <input
                  type="checkbox"
                  aria-label={`Import ${r.profileName}`}
                  className="mt-0.5 h-4 w-4 accent-charcoal"
                  checked={ticked.has(r.code)}
                  onChange={(e) => setTicked((s) => { const n = new Set(s); if (e.target.checked) n.add(r.code); else n.delete(r.code); return n; })}
                  data-plan-tick
                />
                <span className="font-mono text-sm">{r.code}</span>
                <span className="text-sm font-medium">{r.profileName}</span>
                <RowDetail r={r} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {held.length > 0 && (
        <section className="card overflow-hidden" data-plan-group="held">
          <p className="border-b border-charcoal/10 bg-status-actionBg px-4 py-3 text-sm font-semibold">Held: these can&apos;t be imported until the profile or file is fixed</p>
          <ul className="divide-y divide-charcoal/10">
            {held.map((r) => (
              <li key={r.code} className="grid grid-cols-[6rem_1fr] gap-3 px-4 py-3 sm:grid-cols-[6rem_12rem_1fr]" data-plan-row={r.code}>
                <span className="font-mono text-sm">{r.code}</span>
                <span className="text-sm font-medium">{r.fileName}</span>
                <RowDetail r={r} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {(plan.unlinked.length > 0 || (read?.noFigures.length ?? 0) > 0) && (
        <section className="card px-4 py-3 text-sm" data-plan-unlinked>
          <p className="font-semibold">Left out</p>
          <ul className="mt-1 list-disc pl-5 text-charcoal/80">
            {plan.unlinked.map((u) => (
              <li key={u.code}>
                Code <span className="font-mono">{u.code}</span> isn&apos;t linked to anyone in Earlydesk. {u.hint ?? "Link people with the confirmed staff review file; a refresh never adds anyone."}
              </li>
            ))}
            {read?.noFigures.map((code) => (
              <li key={code}>
                Code <span className="font-mono">{code}</span> has no leave figures in this file (nothing recorded, not zero).
              </li>
            ))}
          </ul>
        </section>
      )}

      {unchanged.length > 0 && (
        <details className="text-sm text-charcoal/70" data-plan-group="unchanged">
          <summary className="cursor-pointer">{unchanged.length} already up to date</summary>
          <p className="mt-1">{unchanged.map((r) => r.profileName ?? r.code).join(", ")}</p>
        </details>
      )}

      {result && !result.ok && (
        <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm" data-plan-error>
          {result.error}
        </p>
      )}

      {!plan.blocked && (ready.length > 0 || check.length > 0) && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <span className="text-xs text-charcoal/70">Only the ticked rows change. Staff see nothing until you publish.</span>
          <button
            type="button"
            className="btn-primary"
            disabled={pending || approved.length === 0 || (plan.employer.needsConfirm && !employerOk)}
            onClick={() =>
              start(async () => {
                const r = await onApply(approved, employerOk);
                setResult(r);
                if (r.ok) router.refresh();
              })
            }
            data-plan-apply
          >
            {pending ? "Importing…" : `Import ${approved.length} ${approved.length === 1 ? "row" : "rows"}`}
          </button>
        </div>
      )}
    </div>
  );
}

function Imported({ result }: { result: Extract<ApplyResult, { ok: true }> }) {
  const [state, setState] = useState<"idle" | "busy" | "published" | string>("idle");
  const router = useRouter();
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-status-ready/30 bg-status-readyBg px-4 py-4 text-sm" data-plan-done>
      <p className="font-semibold">
        Imported {result.rows} {result.rows === 1 ? "row" : "rows"}
        {result.profileChanges ? ` (${result.profileChanges} profile ${result.profileChanges === 1 ? "change" : "changes"})` : ""}.
      </p>
      {state === "published" ? (
        <p data-plan-published>Published. Each person now sees their own figures in My leave.</p>
      ) : (
        <>
          <p>Staff can&apos;t see these figures yet. Check a few profiles (Staff → a person → Leave), then publish.</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary"
              disabled={state === "busy"}
              onClick={async () => {
                setState("busy");
                const r = await publishPayrollImport(result.importId);
                setState(r.ok ? "published" : r.error);
                router.refresh();
              }}
              data-plan-publish
            >
              Publish to staff
            </button>
            <Link href="/staff" className="btn-secondary">
              Check profiles first
            </Link>
          </div>
          {state !== "idle" && state !== "busy" && <p role="alert">{state}</p>}
        </>
      )}
    </div>
  );
}

export function PayrollImport({ imports, employer, csvColumns, today }: { imports: ImportSummary[]; employer: string | null; csvColumns: Record<string, string> | null; today: string }) {
  const [mode, setMode] = useState<Mode>(employer ? "refresh" : "review");
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [columns, setColumns] = useState<ColumnMap>({});
  const [periodEnd, setPeriodEnd] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();

  const headers = useMemo(() => (mode === "refresh" && file ? parseCsv(file.text)[0] ?? [] : []), [mode, file]);

  const choose = async (f: File | undefined) => {
    setPreview(null);
    if (!f) return setFile(null);
    if (f.size > 2_000_000) return setPreview({ ok: false, errors: ["That file is too large."] });
    const text = await f.text();
    setFile({ name: f.name, text });
    if (mode === "review") start(async () => setPreview(await previewStaffReview(text)));
    else {
      const h = parseCsv(text)[0] ?? [];
      const saved = csvColumns && Object.values(csvColumns).every((v) => h.includes(v)) ? (csvColumns as ColumnMap) : null;
      setColumns(saved ?? suggestColumns(h));
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="card p-4 sm:p-5" data-import-history>
        <h2 className="text-base font-semibold text-charcoal">Imports</h2>
        {imports.length === 0 ? (
          <p className="mt-1 text-sm text-charcoal/70">Nothing imported yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-charcoal/10 text-sm">
            {imports.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-import-row={i.id}>
                <span>
                  <span className="font-medium">{i.kind === "staff_review" ? "Staff review" : "Leave refresh"}</span> · figures to {fmtPayDate(i.periodEnd)} · {i.rows} {i.rows === 1 ? "row" : "rows"} · approved {new Date(i.approvedAt).toLocaleDateString("en-NZ")}
                </span>
                {i.publishedAt ? (
                  <StatusPill tone="ready">Published</StatusPill>
                ) : (
                  <span className="flex items-center gap-2">
                    <StatusPill tone="attention">Not published</StatusPill>
                    <button
                      type="button"
                      className="btn-secondary px-3 py-1"
                      onClick={async () => {
                        await publishPayrollImport(i.id);
                        router.refresh();
                      }}
                      data-import-publish={i.id}
                    >
                      Publish to staff
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="What to import">
        {(
          [
            ["review", "Confirmed staff review (.json)"],
            ["refresh", "Refresh leave balances (.csv)"],
          ] as Array<[Mode, string]>
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            className={cn("rounded-full border px-4 py-2 text-sm font-medium", mode === m ? "border-charcoal bg-charcoal text-white" : "border-charcoal/15 bg-white text-charcoal hover:bg-lilac-50")}
            onClick={() => {
              setMode(m);
              setFile(null);
              setPreview(null);
            }}
            data-import-mode={m}
          >
            {label}
          </button>
        ))}
      </div>

      <section className="card flex flex-col gap-4 p-4 sm:p-5">
        <div>
          <h2 className="text-base font-semibold text-charcoal">{mode === "review" ? "Confirmed staff review" : "Refresh leave balances"}</h2>
          <p className="mt-0.5 text-sm text-charcoal/70">
            {mode === "review"
              ? "Links each person to their Smartly code, fills or corrects Started and any confirmed name spelling, and records their leave balances. Only the people in the file are changed; nobody is added."
              : "After each Smartly payroll: the Leave Balances CSV. Only people already linked are updated, only their balances (never names or dates)."}
          </p>
        </div>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Choose the file</span>
          <input type="file" accept={mode === "review" ? ".json,application/json" : ".csv,text/csv"} className="text-sm" onChange={(e) => void choose(e.target.files?.[0])} data-import-file />
          <span className="text-xs text-charcoal/70">It&apos;s read on this page to show the changes. Earlydesk doesn&apos;t keep the file.</span>
        </label>

        {mode === "refresh" && file && headers.length > 0 && (
          <div className="flex flex-col gap-3" data-import-columns>
            <p className="text-sm font-medium">Which column holds each figure? (Remembered for next time.)</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {LEAVE_FIELDS.map((f) => (
                <label key={f.key} className="flex flex-col gap-1 text-sm">
                  <span>
                    {f.label}
                    {f.required ? " *" : ""}
                  </span>
                  <select className="input" value={columns[f.key] ?? ""} onChange={(e) => setColumns((c) => ({ ...c, [f.key]: e.target.value || undefined }))} data-import-column={f.key}>
                    <option value="">Not in this file</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            {!columns.period_end && (
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Pay period end date *</span>
                <input type="date" className="input w-auto" max={today} value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} data-import-period />
              </label>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                className="btn-primary"
                disabled={pending || !columns.code || (!columns.period_end && !periodEnd)}
                onClick={() => start(async () => setPreview(await previewLeaveRefresh({ text: file.text, columns: columns as Record<LeaveField, string>, periodEnd: periodEnd || null })))}
                data-import-preview
              >
                {pending ? "Checking…" : "Preview changes"}
              </button>
            </div>
          </div>
        )}

        {pending && !preview && <p className="text-sm text-charcoal/70">Checking the file…</p>}
        {preview && !preview.ok && (
          <div role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm" data-import-errors>
            <p className="font-medium">This file can&apos;t be imported:</p>
            <ul className="list-disc pl-5">
              {preview.errors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          </div>
        )}
        {preview && preview.ok && file && (
          <PlanView
            key={preview.sha}
            plan={preview.plan}
            importedBefore={preview.importedBefore}
            read={preview.read}
            onApply={(approved, confirmEmployer) =>
              mode === "review"
                ? applyStaffReview({ text: file.text, approved, confirmEmployer })
                : applyLeaveRefresh({ text: file.text, columns, periodEnd: periodEnd || null, approved })
            }
          />
        )}
      </section>
    </div>
  );
}
