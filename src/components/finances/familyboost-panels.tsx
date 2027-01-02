"use client";

// The panels on Fees → FamilyBoost: one family's statement, approving a batch,
// and emailing approved ones. Approving and sending are separate steps, and
// each panel names exactly who it's about before anything happens.

import { Fragment, useState } from "react";
import Link from "next/link";
import { Drawer } from "@/components/ui/drawer";
import { FamilyBoostTest } from "@/components/finances/familyboost-preview";
import { ArrowRightIcon, ChevronRightIcon } from "@/components/icons";
import type { DeskRow, DeskTone } from "@/lib/familyboost/desk";
import type { StatementIssue } from "@/lib/familyboost/statement";
import { approveFamilyBoostStatements, confirmFamilyBoostRecipient, scheduleFamilyBoostStatements, sendFamilyBoostStatements, type FamilyBoostBulkResult } from "@/lib/actions/familyboost";
import { cn, formatCurrency } from "@/lib/utils";

export type Centre = { name: string; address: string | null; licenceNumber: string | null; gstNumber: string | null };
export type Note = { ok: boolean; text: string; list: string[] } | null;
export type PanelProps = {
  quarterKey: string;
  quarterTitle: string;
  centre: Centre;
  canEdit: boolean;
  /** Why nothing can be approved yet (the quarter hasn't ended, or something couldn't be read). */
  notYet: string | null;
  query: string;
  working: string | null;
  note: Note;
  run: (label: string, fn: () => Promise<FamilyBoostBulkResult>) => Promise<FamilyBoostBulkResult | null>;
  onPreview: (familyId: string) => void;
  onClose: () => void;
};

const TONE: Record<DeskTone, string> = { lilac: "bg-lilac-100 text-lilac-700", ready: "bg-status-readyBg text-status-ready", attention: "bg-status-attentionBg text-charcoal", action: "bg-status-actionBg text-status-action", muted: "bg-charcoal/5 text-charcoal/80" };
export function StatusTag({ row }: { row: DeskRow }) {
  return <span className={cn("inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold", TONE[row.status.tone])} data-fb-status={row.status.key}>{row.status.label}</span>;
}

const days = (start: string, end: string) => {
  const f = (iso: string, month: boolean) => new Intl.DateTimeFormat("en-NZ", { timeZone: "UTC", day: "numeric", ...(month ? { month: "short" } : {}) }).format(new Date(`${iso}T12:00:00Z`));
  return start === end ? f(start, true) : `${f(start, start.slice(5, 7) !== end.slice(5, 7))}–${f(end, true)}`;
};
export const pdfHref = (quarterKey: string, id: string, extra = "") => `/finances/familyboost/statement?quarter=${encodeURIComponent(quarterKey)}&family=${encodeURIComponent(id)}${extra}`;
export const zipHref = (quarterKey: string, ids: string[]) => `/finances/familyboost/zip?quarter=${encodeURIComponent(quarterKey)}&families=${ids.map(encodeURIComponent).join(",")}`;
const LINK = "font-semibold text-lilac-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal";

