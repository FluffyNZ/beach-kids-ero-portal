"use client";

// Fees → FamilyBoost: what to do next, one list of family accounts, and the
// detail behind it. Opening a review never approves, and approving never
// sends. Every count comes from the rows themselves (lib/familyboost/desk.ts).

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FilterChips, FinancePage } from "@/components/finances/finance-page";
import { FamilyBoostEmailPreview } from "@/components/finances/familyboost-preview";
import { ApprovePanel, Issue, NoteBox, OnePanel, SendPanel, StatusTag, zipHref, type Centre, type Note, type PanelProps } from "@/components/finances/familyboost-panels";
import { Avatar } from "@/components/ui/avatar";
import { AlertIcon, ArrowLeftIcon, ArrowRightIcon, CalendarIcon, CheckCircleIcon, ChevronDownIcon, ChevronRightIcon, DocumentIcon, MailIcon, SearchIcon } from "@/components/icons";
import type { Blocker, DeskRow, DeskSummary } from "@/lib/familyboost/desk";
import { cn, formatCurrency } from "@/lib/utils";

type Filter = "all" | "approve" | "review" | "delivery" | "none";
const FILTERS: Array<[Filter, string]> = [["all", "All"], ["approve", "To approve"], ["review", "Needs review"], ["delivery", "Delivery"], ["none", "No statement"]];
const PAGE = 10;
const AVATARS = ["bg-lilac-100", "bg-status-readyBg", "bg-status-attentionBg", "bg-sand-100"];
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const setParam = (changes: Record<string, string | null>) => {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(changes)) if (v) url.searchParams.set(k, v); else url.searchParams.delete(k);
  window.history.replaceState(window.history.state, "", url.toString());
};
const childNames = (r: DeskRow) => r.children.map((c) => c.name).join(", ") || "No charges";
const Method = ({ row }: { row: DeskRow }) => <span className="inline-flex items-center gap-2 text-sm text-charcoal">{row.method.kind === "email" ? <MailIcon className="h-4 w-4 shrink-0 text-charcoal/60" /> : <DocumentIcon className="h-4 w-4 shrink-0 text-charcoal/60" />}{row.method.label}</span>;

export type HistoryNote = { range: string; text: string; done: boolean };

