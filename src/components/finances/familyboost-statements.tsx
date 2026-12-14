"use client";

// The quarter's FamilyBoost statements: one row per family. Preview or
// download any statement, send yourself a test, and — once the quarter has
// ended — approve (which numbers it), schedule or send. Nothing goes to a
// family without you confirming the list first.

import { Fragment, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cn, formatCurrency } from "@/lib/utils";
import { SearchField, FilterChips } from "@/components/finances/finance-page";
import { approveFamilyBoostStatements, scheduleFamilyBoostStatements, sendFamilyBoostStatements, sendFamilyBoostTest } from "@/lib/actions/familyboost";
import { listFamilyTestAddresses } from "@/lib/actions/family-comms";

export type StatementRow = {
  billPayerId: string;
  family: string;
  email: string | null;
  children: Array<{ name: string; fees: number; subsidies: number; net: number; weeks: number }>;
  fees: number;
  subsidies: number;
  net: number;
  /** Today's figures: ready, something to sort out, or nothing to claim. */
  status: "ready" | "review" | "no_fees";
  issues: Array<{ level: "block" | "warn"; text: string }>;
  /** The approved statement, if any. */
  stored: { number: string; status: "approved" | "sent"; issued: string; scheduledFor: string | null; sentAt: string | null; sentTo: string | null; lastError: string | null; replaces: string | null; net: number } | null;
  changed: boolean;
  history: Array<{ id: string; number: string; sentAt: string | null }>;
};

