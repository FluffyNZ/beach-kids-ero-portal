"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRightIcon, EditIcon, InfoIcon, MailIcon } from "@/components/icons";
import { Modal } from "@/components/ui/modal";
import { prepareFirstAidEmails, sendFirstAidEmails, sendFirstAidTest, updateFirstAidSubject } from "@/lib/actions/first-aid";
import { cn } from "@/lib/utils";
import { EmailFrame, FirstAidCrumbs, PersonDot, PersonSwitch, PreviewHeading } from "./parts";

export type ReviewPerson = {
  staffId: string;
  name: string;
  firstName: string;
  /** "Attending with Samantha" or "On their own". */
  withLine: string;
  emailId: string | null;
  status: "draft" | "failed" | "sent" | "sending" | "none";
  subject: string;
  html: string;
  /** Why their email can't be made or sent (no address, shared address…). */
  problem: string | null;
  /** The mail service's answer when the last send didn't go. Sending again is fine. */
  lastError: string | null;
  sentAt: string | null;
};

export type ReviewProps = {
  bookingId: string;
  version: number;
  fromStaffId: string | null;
  summary: Array<{ label: string; value: string }>;
  people: ReviewPerson[];
  testTo: string | null;
};

const card = "rounded-[20px] border border-[#E6E2EC] bg-white px-5 py-5 sm:px-6";