export function FamilyBoostDesk({ quarterKey, quarterTitle, quarters, rows, summary, blockers, notYet, warning, canEdit, centre, show, search, history, historyNote, calculation }: {
  quarterKey: string;
  quarterTitle: string;
  quarters: Array<{ key: string; label: string }>;
  rows: DeskRow[];
  summary: DeskSummary;
  blockers: Blocker[];
  notYet: string | null;
  warning: string | null;
  canEdit: boolean;
  centre: Centre;
  show?: string;
  search?: string;
  /** Fees before Earlydesk (October–December 2026 only). */
  history: React.ReactNode;
  historyNote: HistoryNote | null;
  calculation: React.ReactNode;
}) {
  const router = useRouter();
  const first: Filter = summary.approve ? "approve" : summary.review ? "review" : summary.delivery ? "delivery" : "all";
  const asked = FILTERS.find(([k]) => k === show)?.[0];
  const [filter, setFilterState] = useState<Filter>(asked ?? first);
  const [query, setQueryState] = useState(search ?? "");
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [panel, setPanel] = useState<null | { kind: "approve" } | { kind: "send"; only?: string } | { kind: "one"; id: string }>(null);
  const [preview, setPreview] = useState<null | { family?: string }>(null);
  const [note, setNote] = useState<Note>(null);
  const [working, setWorking] = useState<string | null>(null);
  // On a phone the page opens on what needs doing; the list is one tap in.
  const [listOnPhone, setListOnPhone] = useState(Boolean(asked || search));
  const busy = useRef(false);
  const searchBox = useRef<HTMLInputElement>(null);

  const q = fold(query.trim());
  const inFilter = rows.filter((r) => filter === "all" || r.group === filter);
  const visible = inFilter.filter((r) => !q || fold(`${r.family} ${childNames(r)}`).includes(q));
  const pages = Math.max(1, Math.ceil(visible.length / PAGE)), at = Math.min(page, pages - 1);
  const onPage = visible.slice(at * PAGE, at * PAGE + PAGE);
  const chosen = rows.filter((r) => picked.has(r.id));
  const elsewhere = chosen.filter((r) => !onPage.some((x) => x.id === r.id)).length;
  const allPicked = visible.length > 0 && visible.every((r) => picked.has(r.id));
  // A batch is only ones with nothing to look at: anything else is approved from its own review.
  const batch = (chosen.some((r) => r.group === "approve") ? chosen : rows).filter((r) => r.group === "approve");
  const delivery = (only?: string) => (only ? rows.filter((r) => r.id === only) : chosen.some((r) => r.group === "delivery") ? chosen : rows).filter((r) => r.stored?.status === "approved" && r.group === "delivery");

  const setFilter = (f: Filter) => { setFilterState(f); setPicked(new Set()); setPage(0); setNote(null); setParam({ show: f }); };
  const setQuery = (v: string) => { setQueryState(v); setPage(0); setParam({ q: v.trim() || null }); };
  const openList = (f: Filter, focus = false) => { setFilter(f); setListOnPhone(true); if (focus) setTimeout(() => searchBox.current?.focus(), 50); else window.scrollTo({ top: 0 }); };
  const toggle = (ids: string[], on: boolean) => setPicked((was) => { const n = new Set(was); ids.forEach((i) => (on ? n.add(i) : n.delete(i))); return n; });
  const open = (p: NonNullable<typeof panel>) => { setNote(null); setPanel(p); };
  const close = () => setPanel(null);

  const run: PanelProps["run"] = async (label, fn) => {
    if (busy.current) return null;
    busy.current = true;
    setWorking(label);
    setNote(null);
    const r = await fn().catch(() => null);
    busy.current = false;
    setWorking(null);
    setNote(r ? { ok: r.ok, text: r.message, list: r.skipped.map((s) => (s.family ? `${s.family}: ${s.reason}` : s.reason)) } : { ok: false, text: "Earlydesk didn't hear back. Refresh the page to see what happened before trying again.", list: [] });
    setPicked(new Set());
    router.refresh();
    return r;
  };
  const shared: PanelProps = { quarterKey, quarterTitle, centre, canEdit, notYet, query: query.trim(), working, note, run, onPreview: (family) => setPreview({ family }), onClose: close };

  const main = summary.approve
    ? { label: `Review ${plural(batch.length, "statement")}`, go: () => open({ kind: "approve" }) }
    : summary.toSend || summary.toGive
      ? { label: "Review delivery", go: () => open({ kind: "send" }) }
      : summary.review
        ? { label: `Check ${plural(summary.review, "statement")}`, go: () => openList("review") }
        : null;
  const sentence = [
    summary.approve ? `${summary.approve} to approve` : summary.toSend ? `${summary.toSend} approved, not sent` : summary.toGive ? `${plural(summary.toGive, "PDF")} to give separately` : summary.all ? "Nothing to approve" : "No family was charged this quarter",
    summary.approve ? [summary.withEmail && `${summary.withEmail} with email`, summary.pdfOnly && `${summary.pdfOnly} PDF only`].filter(Boolean).join(", ") : "",
    summary.all ? `${summary.sent} sent` : "",
  ].filter(Boolean);
  const actions = (wide: boolean) => (
    <>
      <button type="button" className={cn("btn-secondary min-h-[44px]", !wide && "order-2 min-h-[48px] w-full text-base")} onClick={() => setPreview({})} data-fb-preview-email={wide ? "" : "phone"}>Preview email</button>
      {main && <button type="button" className={cn("btn-primary min-h-[44px]", !wide && "order-1 min-h-[48px] w-full text-base")} onClick={main.go} data-fb-main={wide ? "" : "phone"}>{main.label}</button>}
    </>
  );
  const one = panel?.kind === "one" ? rows.find((r) => r.id === panel.id) : undefined;
  const going = panel?.kind === "send" ? delivery(panel.only) : [];

  return (
    <FinancePage title="FamilyBoost" actions={<div className="hidden flex-wrap gap-2 md:flex">{actions(true)}</div>}>
      <div className={cn("-mt-3 flex flex-col gap-5", listOnPhone && "max-md:hidden")} data-fb-top>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <label className="relative w-full md:w-auto">
            <span className="sr-only">Quarter</span>
            <CalendarIcon className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-lilac-700" />
            <select className="input min-h-[46px] appearance-none pl-11 pr-10 text-base font-semibold md:w-auto" value={quarterKey} onChange={(e) => router.push(`/finances/familyboost?quarter=${e.target.value}`)} data-fb-quarter>
              {quarters.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
            </select>
            <ChevronDownIcon className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal/60" />
          </label>
          <p className="text-sm text-charcoal/80" data-fb-summary>{sentence.map((t, i) => <span key={t}>{i > 0 && <span className="px-2 text-charcoal/50" aria-hidden="true">·</span>}{t}</span>)}</p>
        </div>
        <div className="flex flex-col gap-2 md:hidden">{actions(false)}</div>
        {warning && <p role="alert" className="rounded-2xl border border-status-action/40 bg-status-actionBg px-5 py-4 text-sm text-charcoal" data-fb-warning>{warning}</p>}
        {notYet && summary.all > 0 && !warning && <p className="text-sm text-charcoal/80" data-fb-not-yet>{notYet}</p>}
        {!panel && <NoteBox note={note} />}
        {blockers.map((b) => (
          <section key={b.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-status-attention/40 bg-status-attentionBg px-5 py-4" data-fb-blocker={b.key}>
            <AlertIcon className="h-5 w-5 shrink-0 text-charcoal/80 max-md:hidden" />
            <div className="min-w-[14rem] flex-1"><h2 className="font-semibold text-charcoal">{b.title}</h2><p className="text-sm text-charcoal/80">{b.detail}</p></div>
            {b.key === "history" ? <a href="#before-earlydesk" className="btn-secondary min-h-[44px]">See those weeks</a>
              : b.key === "centre" ? <Link href="/settings#fees" className="btn-secondary min-h-[44px]">Open Settings</Link>
              : <button type="button" className="btn-secondary min-h-[44px] gap-2" onClick={() => openList("review")} data-fb-blocker-go={b.key}>{b.key === "drafts" ? `Review ${plural(rows.filter((r) => r.group === "review").reduce((n, r) => n + r.issues.filter((i) => i.kind === "not_issued").length, 0), "invoice")}` : "See them"} <ArrowRightIcon className="h-4 w-4" /></button>}
          </section>
        ))}
        {summary.all > 0 && (
          <nav aria-label="Statements" className="divide-y divide-charcoal/10 border-b border-charcoal/10 md:hidden" data-fb-phone-nav>
            {([["Find a family or child", null, () => openList("all", true)], ["To approve", summary.approve, () => openList("approve")], ["Needs review", summary.review, () => openList("review")], ["Delivery", summary.delivery, () => openList("delivery")], ["No statement", summary.none, () => openList("none")]] as Array<[string, number | null, () => void]>).map(([label, n, go]) => (
              <button key={label} type="button" onClick={go} className={cn("flex min-h-[52px] w-full items-center justify-between text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal", n === null ? "font-semibold text-lilac-700" : "text-charcoal")}>
                <span>{label}{n !== null && <span className="pl-3 tabular-nums text-charcoal/80">{n}</span>}</span><ChevronRightIcon className="h-4 w-4 text-charcoal/60" />
              </button>
            ))}
          </nav>
        )}
      </div>

      {summary.all > 0 && (
        <section aria-label="Family accounts" className={cn("flex flex-col gap-4", !listOnPhone && "max-md:hidden")} data-familyboost-statements>
          <button type="button" className="inline-flex min-h-[44px] items-center gap-2 self-start font-semibold text-lilac-700 md:hidden" onClick={() => setListOnPhone(false)} data-fb-phone-back><ArrowLeftIcon className="h-4 w-4" /> FamilyBoost</button>
          {listOnPhone && !panel && <div className="md:hidden"><NoteBox note={note} /></div>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <FilterChips label="Show" options={FILTERS.map(([value, label]) => ({ value, label, count: summary[value] }))} value={filter} onChange={setFilter} />
            <div className="relative w-full md:w-64">
              <label htmlFor="fb-search" className="sr-only">Find a family or child</label>
              <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal/60" />
              <input ref={searchBox} id="fb-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a family or child" className="input min-h-[44px] pl-9 md:min-h-[40px]" />
            </div>
          </div>
          {chosen.length > 0 && (
            <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-2xl border border-lilac-400 bg-lilac-50 px-4 py-2.5 text-sm" data-fb-bulk>
              <span className="mr-1 font-semibold text-charcoal" aria-live="polite">{chosen.length} selected{elsewhere ? ` (${elsewhere} not on this page)` : ""}</span>
              {chosen.some((r) => r.group === "approve") && <button type="button" className="btn-primary min-h-[44px]" onClick={() => open({ kind: "approve" })} data-fb-review-chosen>Review {plural(batch.length, "statement")}</button>}
              {chosen.some((r) => r.canSend && r.group === "delivery") && <button type="button" className="btn-primary min-h-[44px]" onClick={() => open({ kind: "send" })} data-fb-send-chosen>Review delivery</button>}
              <a href={zipHref(quarterKey, chosen.map((r) => r.id))} className="btn-secondary min-h-[44px]" data-fb-zip>Download ZIP</a>
              <button type="button" className="min-h-[44px] px-2 font-semibold text-lilac-700 hover:underline" onClick={() => setPicked(new Set())} data-fb-clear>Clear</button>
              {elsewhere > 0 && <details className="w-full"><summary className="cursor-pointer text-charcoal/80">See everyone selected</summary><p className="pt-1 text-charcoal" data-fb-chosen-names>{chosen.map((r) => r.family).join(", ")}</p></details>}
            </div>
          )}
          <div className="rounded-2xl border border-charcoal/10 bg-white">
            {visible.length === 0 ? (
              <p className="px-5 py-8 text-sm text-charcoal/80" data-fb-empty>{q ? <>No one here matches &ldquo;{query.trim()}&rdquo;. {filter !== "all" && <button type="button" className="font-semibold text-lilac-700 hover:underline" onClick={() => setFilter("all")}>Search everyone</button>}</> : filter === "approve" ? "Nothing waiting to be approved." : filter === "review" ? "Nothing needs a look." : filter === "delivery" ? "Nothing approved yet." : "No one here."}</p>
            ) : (
              <>
                <table className="w-full text-sm max-md:hidden">
                  <thead>
                    <tr className="border-b border-charcoal/10 text-left text-[13px] font-semibold text-charcoal/80">
                      <th scope="col" className="w-12 py-3 pl-5"><input type="checkbox" className="h-4 w-4 accent-lilac-600" checked={allPicked} aria-label={`Select all ${visible.length}`} onChange={() => toggle(visible.map((r) => r.id), !allPicked)} data-fb-tick-all /></th>
                      <th scope="col" className="px-3 py-3">Family account</th>
                      <th scope="col" className="px-3 py-3 text-right">Net fees</th>
                      <th scope="col" className="px-3 py-3 lg:pl-10">Delivery method</th>
                      <th scope="col" className="px-3 py-3">Status</th>
                      <th scope="col" className="px-3 py-3 pr-5"><span className="sr-only">Review</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-charcoal/10">
                    {onPage.map((r) => (
                      <tr key={r.id} className={picked.has(r.id) ? "bg-lilac-50/70" : "hover:bg-lilac-50/50"} data-fb-row={r.family}>
                        <td className="py-3 pl-5"><input type="checkbox" className="h-4 w-4 accent-lilac-600" checked={picked.has(r.id)} aria-label={`Select ${r.family}`} onChange={(e) => toggle([r.id], e.target.checked)} data-fb-tick={r.family} /></td>
                        <td className="px-3 py-3">
                          <span className="flex items-center gap-3"><Avatar name={r.family} className={cn("h-9 w-9", AVATARS[r.family.length % AVATARS.length])} /><span className="min-w-0"><span className="block font-semibold text-charcoal">{r.family}</span><span className="block text-charcoal/70">{childNames(r)}</span></span></span>
                          <Reason row={r} quarterKey={quarterKey} query={query.trim()} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-charcoal" data-fb-net>{formatCurrency(r.net)}{r.provisional && <span className="block text-xs font-normal text-charcoal/70">Provisional</span>}</td>
                        <td className="px-3 py-3 lg:pl-10"><Method row={r} /></td>
                        <td className="px-3 py-3"><StatusTag row={r} />{r.status.note && <span className="mt-1 block max-w-[17rem] break-words text-xs text-charcoal/70" data-fb-note>{r.status.note}</span>}</td>
                        <td className="px-3 py-3 pr-5 text-right"><button type="button" className="inline-flex min-h-[40px] items-center gap-2 rounded-lg px-1 font-semibold text-lilac-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal" onClick={() => open({ kind: "one", id: r.id })} aria-label={`Review ${r.family}`} data-fb-review={r.family}>Review <ChevronRightIcon /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ul className="divide-y divide-charcoal/10 md:hidden" data-fb-cards>
                  {onPage.map((r) => (
                    <li key={r.id} className={cn("flex gap-1 p-3", picked.has(r.id) && "bg-lilac-50/70")} data-fb-card={r.family}>
                      <label className="flex h-11 w-9 shrink-0 items-center"><input type="checkbox" className="h-5 w-5 accent-lilac-600" checked={picked.has(r.id)} aria-label={`Select ${r.family}`} onChange={(e) => toggle([r.id], e.target.checked)} /></label>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-charcoal">{r.family}</p><p className="text-sm text-charcoal/70">{childNames(r)}</p>
                        <dl className="mt-2 grid grid-cols-[6.5rem_1fr] items-start gap-y-1.5 text-sm">
                          <dt className="text-charcoal/70">Net fees</dt><dd className="font-semibold tabular-nums">{formatCurrency(r.net)}{r.provisional && <span className="font-normal text-charcoal/70"> provisional</span>}</dd>
                          <dt className="text-charcoal/70">Delivery</dt><dd><Method row={r} /></dd>
                          <dt className="text-charcoal/70">Status</dt><dd><StatusTag row={r} />{r.status.note && <span className="mt-1 block break-words text-xs text-charcoal/70">{r.status.note}</span>}</dd>
                        </dl>
                        <Reason row={r} quarterKey={quarterKey} query={query.trim()} />
                        <button type="button" className="mt-1 flex min-h-[44px] w-full items-center justify-between font-semibold text-lilac-700" onClick={() => open({ kind: "one", id: r.id })} aria-label={`Review ${r.family}`}>Review <ChevronRightIcon /></button>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-charcoal/10 px-5 py-2.5 text-sm">
                  <span className="text-charcoal/70" data-fb-range>{at * PAGE + 1}–{at * PAGE + onPage.length} of {plural(visible.length, filter === "none" || filter === "all" ? "account" : "statement")}</span>
                  {pages > 1 && (
                    <span className="flex gap-5">
                      {at > 0 && <button type="button" className="inline-flex min-h-[44px] items-center gap-2 font-semibold text-lilac-700 hover:underline" onClick={() => setPage(at - 1)} data-fb-prev><ArrowLeftIcon className="h-4 w-4" /> Back</button>}
                      {at < pages - 1 && <button type="button" className="inline-flex min-h-[44px] items-center gap-2 font-semibold text-lilac-700 hover:underline" onClick={() => setPage(at + 1)} data-fb-next>Next <ArrowRightIcon className="h-4 w-4" /></button>}
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        </section>
      )}

      <div className={cn("flex flex-col gap-4", listOnPhone && "max-md:hidden")}>
        {historyNote && <BeforeEarlydesk note={historyNote}>{history}</BeforeEarlydesk>}
        <details className="group text-sm" data-fb-how>
          <summary className="inline-flex min-h-[44px] cursor-pointer list-none items-center gap-2 font-semibold text-lilac-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal [&::-webkit-details-marker]:hidden">How fees are calculated <ChevronDownIcon className="h-4 w-4 transition-transform group-open:rotate-180" /></summary>
          <div className="flex max-w-3xl flex-col gap-2 pb-2 text-charcoal/80">{calculation}</div>
        </details>
      </div>

      {panel?.kind === "approve" && <ApprovePanel {...shared} rows={batch} onEdit={() => { const ids = batch.map((r) => r.id); close(); setFilterState("approve"); setListOnPhone(true); setPicked(new Set(ids)); }} onDelivery={() => { setFilter("delivery"); setListOnPhone(true); open({ kind: "send" }); }} />}
      {panel?.kind === "send" && <SendPanel {...shared} rows={going.filter((r) => r.canSend && !r.unsafeRepeat && (panel.only || !r.stored?.scheduledFor))} paper={going.filter((r) => r.method.kind === "pdf")} blocked={going.filter((r) => r.method.kind === "email" && (!r.canSend || r.unsafeRepeat))} />}
      {one && <OnePanel key={one.id} {...shared} row={one} onSend={() => open({ kind: "send", only: one.id })} />}
      {preview && <FamilyBoostEmailPreview quarterKey={quarterKey} initialFamily={preview.family} families={rows.filter((r) => r.group !== "none").map((r) => ({ id: r.id, label: r.family }))} onClose={() => setPreview(null)} />}
    </FinancePage>
  );
}

/** In the list: the first thing in the way, with its link. The rest is in Review. */
function Reason({ row: r, quarterKey, query }: { row: DeskRow; quarterKey: string; query: string }) {
  if (r.group !== "review") return null;
  const drafts = r.issues.filter((i) => i.kind === "not_issued");
  if (drafts.length) {
    return (
      <ul className="mt-2 flex flex-col gap-1 text-sm md:pl-12" data-fb-reasons={r.family}>
        {drafts.map((d) => (
          <li key={d.invoice!.id} className="text-charcoal/80">
            Draft {d.invoice!.number} · {formatCurrency(d.invoice!.amount)} ·{" "}
            <Link href={`/finances/invoices?invoice=${encodeURIComponent(d.invoice!.id)}&fb=${quarterKey}${query ? `&fbq=${encodeURIComponent(query)}` : ""}`} className="inline-flex min-h-[32px] items-center font-semibold text-lilac-700 hover:underline max-md:min-h-[44px]" data-fb-row-draft={d.invoice!.number}>Open draft</Link>
          </li>
        ))}
      </ul>
    );
  }
  const issue = r.issues.find((i) => i.level !== "warn");
  return <div className="mt-2 max-w-[26rem] text-charcoal/80 md:pl-12" data-fb-reasons={r.family}>{r.changes.length ? <p className="text-sm">{r.changes[0]}</p> : issue && <Issue issue={issue} quarterKey={quarterKey} query={query} />}</div>;
}

/** One dated row once it's all confirmed; open, with what's left, until then. */
function BeforeEarlydesk({ note, children }: { note: HistoryNote; children: React.ReactNode }) {
  const [open, setOpen] = useState(!note.done);
  useEffect(() => {
    const look = () => { if (window.location.hash === "#before-earlydesk") setOpen(true); };
    look();
    window.addEventListener("hashchange", look);
    return () => window.removeEventListener("hashchange", look);
  }, []);
  return (
    <section id="before-earlydesk" className="scroll-mt-4" data-fb-before>
      <h2>
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex min-h-[60px] w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border border-charcoal/10 bg-white px-5 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal" data-fb-before-toggle>
          {note.done ? <CheckCircleIcon className="h-5 w-5 shrink-0 text-status-ready" /> : <AlertIcon className="h-5 w-5 shrink-0 text-charcoal/80" />}
          <span className="font-semibold text-charcoal max-md:flex-1">Fees before Earlydesk</span>
          <span className="text-sm font-normal text-charcoal/80 max-md:order-3 max-md:w-full md:flex-1">{note.range} · {note.text}</span>
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-lilac-700">{open ? "Hide" : "View"}<span className="max-md:sr-only"> details</span> <ChevronDownIcon className={cn("h-4 w-4 transition-transform", open && "rotate-180")} /></span>
        </button>
      </h2>
      {open && <div className="mt-3 flex flex-col gap-4">{children}</div>}
    </section>
  );
}