/** One thing to sort out, with the way straight to it. */
export function Issue({ issue, quarterKey, query }: { issue: StatementIssue; quarterKey: string; query: string }) {
  const v = issue.invoice;
  const open = v && `/finances/invoices?invoice=${encodeURIComponent(v.id)}&fb=${quarterKey}${query ? `&fbq=${encodeURIComponent(query)}` : ""}`;
  if (v && issue.kind === "not_issued") {
    return (
      <div className="flex flex-col gap-1 rounded-xl border border-charcoal/10 bg-white p-3" data-fb-draft={v.number}>
        <p className="font-semibold text-charcoal">Draft {v.number}</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
          <dt className="text-charcoal/70">Service dates</dt><dd className="text-charcoal">{days(v.start, v.end)}</dd>
          <dt className="text-charcoal/70">Amount</dt><dd className="tabular-nums text-charcoal">{formatCurrency(v.amount)}</dd>
          <dt className="text-charcoal/70">On this statement</dt><dd className="text-charcoal">Not counted yet. {v.effect > 0 ? `Issuing it adds ${formatCurrency(v.effect)}.` : "Issuing it adds nothing."}</dd>
        </dl>
        {v.effect === 0 && <p className="text-sm text-charcoal/70">{v.waived ? "The week is set to no charge." : "It comes to $0.00."} That may be on purpose, so check it and issue or void it yourself.</p>}
        <Link href={open!} className={cn(LINK, "inline-flex min-h-[44px] items-center gap-1 self-start")} data-fb-open-draft={v.number}>Open draft <ArrowRightIcon className="h-4 w-4" /></Link>
      </div>
    );
  }
  const elsewhere = issue.kind === "unverified" ? { href: "#before-earlydesk", label: "Go to those weeks" } : issue.kind === "centre" ? { href: "/settings#fees", label: "Open Settings" } : open ? { href: open, label: `Open ${v!.number}` } : null;
  return (
    <p className="text-sm text-charcoal">
      {issue.text} {elsewhere && <Link href={elsewhere.href} className={LINK}>{elsewhere.label}</Link>}
    </p>
  );
}

/** A row that opens to show more. */
function Disclosure({ label, children, attr, open = false }: { label: string; children: React.ReactNode; attr: string; open?: boolean }) {
  return (
    <details className="group border-b border-charcoal/10" open={open} data-fb-more={attr}>
      <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 font-semibold text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal [&::-webkit-details-marker]:hidden">
        {label}
        <ChevronRightIcon className="h-4 w-4 shrink-0 text-charcoal/60 transition-transform group-open:rotate-90" />
      </summary>
      <div className="pb-4">{children}</div>
    </details>
  );
}

export function NoteBox({ note }: { note: Note }) {
  if (!note) return null;
  return (
    <div role={note.ok ? "status" : "alert"} className={cn("rounded-xl px-3.5 py-2.5 text-sm text-charcoal", note.ok ? "bg-status-readyBg" : "border border-status-action/40 bg-status-actionBg")} data-fb-notice>
      {note.text}
      {note.list.length > 0 && <ul className="mt-1 list-disc pl-5">{note.list.map((t, i) => <li key={i}>{t}</li>)}</ul>}
    </div>
  );
}

/** A count and what it means, as on the review screen. */
function Tally({ n, title, detail }: { n: number; title: string; detail: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex h-10 min-w-10 items-center justify-center rounded-xl bg-lilac-100 px-2 font-semibold tabular-nums text-lilac-700">{n}</span>
      <div>
        <p className="font-semibold text-charcoal">{title}</p>
        <p className="text-sm text-charcoal/70">{detail}</p>
      </div>
    </div>
  );
}

const Said = ({ children }: { children: React.ReactNode }) => <p className="rounded-xl bg-lilac-50 px-3.5 py-3 text-sm text-lilac-700">{children}</p>;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const PRIMARY = "btn-primary min-h-[48px] w-full text-base";
const SECOND = "btn-secondary min-h-[48px] w-full text-base";

function OnEvery({ centre }: { centre: Centre }) {
  return (
    <div className="rounded-xl border border-charcoal/10 px-3.5 py-3 text-sm" data-fb-centre>
      <p className="font-semibold text-charcoal">Check these against your licence</p>
      <p className="mt-0.5 text-charcoal/80">{[centre.name, centre.address ?? "No service address"].join(" · ")}<br />{[centre.licenceNumber ? `Licence ${centre.licenceNumber}` : "No licence number", centre.gstNumber && `GST ${centre.gstNumber}`].filter(Boolean).join(" · ")}</p>
      <p className="mt-0.5 text-charcoal/70">They&apos;re printed on every statement and fixed once it&apos;s approved. <Link href="/settings#fees" className={LINK}>Change in Settings</Link></p>
    </div>
  );
}