export function FirstAidReview(props: ReviewProps) {
  const router = useRouter();
  const [selected, setSelected] = useState(props.people.find((p) => p.emailId)?.staffId ?? props.people[0]?.staffId ?? "");
  const [subjects, setSubjects] = useState<Record<string, string>>(() => Object.fromEntries(props.people.map((p) => [p.staffId, p.subject])));
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const person = props.people.find((p) => p.staffId === selected) ?? props.people[0];
  const sendable = props.people.filter((p) => p.emailId && (p.status === "draft" || p.status === "failed") && !p.problem);
  const drafts = props.people.filter((p) => p.emailId && p.status !== "sent" && p.status !== "sending").length;
  const allSent = props.people.length > 0 && props.people.every((p) => p.status === "sent");
  const missing = props.people.some((p) => !p.emailId && !p.problem);
  const sendLabel = sendable.length === 1 ? "Send 1 email" : `Send ${sendable.length} emails`;
  const editable = person && person.emailId && (person.status === "draft" || person.status === "failed");

  const saveSubject = () => start(async () => {
    if (!person?.emailId || !editable) return;
    const s = subjects[person.staffId] ?? "";
    if (s.trim() === person.subject.trim()) return;
    const res = await updateFirstAidSubject({ emailId: person.emailId, subject: s });
    if (!res.ok) setMsg({ text: res.error, error: true });
    else { setMsg({ text: "Subject saved.", error: false }); router.refresh(); }
  });
  const test = () => start(async () => {
    if (!person?.emailId) return;
    setMsg(null);
    const res = await sendFirstAidTest({ emailId: person.emailId });
    setMsg(res.ok ? { text: `A test copy of ${person.firstName}’s email was sent to ${res.to}. Nothing was sent to ${person.firstName}.`, error: false } : { text: res.error, error: true });
  });
  const prepare = () => start(async () => {
    setMsg(null);
    const res = await prepareFirstAidEmails({ id: props.bookingId, version: props.version });
    if (!res.ok) setMsg({ text: res.error, error: true });
    router.refresh();
  });
  const send = () => start(async () => {
    setMsg(null);
    const res = await sendFirstAidEmails({ id: props.bookingId, version: props.version, emailIds: sendable.map((p) => p.emailId!), confirmed: true });
    setConfirm(false);
    if (!res.ok) { setMsg({ text: res.error, error: true }); return; }
    const nameOf = (id: string) => props.people.find((p) => p.emailId === id)?.firstName ?? "someone";
    const parts = [
      res.sent.length ? `Sent to ${res.sent.map(nameOf).join(" and ")}.` : "",
      res.already.length ? `${res.already.map(nameOf).join(" and ")} had already been sent theirs.` : "",
      res.failed.length ? `Not sent to ${res.failed.map((f) => `${nameOf(f.emailId)} (${f.error})`).join("; ")}. Fix that and press Send again: only unsent emails go.` : "",
    ].filter(Boolean);
    setMsg({ text: parts.join(" "), error: res.failed.length > 0 });
    router.refresh();
  });

  return (
    <div className="mx-auto w-full max-w-[1180px]" data-first-aid-review>
      <div className="grid grid-cols-1 gap-x-11 gap-y-4 lg:grid-cols-[minmax(0,478px)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <FirstAidCrumbs staffId={props.fromStaffId} />
          <h1 className="text-[28px] font-bold tracking-[-0.02em] text-charcoal sm:text-[34px]">Review emails</h1>
          <section className={cn(card, "mt-1")} data-fa-summary>
            <div className="flex items-center justify-between gap-3 border-b border-charcoal/10 pb-4">
              <h2 className="text-[19px] font-semibold tracking-[-0.01em] text-charcoal">First aid booking</h2>
              <Link href={`/staff/first-aid/${props.bookingId}`} className="inline-flex min-h-[40px] items-center gap-1.5 text-[13px] font-semibold text-lilac-700 hover:underline" data-fa-edit-booking>
                <EditIcon className="h-3.5 w-3.5" />
                Edit booking
              </Link>
            </div>
            <dl className="mt-3 grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-[14px]">
              {props.summary.map((r) => (
                <div key={r.label} className="contents">
                  <dt className="text-charcoal/60">{r.label}</dt>
                  <dd className="font-semibold text-charcoal">{r.value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 rounded-xl bg-[#F3F0F8] px-4 py-3 text-[13.5px] text-charcoal/75">Recording this booking leaves the current certificate and expiry date unchanged.</p>
          </section>

          <section className={card} data-fa-emails>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[19px] font-semibold tracking-[-0.01em] text-charcoal">Staff emails</h2>
              <span className="rounded-full bg-[#F1EEF7] px-2.5 py-1 text-[11px] font-semibold text-charcoal/70" data-fa-drafts>
                {allSent ? "All sent" : `${drafts} ${drafts === 1 ? "draft" : "drafts"}`}
              </span>
            </div>
            <p className="mt-1 text-[14px] text-charcoal/65">Review each person&apos;s message before sending.</p>
            <ul className="mt-4 flex flex-col gap-2.5">
              {props.people.map((p, i) => (
                <li key={p.staffId}>
                  <button
                    type="button"
                    onClick={() => setSelected(p.staffId)}
                    aria-pressed={p.staffId === person?.staffId}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors",
                      p.staffId === person?.staffId ? "border-[#B9ADDC] bg-[#F7F5FB]" : "border-[#E6E2EC] bg-white hover:bg-charcoal/[0.02]"
                    )}
                    data-fa-person={p.staffId}
                  >
                    <PersonDot name={p.name} second={i === 1} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14.5px] font-semibold text-charcoal">{p.name}</span>
                      <span className="block truncate text-[12.5px] text-charcoal/60">{p.problem ?? (p.status === "failed" && p.lastError ? `Not sent: ${p.lastError}` : p.withLine)}</span>
                    </span>
                    {p.status === "sent" && <span className="rounded-full bg-status-readyBg px-2 py-0.5 text-[11px] font-semibold text-status-ready" data-fa-sent>Sent</span>}
                    {p.status === "failed" && <span className="rounded-full bg-status-actionBg px-2 py-0.5 text-[11px] font-semibold text-status-action">Not sent</span>}
                    <ChevronRightIcon className="h-4 w-4 shrink-0 text-charcoal/60" />
                  </button>
                </li>
              ))}
            </ul>
            {person && (
              <div className="mt-4 border-t border-charcoal/10 pt-4">
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-semibold text-charcoal">Subject</span>
                  <span className="relative flex min-h-[44px] items-center gap-2.5 rounded-xl border border-[#DCD8E2] bg-white px-3.5 focus-within:ring-2 focus-within:ring-charcoal/10">
                    <MailIcon className="h-[18px] w-[18px] shrink-0 text-charcoal/70" />
                    <input
                      className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[15px] text-charcoal outline-none disabled:text-charcoal/60"
                      maxLength={200}
                      value={subjects[person.staffId] ?? ""}
                      disabled={!editable}
                      onChange={(e) => setSubjects((s) => ({ ...s, [person.staffId]: e.target.value }))}
                      onBlur={saveSubject}
                      data-fa-subject
                    />
                  </span>
                </label>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  {editable ? (
                    <Link href={`/email/design?draftId=${person.emailId}`} className="inline-flex min-h-[44px] items-center gap-1.5 text-[13.5px] font-semibold text-lilac-700 hover:underline" data-fa-edit-email>
                      <EditIcon className="h-3.5 w-3.5" />
                      Edit email
                    </Link>
                  ) : <span />}
                  <div className="flex flex-wrap gap-3">
                    <button type="button" className="btn-secondary min-h-[44px] rounded-xl px-4 text-[14px] font-semibold" disabled={pending || !person.emailId || !props.testTo} onClick={test} data-fa-test>
                      Send test
                    </button>
                    {missing ? (
                      <button type="button" className="btn-primary min-h-[44px] rounded-xl px-4 text-[14px] font-semibold" disabled={pending} onClick={prepare} data-fa-prepare-again>Prepare emails</button>
                    ) : (
                      <button type="button" className="btn-primary min-h-[44px] rounded-xl px-4 text-[14px] font-semibold" disabled={pending || sendable.length === 0} onClick={() => setConfirm(true)} data-fa-send>
                        <MailIcon className="h-[18px] w-[18px]" />
                        {sendable.length ? sendLabel : allSent ? "Sent" : "Nothing to send"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>
          {msg && <p role={msg.error ? "alert" : "status"} className={cn("rounded-xl px-4 py-3 text-sm", msg.error ? "bg-status-actionBg text-charcoal" : "bg-[#F3F0F8] text-charcoal")} data-fa-msg>{msg.text}</p>}
          <p className="flex items-start gap-2 text-[12.5px] leading-5 text-charcoal/60">
            <InfoIcon className="mt-0.5 h-4 w-4 shrink-0" />
            Each email goes only to that person&apos;s own address on their staff record. A test goes to {props.testTo ?? "your own address"} only.
          </p>
        </div>

        <div className="flex flex-col gap-4 lg:pt-1" data-fa-review-preview>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <PreviewHeading />
            {props.people.length > 0 && <PersonSwitch people={props.people.map((p) => ({ id: p.staffId, label: p.firstName }))} value={person?.staffId ?? ""} onChange={setSelected} />}
          </div>
          {person?.html ? <EmailFrame html={person.html} title={`${person.firstName}’s email`} /> : <p className="rounded-2xl border border-dashed border-charcoal/20 px-5 py-10 text-center text-sm text-charcoal/60">{person?.problem ?? "Prepare the emails to see them here."}</p>}
        </div>
      </div>

      <Modal open={confirm} onClose={() => setConfirm(false)} title={sendable.length === 1 ? "Send this email?" : `Send ${sendable.length} emails?`}>
        <div className="flex flex-col gap-4 text-sm text-charcoal" data-fa-send-confirm>
          <ul className="flex flex-col gap-1.5">
            {sendable.map((p) => <li key={p.staffId}><span className="font-semibold">{p.name}</span>: {subjects[p.staffId] || p.subject}</li>)}
          </ul>
          <p className="text-charcoal/70">Each one goes only to that person&apos;s own email address. Their &ldquo;Add to calendar&rdquo; link works until the booking is cancelled or they&apos;re taken off it.</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setConfirm(false)}>Not yet</button>
            <button type="button" className="btn-primary min-h-[44px]" disabled={pending} onClick={send} data-fa-send-go>{pending ? "Sending…" : sendLabel}</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