type Filter = "all" | "ready" | "review" | "approved" | "sent" | "no_fees";
const nzWhen = (iso: string) => new Intl.DateTimeFormat("en-NZ", { timeZone: "Pacific/Auckland", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const nzDay = (iso: string) => new Intl.DateTimeFormat("en-NZ", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));

function shown(r: StatementRow): { key: string; label: string; tone: "ready" | "attention" | "muted" | "action" | "done"; note?: string } {
  if (r.stored?.status === "sent") return { key: "sent", label: r.changed ? "Sent · changed since" : "Sent", tone: r.changed ? "attention" : "done", note: `${r.stored.number}${r.stored.sentAt ? ` · ${nzWhen(r.stored.sentAt)}` : ""}${r.stored.sentTo ? ` · ${r.stored.sentTo}` : ""}` };
  if (r.stored?.status === "approved") {
    if (r.stored.lastError) return { key: "failed", label: "Failed", tone: "action", note: `${r.stored.number} · ${r.stored.lastError}` };
    if (r.changed) return { key: "changed", label: "Changed since approved", tone: "attention", note: r.stored.number };
    if (r.stored.scheduledFor) return { key: "scheduled", label: "Scheduled", tone: "ready", note: `${r.stored.number} · ${nzWhen(r.stored.scheduledFor)}` };
    return { key: "approved", label: "Approved", tone: "ready", note: r.stored.number };
  }
  if (r.status === "ready") return { key: "ready", label: "Ready", tone: "ready" };
  if (r.status === "review") return { key: "review", label: "Needs review", tone: "attention" };
  return { key: "no_fees", label: "No fees", tone: "muted" };
}
const TONE = { ready: "bg-status-readyBg text-status-ready", done: "bg-lilac-100 text-charcoal", attention: "bg-status-attentionBg text-charcoal", action: "bg-status-actionBg text-status-action", muted: "bg-charcoal/5 text-charcoal/70" };

export function FamilyBoostStatements({ quarterKey, quarters, rows, ended, endLabel, storedReady }: { quarterKey: string; quarters: Array<{ key: string; label: string }>; rows: StatementRow[]; ended: boolean; endLabel: string; storedReady: boolean }) {
  const router = useRouter();
  const busy = useRef(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [addresses, setAddresses] = useState<string[]>([]);
  const [testTo, setTestTo] = useState("");
  const [when, setWhen] = useState("");
  const [confirm, setConfirm] = useState<null | "send" | "schedule">(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string; list?: string[] } | null>(null);
  const [working, setWorking] = useState<string | null>(null);

  useEffect(() => {
    if (!ticked.size || addresses.length) return;
    listFamilyTestAddresses().then((a) => {
      setAddresses(a);
      setTestTo(a[0] ?? "");
    });
  }, [ticked.size, addresses.length]);

  const q = query.trim().toLowerCase();
  const matchesFilter = (r: StatementRow) => {
    const s = shown(r).key;
    if (filter === "all") return true;
    if (filter === "approved") return s === "approved" || s === "scheduled" || s === "failed" || s === "changed";
    return s === filter;
  };
  const visible = rows.filter((r) => matchesFilter(r) && (!q || r.family.toLowerCase().includes(q) || r.children.some((c) => c.name.toLowerCase().includes(q))));
  const allTicked = visible.length > 0 && visible.every((r) => ticked.has(r.billPayerId));
  const tickedRows = rows.filter((r) => ticked.has(r.billPayerId));
  const canApprove = tickedRows.filter((r) => r.status === "ready" && (!r.stored || r.changed));
  const approvedTicked = tickedRows.filter((r) => r.stored?.status === "approved" && !r.changed);
  const sendable = approvedTicked.filter((r) => r.email);
  const pdf = (id: string, download = false) => `/finances/familyboost/statement?quarter=${encodeURIComponent(quarterKey)}&family=${encodeURIComponent(id)}${download ? "&download=1" : ""}`;
  const zipHref = `/finances/familyboost/zip?quarter=${encodeURIComponent(quarterKey)}&families=${tickedRows.map((r) => r.billPayerId).join(",")}`;
  const count = (f: Filter) => rows.filter((r) => { const s = shown(r).key; return f === "all" || (f === "approved" ? ["approved", "scheduled", "failed", "changed"].includes(s) : s === f); }).length;
  const options: Array<{ value: Filter; label: string; count: number }> = [
    { value: "all", label: "All", count: count("all") },
    { value: "ready", label: "Ready", count: count("ready") },
    { value: "review", label: "Needs review", count: count("review") },
    { value: "approved", label: "Approved", count: count("approved") },
    { value: "sent", label: "Sent", count: count("sent") },
    { value: "no_fees", label: "No fees", count: count("no_fees") },
  ];

  async function run(label: string, fn: () => Promise<{ ok: boolean; message: string; skipped?: Array<{ family: string; reason: string }> }>) {
    if (busy.current) return;
    busy.current = true;
    setWorking(label);
    setNotice(null);
    const res = await fn();
    busy.current = false;
    setWorking(null);
    setConfirm(null);
    setNotice({ ok: res.ok, text: res.message, list: (res.skipped ?? []).map((s) => (s.family ? `${s.family}: ${s.reason}` : s.reason)) });
    router.refresh();
  }

  async function sendTests() {
    const ids = tickedRows.map((r) => r.billPayerId).slice(0, 10);
    await run("test", async () => {
      const errors: string[] = [];
      for (const id of ids) {
        const res = await sendFamilyBoostTest(quarterKey, id, testTo);
        if (!res.success) errors.push(res.error);
      }
      return errors.length ? { ok: false, message: errors.join(" ") } : { ok: true, message: `${ids.length} test${ids.length === 1 ? "" : "s"} sent to ${testTo}, marked [Test]. Nothing was sent to any family.` };
    });
  }

  return (
    <section aria-label="FamilyBoost statements" className="flex flex-col rounded-2xl border border-charcoal/10 bg-white" data-familyboost-statements>
      <div className="flex flex-col gap-3 border-b border-charcoal/10 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm text-charcoal">
            Quarter
            <select className="input" value={quarterKey} onChange={(e) => router.push(`/finances/familyboost?quarter=${e.target.value}`)} data-fb-quarter>
              {quarters.map((qq) => (
                <option key={qq.key} value={qq.key}>
                  {qq.label}
                </option>
              ))}
            </select>
          </label>
          <SearchField id="fb-search" label="Search" value={query} onChange={setQuery} placeholder="Family or child" />
        </div>
        <FilterChips label="Show" options={options} value={filter} onChange={setFilter} />

        {ticked.size > 0 && (
          <div className="flex flex-col gap-2 rounded-xl bg-lilac-50/70 px-3 py-3 text-sm" data-fb-bulk>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-charcoal">{ticked.size} ticked</span>
              <button
                type="button"
                className="btn-primary"
                disabled={!ended || !storedReady || !canApprove.length || Boolean(working)}
                title={!ended ? `Statements can be approved after ${endLabel}` : !storedReady ? "Needs the 0108 update" : undefined}
                onClick={() => run("approve", () => approveFamilyBoostStatements(quarterKey, canApprove.map((r) => r.billPayerId)))}
                data-fb-approve
              >
                {working === "approve" ? "Approving…" : `Approve ${canApprove.length || ""}`.trim()}
              </button>
              <button type="button" className="btn-secondary" disabled={!sendable.length || Boolean(working)} onClick={() => setConfirm("send")} data-fb-send>
                Send {sendable.length || ""}…
              </button>
              <button type="button" className="btn-secondary" disabled={!approvedTicked.length || Boolean(working)} onClick={() => setConfirm("schedule")} data-fb-schedule>
                Schedule…
              </button>
              <a href={zipHref} className="btn-secondary" data-fb-zip>
                Download ZIP
              </a>
              <button type="button" className="text-sm font-medium text-lilac-700 hover:underline" onClick={() => { setTicked(new Set()); setConfirm(null); }}>
                Clear
              </button>
            </div>
            {!ended && <p className="text-xs text-charcoal/70">Approving and sending open after {endLabel}, when the quarter has ended. Until then you can preview, download and test.</p>}
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-xs text-charcoal/80">
                Send a test to
                <select className="input" value={testTo} onChange={(e) => setTestTo(e.target.value)} data-fb-test-to>
                  {addresses.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="btn-secondary" disabled={Boolean(working) || !testTo} onClick={sendTests} data-fb-test>
                {working === "test" ? "Sending…" : "Send test email to myself"}
              </button>
            </div>
            {confirm === "send" && (
              <div className="flex flex-col gap-2 rounded-xl border border-charcoal/10 bg-white p-3" data-fb-confirm-send>
                <p className="font-medium text-charcoal">
                  Email {sendable.length} FamilyBoost statement{sendable.length === 1 ? "" : "s"} to {sendable.length === 1 ? "this family" : "these families"} now?
                </p>
                <ul className="text-sm text-charcoal/80">
                  {sendable.map((r) => (
                    <li key={r.billPayerId}>
                      {r.family} · {r.email} · {r.stored!.number} · {formatCurrency(r.stored!.net)}
                    </li>
                  ))}
                </ul>
                {approvedTicked.length > sendable.length && <p className="text-xs text-charcoal/70">{approvedTicked.length - sendable.length} without an email address won&apos;t be sent — download theirs instead.</p>}
                <div className="flex gap-2">
                  <button type="button" className="btn-primary" disabled={Boolean(working)} onClick={() => run("send", () => sendFamilyBoostStatements(quarterKey, sendable.map((r) => r.billPayerId)))} data-fb-confirm-send-go>
                    {working === "send" ? "Sending…" : `Send ${sendable.length}`}
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => setConfirm(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {confirm === "schedule" && (
              <div className="flex flex-col gap-2 rounded-xl border border-charcoal/10 bg-white p-3" data-fb-confirm-schedule>
                <p className="font-medium text-charcoal">Schedule {approvedTicked.length} approved statement{approvedTicked.length === 1 ? "" : "s"} to be emailed</p>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="flex flex-col gap-1 text-xs text-charcoal/80">
                    Send at (NZ time)
                    <input type="datetime-local" className="input" value={when} onChange={(e) => setWhen(e.target.value)} data-fb-when />
                  </label>
                  <button type="button" className="btn-primary" disabled={!when || Boolean(working)} onClick={() => run("schedule", () => scheduleFamilyBoostStatements(quarterKey, approvedTicked.map((r) => r.billPayerId), new Date(when).toISOString()))} data-fb-confirm-schedule-go>
                    Schedule
                  </button>
                  <button type="button" className="btn-secondary" disabled={Boolean(working)} onClick={() => run("unschedule", () => scheduleFamilyBoostStatements(quarterKey, approvedTicked.map((r) => r.billPayerId), null))} data-fb-unschedule>
                    Unschedule
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => setConfirm(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {notice && (
          <div role={notice.ok ? "status" : "alert"} className={notice.ok ? "rounded-xl bg-status-readyBg px-3 py-2 text-sm text-charcoal" : "rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal"} data-fb-notice>
            {notice.text}
            {notice.list && notice.list.length > 0 && (
              <ul className="mt-1 list-disc pl-5 text-xs">
                {notice.list.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="px-5 py-6 text-sm text-charcoal/70">No family has been charged anything in this quarter yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-charcoal/10 text-left text-xs font-medium text-charcoal/70">
                <th scope="col" className="w-10 py-2.5 pl-5 pr-1">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-charcoal/30 accent-lilac-600"
                    checked={allTicked}
                    aria-label={`Tick all ${visible.length} shown`}
                    onChange={() =>
                      setTicked((t) => {
                        const n = new Set(t);
                        if (allTicked) visible.forEach((r) => n.delete(r.billPayerId));
                        else visible.forEach((r) => n.add(r.billPayerId));
                        return n;
                      })
                    }
                    data-fb-tick-all
                  />
                </th>
                <th scope="col" className="px-3 py-2.5">Family account</th>
                <th scope="col" className="px-3 py-2.5">Children</th>
                <th scope="col" className="px-3 py-2.5 text-right">Total fees</th>
                <th scope="col" className="px-3 py-2.5 text-right">Subsidies and discounts</th>
                <th scope="col" className="px-3 py-2.5 text-right">Net fees</th>
                <th scope="col" className="px-3 py-2.5">Status</th>
                <th scope="col" className="px-3 py-2.5 pr-5 text-right">Statement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/10">
              {visible.map((r) => {
                const blocks = r.issues.filter((i) => i.level === "block");
                const warns = r.issues.filter((i) => i.level === "warn");
                const isOpen = open === r.billPayerId;
                const st = shown(r);
                return (
                  <Fragment key={r.billPayerId}>
                    <tr className={ticked.has(r.billPayerId) ? "bg-lilac-50/60" : "hover:bg-lilac-50"} data-fb-row={r.family}>
                      <td className="w-10 py-2.5 pl-5 pr-1 align-top">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-charcoal/30 accent-lilac-600"
                          checked={ticked.has(r.billPayerId)}
                          aria-label={`Tick ${r.family}`}
                          onChange={() =>
                            setTicked((t) => {
                              const n = new Set(t);
                              if (n.has(r.billPayerId)) n.delete(r.billPayerId);
                              else n.add(r.billPayerId);
                              return n;
                            })
                          }
                          data-fb-tick={r.family}
                        />
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <span className="font-medium text-charcoal">{r.family}</span>
                        {!r.email && <span className="block text-xs text-charcoal/70">No email address</span>}
                      </td>
                      <td className="px-3 py-2.5 align-top text-charcoal">{r.children.map((c) => c.name).join(", ") || "—"}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right align-top tabular-nums">{formatCurrency(r.fees)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right align-top tabular-nums">{r.subsidies ? `−${formatCurrency(r.subsidies)}` : "—"}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right align-top font-semibold tabular-nums">{formatCurrency(r.net)}</td>
                      <td className="px-3 py-2.5 align-top">
                        <span className={cn("inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold", TONE[st.tone])} data-fb-status={st.key}>
                          {st.label}
                        </span>
                        {st.note && <span className="mt-0.5 block text-xs text-charcoal/70" data-fb-note>{st.note}</span>}
                        {(r.issues.length > 0 || r.history.length > 0) && (
                          <button type="button" className="text-xs font-medium text-lilac-700 hover:underline" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.billPayerId)} data-fb-issues-toggle={r.family}>
                            {blocks.length ? `${blocks.length} to sort out` : warns.length ? `${warns.length} to check` : "Earlier versions"}
                          </button>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 pr-5 text-right align-top">
                        <a href={pdf(r.billPayerId)} target="_blank" rel="noreferrer" className="font-medium text-lilac-700 hover:underline" data-fb-preview={r.family}>
                          Preview PDF
                        </a>
                        <span className="text-charcoal/30"> · </span>
                        <a href={pdf(r.billPayerId, true)} className="font-medium text-lilac-700 hover:underline" data-fb-download={r.family}>
                          Download
                        </a>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td />
                        <td colSpan={7} className="px-3 pb-3 pr-5">
                          <ul className="flex flex-col gap-1 text-sm" data-fb-issues={r.family}>
                            {[...blocks, ...warns].map((i, n) => (
                              <li key={n} className={i.level === "block" ? "text-status-action" : "text-charcoal/80"}>
                                {i.level === "block" ? "To sort out: " : "Check: "}
                                {i.text}
                              </li>
                            ))}
                          </ul>
                          {r.changed && r.stored && (
                            <p className="mt-1 text-sm text-charcoal" data-fb-changed>
                              The figures have changed since {r.stored.number} was {r.stored.status === "sent" ? "sent" : "approved"} ({formatCurrency(r.stored.net)} then, {formatCurrency(r.net)} now). Approving again issues a corrected statement that replaces it{r.stored.status === "sent" ? "; send it so the family has the right one" : ""}.
                            </p>
                          )}
                          {r.history.length > 0 && (
                            <p className="mt-1 text-xs text-charcoal/70" data-fb-history>
                              Earlier versions:{" "}
                              {r.history.map((h, i) => (
                                <Fragment key={h.id}>
                                  {i ? ", " : ""}
                                  <a className="text-lilac-700 hover:underline" target="_blank" rel="noreferrer" href={`/finances/familyboost/statement?quarter=${encodeURIComponent(quarterKey)}&family=${encodeURIComponent(r.billPayerId)}&statement=${h.id}`}>
                                    {h.number}
                                  </a>
                                  {h.sentAt ? ` (sent ${nzDay(h.sentAt)})` : " (not sent)"}
                                </Fragment>
                              ))}
                            </p>
                          )}
                          {r.children.length > 0 && (
                            <p className="mt-2 text-xs text-charcoal/70">
                              {r.children.map((c) => `${c.name}: ${formatCurrency(c.fees)} fees − ${formatCurrency(c.subsidies)} = ${formatCurrency(c.net)} (${c.weeks} weeks)`).join(" · ")}
                            </p>
                          )}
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
    </section>
  );
}