/** Review statements: who's in the batch, then approve. Nothing is emailed from here. */
export function ApprovePanel({ rows, onEdit, onDelivery, ...p }: PanelProps & { rows: DeskRow[]; onEdit: () => void; onDelivery: () => void }) {
  const [approved, setApproved] = useState<FamilyBoostBulkResult | null>(null);
  const email = rows.filter((r) => r.method.kind === "email"), paper = rows.filter((r) => r.method.kind === "pdf");
  const total = rows.reduce((n, r) => n + r.net, 0);
  async function go() {
    const r = await p.run("approve", () => approveFamilyBoostStatements(p.quarterKey, rows.map((x) => x.id)));
    if (r?.done.length) setApproved(r);
  }
  if (approved) {
    return (
      <Drawer open onRequestClose={p.onClose} title={`${plural(approved.done.length, "statement")} approved`} description={p.quarterTitle}
        footer={<div className="flex flex-col gap-2"><button type="button" className={PRIMARY} onClick={onDelivery} data-fb-to-delivery>Review delivery</button><button type="button" className={SECOND} onClick={p.onClose}>Done</button></div>}>
        <div className="flex flex-col gap-4" data-fb-approved>
          <NoteBox note={p.note} />
          <Said>Each has its number and its final PDF. Nothing has been emailed: choose when to send them from Delivery.</Said>
          <ul className="divide-y divide-charcoal/10 text-sm">{approved.done.map((d) => <li key={d.number} className="flex justify-between gap-3 py-2"><span>{d.family}</span><span className="tabular-nums text-charcoal/70">{d.number}</span></li>)}</ul>
        </div>
      </Drawer>
    );
  }
  return (
    <Drawer open onRequestClose={p.onClose} title="Review statements" description={p.quarterTitle}
      footer={p.canEdit ? <button type="button" className={PRIMARY} disabled={Boolean(p.working) || !rows.length || Boolean(p.notYet)} onClick={go} data-fb-approve>{p.working === "approve" ? "Approving…" : `Approve ${plural(rows.length, "statement")}`}</button> : undefined}>
      <div className="flex flex-col gap-5" data-fb-review-batch>
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-lg font-semibold text-charcoal" data-fb-selected-count>{rows.length} selected</p>
          <button type="button" className={cn(LINK, "min-h-[44px] text-sm")} onClick={onEdit} data-fb-edit-selection>Edit selection</button>
        </div>
        <NoteBox note={p.note} />
        {email.length > 0 && <Tally n={email.length} title="Email after approval" detail="Check addresses and attachments." />}
        {paper.length > 0 && <Tally n={paper.length} title="PDF only" detail={paper.length === 1 ? "No email address. Download after approval." : "No email address. Download theirs after approval."} />}
        <div className="border-t border-charcoal/10">
          <Disclosure label="Preview a statement" attr="statements">
            <ul className="divide-y divide-charcoal/10 text-sm">
              {rows.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-3 py-1.5" data-fb-batch-row={r.family}>
                  <span className="min-w-0 flex-1"><span className="font-medium text-charcoal">{r.family}</span><span className="block text-xs text-charcoal/70">{r.children.map((c) => c.name).join(", ")} · Draft, numbered when approved</span></span>
                  <span className="tabular-nums">{formatCurrency(r.net)}</span>
                  <span className="flex gap-3"><a href={pdfHref(p.quarterKey, r.id)} target="_blank" rel="noreferrer" className={cn(LINK, "inline-flex min-h-[44px] items-center")} aria-label={`PDF for ${r.family}`}>PDF</a><button type="button" className={cn(LINK, "min-h-[44px]")} onClick={() => p.onPreview(r.id)} aria-label={`Email for ${r.family}`}>Email</button></span>
                </li>
              ))}
              <li className="flex justify-between py-2.5 font-semibold text-charcoal"><span>Net fees</span><span className="tabular-nums">{formatCurrency(total)}</span></li>
            </ul>
          </Disclosure>
          <Disclosure label="Check recipients" attr="recipients">
            <ul className="divide-y divide-charcoal/10 text-sm">{rows.map((r) => <li key={r.id} className="flex flex-wrap justify-between gap-x-3 py-2"><span className="font-medium text-charcoal">{r.family}</span><span className="break-all text-charcoal/80">{r.method.kind === "email" ? r.email : r.method.label}</span></li>)}</ul>
          </Disclosure>
        </div>
        <OnEvery centre={p.centre} />
        <Said>{p.notYet ?? "Approval creates numbered PDFs. You’ll choose when to send them next."}</Said>
      </div>
    </Drawer>
  );
}

/** Email approved statements: recipients, preview, test, then send or schedule. */
export function SendPanel({ rows, paper, blocked, ...p }: PanelProps & { rows: DeskRow[]; /** Approved, to give by hand. */ paper: DeskRow[]; /** Approved but can't go yet. */ blocked: DeskRow[] }) {
  const [later, setLater] = useState(false);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:00");
  const [sent, setSent] = useState<number | null>(null);
  const ids = rows.map((r) => r.id);
  async function send() {
    // A few at a time, so a long list can't be cut off part-way and each result is known.
    await p.run("send", async () => {
      const all: FamilyBoostBulkResult = { ok: true, message: "", done: [], skipped: [] };
      for (let i = 0; i < ids.length; i += 5) {
        setSent(i);
        const r = await sendFamilyBoostStatements(p.quarterKey, ids.slice(i, i + 5)).catch(() => null);
        if (!r) {
          all.ok = false;
          all.skipped.push({ family: "", reason: `The connection dropped after ${i}. Check the list in Delivery before sending the rest.` });
          break;
        }
        all.done.push(...r.done);
        all.skipped.push(...r.skipped);
        if (!r.done.length && !r.skipped.length) all.skipped.push({ family: "", reason: r.message });
        all.ok = all.ok && r.ok;
      }
      const left = ids.length - all.done.length;
      return { ...all, message: `${plural(all.done.length, "email")} sent.${left > 0 ? ` ${left} not sent.` : ""}` };
    });
    setSent(null);
  }
  const body = (
    <div className="flex flex-col gap-5" data-fb-send-panel>
      <NoteBox note={p.note} />
      {rows.length > 0 ? (
        <>
          <Said>{rows.length === 1 ? "The caregiver gets an email with their own approved PDF attached." : "Each caregiver gets a separate email with their own approved PDF attached."}</Said>
          <div className="border-t border-charcoal/10">
            <Disclosure label={`Review ${plural(rows.length, "recipient")}`} attr="send-recipients">
              <ul className="divide-y divide-charcoal/10 text-sm" data-fb-recipients>{rows.map((r) => <li key={r.id} className="flex flex-wrap justify-between gap-x-3 py-2"><span className="font-medium text-charcoal">{r.family}</span><span className="break-all text-charcoal/80">{r.email}</span><span className="w-full text-xs text-charcoal/70">{r.stored!.number} · {formatCurrency(r.net)}{r.stored!.scheduledFor ? " · Already scheduled" : ""}</span></li>)}</ul>
            </Disclosure>
            <button type="button" className="flex min-h-[52px] w-full items-center justify-between border-b border-charcoal/10 font-semibold text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal" onClick={() => p.onPreview(rows[0].id)} data-fb-send-preview>Preview email and PDF <ChevronRightIcon className="h-4 w-4 text-charcoal/60" /></button>
            <Disclosure label="Send an authorised test" attr="send-test"><FamilyBoostTest quarterKey={p.quarterKey} family={rows[0].id} /></Disclosure>
          </div>
        </>
      ) : <p className="text-sm text-charcoal/80">There&apos;s nothing ready to email right now.</p>}
      {blocked.length > 0 && (
        <div data-fb-send-blocked>
          <p className="font-semibold text-charcoal">{plural(blocked.length, "email")} on hold</p>
          <ul className="mt-1 flex flex-col gap-1.5 text-sm text-charcoal/80">{blocked.map((r) => <li key={r.id}><span className="font-medium text-charcoal">{r.family}:</span> {r.holds.join(" ") || r.status.note}</li>)}</ul>
        </div>
      )}
      {paper.length > 0 && (
        <div data-fb-paper>
          <p className="font-semibold text-charcoal">{plural(paper.length, "PDF")} to give separately</p>
          <p className="text-sm text-charcoal/70">{paper.length === 1 ? "This family has" : "These families have"} no email to send to. Download or print the approved copy. Downloading doesn&apos;t mark it as given.</p>
          <ul className="mt-1 text-sm">{paper.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-3"><span className="font-medium text-charcoal">{r.family}</span><span className="flex gap-3"><a className={cn(LINK, "inline-flex min-h-[44px] items-center")} href={pdfHref(p.quarterKey, r.id, "&download=1")} aria-label={`Download for ${r.family}`}>Download</a><a className={cn(LINK, "inline-flex min-h-[44px] items-center")} href={pdfHref(p.quarterKey, r.id)} target="_blank" rel="noreferrer" aria-label={`Open to print for ${r.family}`}>Open to print</a></span></li>)}</ul>
        </div>
      )}
      {later && (
        <fieldset className="flex flex-wrap items-end gap-3 rounded-xl border border-charcoal/10 p-3.5" data-fb-schedule-box>
          <legend className="px-1 text-sm font-semibold text-charcoal">When to send (New Zealand time)</legend>
          <label className="flex flex-col gap-1 text-xs text-charcoal/80">Date<input type="date" className="input min-h-[44px]" value={date} onChange={(e) => setDate(e.target.value)} data-fb-date /></label>
          <label className="flex flex-col gap-1 text-xs text-charcoal/80">Time<input type="time" className="input min-h-[44px]" value={time} onChange={(e) => setTime(e.target.value)} data-fb-time /></label>
          <p className="w-full text-xs text-charcoal/70">Each one is checked again when its time comes. If anything has changed it waits for you instead.</p>
        </fieldset>
      )}
    </div>
  );
  return (
    <Drawer open onRequestClose={p.onClose} title={rows.length ? `Send ${plural(rows.length, "email")}?` : "Delivery"} description={p.quarterTitle}
      footer={p.canEdit && rows.length > 0 ? (
        <div className="flex flex-col gap-2">
          <button type="button" className={SECOND} disabled={Boolean(p.working)} onClick={() => setLater((v) => !v)} aria-expanded={later} data-fb-schedule>{later ? "Send now instead" : "Schedule instead"}</button>
          {later
            ? <button type="button" className={PRIMARY} disabled={Boolean(p.working) || !date || !time} onClick={() => p.run("schedule", () => scheduleFamilyBoostStatements(p.quarterKey, ids, { date, time }))} data-fb-schedule-go>{p.working === "schedule" ? "Checking…" : `Schedule ${plural(rows.length, "email")}`}</button>
            : <button type="button" className={PRIMARY} disabled={Boolean(p.working)} onClick={send} data-fb-send-go>{p.working === "send" ? `Sending… ${Math.min((sent ?? 0), rows.length)} of ${rows.length} done` : `Send ${plural(rows.length, "email")}`}</button>}
        </div>
      ) : undefined}>
      {body}
    </Drawer>
  );
}

/** One family's statement: what it says, what's in the way, who gets it, and the one next step. */
export function OnePanel({ row: r, onSend, ...p }: PanelProps & { row: DeskRow; onSend: () => void }) {
  const [tick, setTick] = useState(false);
  const blocks = r.issues.filter((i) => i.level === "block"), confirms = r.issues.filter((i) => i.level === "confirm"), warns = r.issues.filter((i) => i.level === "warn" && i.kind !== "email");
  const st = r.stored;
  const waiting = st?.status === "approved";
  const canApprove = p.canEdit && r.canApprove;
  return (
    <Drawer open onRequestClose={p.onClose} title={r.family || "Family account"} description={`${p.quarterTitle} · ${st ? st.number : "Draft, numbered when approved"}`}
      footer={p.canEdit && (canApprove || r.confirmEmail || (waiting && (r.canSend || r.unsafeRepeat || st!.scheduledFor))) ? (
        <div className="flex flex-col gap-2">
          {waiting && st!.scheduledFor && <button type="button" className={SECOND} disabled={Boolean(p.working)} onClick={() => p.run("unschedule", () => scheduleFamilyBoostStatements(p.quarterKey, [r.id], null))} data-fb-unschedule>Take off the schedule</button>}
          {canApprove && <button type="button" className={PRIMARY} disabled={Boolean(p.working) || Boolean(p.notYet) || (r.needsTick && !tick)} onClick={() => p.run("approve", () => approveFamilyBoostStatements(p.quarterKey, [r.id], tick ? [r.id] : []))} data-fb-approve-one>{p.working === "approve" ? "Approving…" : r.corrects ? "Approve corrected statement" : "Approve statement"}</button>}
          {r.confirmEmail && <button type="button" className={PRIMARY} disabled={Boolean(p.working)} onClick={() => p.run("confirm", () => confirmFamilyBoostRecipient(p.quarterKey, r.id, r.confirmEmail!))} data-fb-confirm-email>Use {r.confirmEmail}</button>}
          {waiting && r.canSend && !r.unsafeRepeat && <button type="button" className={PRIMARY} disabled={Boolean(p.working)} onClick={onSend} data-fb-send-one>{r.status.key === "unconfirmed" || r.status.key === "failed" || r.status.key === "held" ? "Try again…" : "Send or schedule…"}</button>}
          {waiting && r.canSend && r.unsafeRepeat && <button type="button" className={PRIMARY} disabled={Boolean(p.working) || !tick} onClick={() => p.run("send", () => sendFamilyBoostStatements(p.quarterKey, [r.id], [r.id]))} data-fb-send-again>Send again</button>}
        </div>
      ) : undefined}>
      <div className="flex flex-col gap-5" data-fb-one={r.family}>
        <NoteBox note={p.note} />
        <div className="flex flex-wrap items-center gap-2"><StatusTag row={r} />{r.status.note && <span className="text-sm text-charcoal/70">{r.status.note}</span>}</div>

        {(blocks.length > 0 || r.changes.length > 0 || confirms.length > 0) && (
          <section className="flex flex-col gap-2 rounded-2xl bg-status-attentionBg p-4" data-fb-issues>
            <h3 className="font-semibold text-charcoal">{st && r.changes.length ? "Changed since it was approved" : "To sort out first"}</h3>
            {r.changes.map((t, i) => <p key={i} className="text-sm text-charcoal">{t}</p>)}
            {[...blocks, ...confirms].map((i, n) => <Issue key={n} issue={i} quarterKey={p.quarterKey} query={p.query} />)}
            {canApprove && r.corrects && <p className="text-sm text-charcoal/80">Approving makes a corrected statement that replaces {r.corrects}. The old one is kept. {st!.status === "sent" ? "Send the new one so the family has the right copy." : ""}</p>}
            {canApprove && r.needsTick && <label className="flex min-h-[44px] items-center gap-2.5 text-sm font-medium text-charcoal"><input type="checkbox" className="h-5 w-5 accent-lilac-600" checked={tick} onChange={(e) => setTick(e.target.checked)} data-fb-tick-checked />I&apos;ve checked the split and it&apos;s right</label>}
          </section>
        )}
        {waiting && r.status.key === "unconfirmed" && (
          <section className="rounded-2xl bg-status-actionBg p-4 text-sm text-charcoal" data-fb-unconfirmed>
            <h3 className="font-semibold">This may already have reached them</h3>
            <p className="mt-1">{r.unsafeRepeat ? "It was more than a day ago, so sending again could give them a second copy. Ask the family first." : "Trying again now is safe: the email service recognises the same email for a day and won’t deliver it twice."}</p>
            {r.unsafeRepeat && <label className="mt-1 flex min-h-[44px] items-center gap-2.5 font-medium"><input type="checkbox" className="h-5 w-5 accent-lilac-600" checked={tick} onChange={(e) => setTick(e.target.checked)} data-fb-tick-again />They didn&apos;t get it</label>}
          </section>
        )}

        <section>
          <div className="flex items-baseline justify-between gap-3"><h3 className="font-semibold text-charcoal">Net fees{r.provisional ? " so far" : ""}</h3><p className="text-xl font-semibold tabular-nums text-charcoal" data-fb-one-net>{formatCurrency(r.net)}</p></div>
          {r.provisional && <p className="text-xs text-charcoal/70">Provisional: it may change once the points above are sorted.</p>}
          <dl className="mt-2 divide-y divide-charcoal/10 border-y border-charcoal/10 text-sm">
            {r.children.map((c) => (
              <div key={c.name} className="grid grid-cols-[1fr_auto] gap-x-3 py-2.5">
                <dt className="font-medium text-charcoal">{c.name}</dt><dd className="text-right font-semibold tabular-nums">{formatCurrency(c.net)}</dd>
                <dd className="col-span-2 text-xs text-charcoal/70">{plural(c.weeks, "week")} · {formatCurrency(c.fees)} charged{c.subsidies ? ` − ${formatCurrency(c.subsidies)} subsidies and discounts` : ""}</dd>
              </div>
            ))}
            {!r.children.length && <div className="py-2.5 text-charcoal/70">No fees were charged this quarter.</div>}
          </dl>
        </section>
        {warns.length > 0 && <section data-fb-warns><h3 className="text-sm font-semibold text-charcoal">Worth a look</h3><div className="mt-1 flex flex-col gap-1.5">{warns.map((i, n) => <Issue key={n} issue={i} quarterKey={p.quarterKey} query={p.query} />)}</div></section>}

        <section>
          <h3 className="font-semibold text-charcoal">Delivery</h3>
          <p className="break-words text-sm text-charcoal/80" data-fb-one-to>{st?.status === "sent" ? `Emailed to ${st.sentTo}.` : r.method.kind === "email" ? `Email to ${r.email}.` : `${r.method.label}. Download or print the PDF and give it to them. Downloading doesn't mark it as given.`}</p>
          <div className="mt-1 flex flex-wrap gap-x-5">
            <a href={pdfHref(p.quarterKey, r.id)} target="_blank" rel="noreferrer" className={cn(LINK, "inline-flex min-h-[44px] items-center")} data-fb-preview={r.family}>Open PDF</a>
            <a href={pdfHref(p.quarterKey, r.id, "&download=1")} className={cn(LINK, "inline-flex min-h-[44px] items-center")} data-fb-download={r.family}>Download PDF</a>
            {r.group !== "none" && <button type="button" className={cn(LINK, "min-h-[44px]")} onClick={() => p.onPreview(r.id)}>Preview email</button>}
          </div>
        </section>
        {r.history.length > 0 && (
          <section data-fb-history>
            <h3 className="font-semibold text-charcoal">Earlier versions</h3>
            <p className="text-sm text-charcoal/80">{r.history.map((h, i) => <Fragment key={h.id}>{i ? ", " : ""}<a className={cn(LINK, "inline-flex min-h-[44px] items-center")} target="_blank" rel="noreferrer" href={pdfHref(p.quarterKey, r.id, `&statement=${encodeURIComponent(h.id)}`)}>{h.number}</a> {h.sentAt ? `(sent ${new Intl.DateTimeFormat("en-NZ", { timeZone: "Pacific/Auckland", day: "numeric", month: "short", year: "numeric" }).format(new Date(h.sentAt))})` : "(not emailed)"}</Fragment>)}</p>
          </section>
        )}
        {canApprove && <OnEvery centre={p.centre} />}
        {canApprove && p.notYet && <Said>{p.notYet}</Said>}
      </div>
    </Drawer>
  );
}
