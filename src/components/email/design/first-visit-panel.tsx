"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { saveEnrolLink } from "@/lib/actions/first-visit";
import { FIRST_VISIT_LIMITS, FIRST_VISIT_VIA, firstNameOf, hasOwnReply, type FirstVisitOptions, type FirstVisitShow } from "@/lib/email-design/first-visit";
import type { Recipient } from "@/components/email/recipient-picker";
import type { DirectoryEnquiry } from "@/lib/data/email-hub";
import { isValidEmail } from "@/lib/email-format";
import { cn } from "@/lib/utils";

/** What the page knows before anyone chooses a family. */
export type FirstVisitSetup = {
  /** The wording a new invitation starts from (used again if the family changes). */
  base: { subject: string; previewText: string };
  links: { enrol: string; handbook: string };
  /** False until migration 0158 has been run. */
  enrolReady: boolean;
  staffNames: string[];
  replyTo: string;
  /** Another unsent invitation for the enquiry this was opened from. */
  existing: { href: string; label: string } | null;
};

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const step = "text-sm font-semibold text-charcoal";
const quiet = "text-xs text-charcoal/70";

function Switch({ label, hint, on, onChange, disabled, name }: { label: string; hint?: React.ReactNode; on: boolean; onChange: (v: boolean) => void; disabled?: boolean; name: string }) {
  return (
    <label className={cn("flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-charcoal/10 px-3 py-2", disabled && "cursor-default bg-sand-50")}>
      <span className="min-w-0 text-sm">
        <span className="font-medium text-charcoal">{label}</span>
        {hint && <span className={cn("block", quiet)}>{hint}</span>}
      </span>
      <span className="relative inline-flex shrink-0">
        <input type="checkbox" role="switch" className="peer sr-only" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} data-fv-switch={name} />
        <span aria-hidden="true" className="h-6 w-10 rounded-full bg-charcoal/20 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-charcoal peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-lilac-700 peer-focus-visible:ring-offset-2 peer-disabled:opacity-40" />
      </span>
    </label>
  );
}

/** "Prepare this invitation": who it's for, how they got in touch, a
 * personal reply, and what to include. Everything changes the email below
 * straight away. */
export function FirstVisitPanel({
  value,
  setup,
  recipient,
  enquiries,
  sender,
  onChange,
  onRecipient,
  onEmailFixed,
  onLinks,
  times,
  usualTimes,
  onTimes,
}: {
  value: FirstVisitOptions;
  setup: FirstVisitSetup;
  recipient: Recipient | null;
  enquiries: DirectoryEnquiry[];
  sender: string;
  onChange: (patch: Partial<FirstVisitOptions>) => void;
  /** A different family (or nobody): clears everything about the last one. */
  onRecipient: (r: Recipient | null, names: { parent: string; child: string }) => void;
  /** The same person, with their typed address corrected. */
  onEmailFixed: (email: string) => void;
  onLinks: (links: { enrol: string; handbook: string }) => void;
  /** The visit times in this email (null: the bold line was taken out), the usual ones, and changing them for this email only. */
  times: string | null;
  usualTimes: string | null;
  onTimes: (times: string) => void;
}) {
  const id = useId();
  const [choosing, setChoosing] = useState(!recipient);
  const [mode, setMode] = useState<"enquiry" | "address">(enquiries.length ? "enquiry" : "address");
  const [query, setQuery] = useState("");
  const [address, setAddress] = useState("");
  const [fixing, setFixing] = useState<string | null>(null);
  const [linkEdit, setLinkEdit] = useState(false);
  const [link, setLink] = useState("");
  const [linkState, setLinkState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const show = (patch: Partial<FirstVisitShow>) => onChange({ show: { ...value.show, ...patch } });

  const q = fold(query.trim());
  const found = useMemo(() => (q ? enquiries.filter((e) => fold(`${e.parentName} ${e.childName} ${e.email}`).includes(q)) : enquiries).slice(0, 6), [q, enquiries]);
  const typed = address.trim();
  const known = isValidEmail(typed) ? enquiries.find((e) => e.email.trim().toLowerCase() === typed.toLowerCase()) ?? null : null;

  const chooseEnquiry = (e: DirectoryEnquiry) => {
    onRecipient(
      { key: e.email.trim().toLowerCase(), email: e.email.trim(), name: e.parentName, relationship: `Enquiry for ${e.childName}`, childIds: [], childNames: [], billPayerId: null, staffId: null, enquiryId: e.id },
      { parent: firstNameOf(e.parentName), child: firstNameOf(e.childName) }
    );
    done();
  };
  const chooseAddress = () => {
    if (!isValidEmail(typed)) return;
    onRecipient({ key: typed.toLowerCase(), email: typed, name: typed, relationship: "One-off address", childIds: [], childNames: [], billPayerId: null, staffId: null, enquiryId: null }, { parent: "", child: "" });
    done();
  };
  const done = () => {
    setChoosing(false);
    setQuery("");
    setAddress("");
    setFixing(null);
  };

  // Growing reply box: a few lines to start with, no inner scrolling.
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, 420)}px`;
  }, [value.reply]);

  // The times box can be cleared while typing; leaving it empty puts the usual times back.
  const [clearing, setClearing] = useState(false);
  const own = hasOwnReply(value);
  const saveLink = async () => {
    setLinkState({ busy: true, error: null });
    const res = await saveEnrolLink(link);
    if (!res.success) return setLinkState({ busy: false, error: res.error });
    setLinkState({ busy: false, error: null });
    setLinkEdit(false);
    setLink("");
    onLinks({ enrol: res.url, handbook: value.links.handbook });
    if (res.url) show({ enrol: true });
  };

  return (
    <section className="flex flex-col gap-5 rounded-2xl border border-charcoal/10 bg-white p-4 sm:p-5" aria-label="Prepare this invitation" data-first-visit-panel>
      {setup.existing && !recipient?.enquiryId ? null : setup.existing ? (
        <p className="rounded-xl bg-status-attentionBg/60 px-3 py-2 text-sm text-charcoal" data-fv-existing>
          {setup.existing.label}{" "}
          <Link href={setup.existing.href} className="font-medium text-lilac-700 underline underline-offset-4">
            Open that one
          </Link>
        </p>
      ) : null}

      {/* 1. Who */}
      <div className="flex flex-col gap-2" data-fv-who>
        <h3 className={step}>Who&apos;s it for?</h3>
        {!choosing && recipient ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-lilac-50 px-3 py-2">
              <span className="min-w-0 text-sm text-charcoal" data-to-summary>
                {recipient.enquiryId ? (
                  <>
                    <span className="font-medium">{recipient.name}</span> <span className="text-charcoal/70">· from their enquiry</span>
                    <span className="block break-all text-xs text-charcoal/70">{recipient.email}</span>
                  </>
                ) : (
                  <span className="break-all font-medium">{recipient.email}</span>
                )}
              </span>
              <span className="flex gap-1">
                {!recipient.enquiryId && (
                  <button type="button" className="btn-ghost min-h-[40px] px-2.5 py-1 text-sm" onClick={() => setFixing(fixing === null ? recipient.email : null)} data-fv-fix>
                    Fix address
                  </button>
                )}
                <button type="button" className="btn-secondary min-h-[40px] px-3 py-1 text-sm" onClick={() => setChoosing(true)} data-choose-recipients>
                  Choose someone else
                </button>
              </span>
            </div>
            {fixing !== null && (
              <div className="flex flex-wrap items-center gap-2">
                <input className="input min-w-0 flex-1" type="email" inputMode="email" aria-label="Corrected email address" value={fixing} onChange={(e) => setFixing(e.target.value)} data-fv-fix-input />
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!isValidEmail(fixing)}
                  onClick={() => {
                    onEmailFixed(fixing.trim());
                    setFixing(null);
                  }}
                  data-fv-fix-save
                >
                  Save
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            {recipient && <p className={quiet}>Choosing a different family clears the names, reply and any wording you changed, so nothing about {value.parent.trim() || "the last family"} carries over.</p>}
            <div className="flex flex-wrap gap-1" role="group" aria-label="How to choose who it's for">
              {(
                [
                  ["enquiry", "Open enquiry"],
                  ["address", "Enter email address"],
                ] as const
              ).map(([m, label]) => (
                <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={cn("min-h-[40px] rounded-full px-3.5 text-sm font-medium", mode === m ? "bg-charcoal text-white" : "text-charcoal ring-1 ring-charcoal/15 hover:bg-charcoal/5")} data-fv-mode={m}>
                  {label}
                </button>
              ))}
            </div>
            {mode === "enquiry" ? (
              <>
                <input type="search" className="input" placeholder="Search parent, child or email" aria-label="Search open enquiries" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" data-fv-search />
                {found.length ? (
                  <ul className="divide-y divide-charcoal/10 rounded-xl border border-charcoal/10" data-fv-results>
                    {found.map((e) => (
                      <li key={e.id}>
                        <button type="button" className="flex min-h-[48px] w-full flex-col items-start justify-center px-3 py-2 text-left hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal" onClick={() => chooseEnquiry(e)} data-fv-enquiry={e.id}>
                          <span className="text-sm">
                            <span className="font-medium text-charcoal">{e.parentName}</span>
                            <span className="text-charcoal/70"> · for {e.childName}</span>
                          </span>
                          <span className="break-all text-xs text-charcoal/70">{e.email}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-charcoal/70">
                    {enquiries.length ? "No open enquiries match." : "There are no open enquiries."}{" "}
                    <button type="button" className="font-medium text-lilac-700 underline underline-offset-4" onClick={() => setMode("address")}>
                      Enter an email address
                    </button>
                  </p>
                )}
              </>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <input
                    className="input min-w-0 flex-1"
                    type="email"
                    inputMode="email"
                    autoComplete="off"
                    placeholder="name@example.com"
                    aria-label="Email address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        chooseAddress();
                      }
                    }}
                    data-fv-address
                  />
                  <button type="button" className="btn-primary" disabled={!isValidEmail(typed)} onClick={chooseAddress} data-fv-use-address>
                    Use this address
                  </button>
                </div>
                {known ? (
                  <p className="text-sm text-charcoal" data-fv-known>
                    {known.parentName} has an open enquiry with this address.{" "}
                    <button type="button" className="font-medium text-lilac-700 underline underline-offset-4" onClick={() => chooseEnquiry(known)}>
                      Use their enquiry
                    </button>
                  </p>
                ) : (
                  <p className={quiet}>For this email only. No family, child or enquiry record is made.</p>
                )}
              </>
            )}
            {recipient && (
              <button type="button" className="btn-ghost self-start px-2 py-1 text-sm" onClick={done}>
                Keep {recipient.enquiryId ? recipient.name : recipient.email}
              </button>
            )}
          </>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-charcoal">
              Parent&apos;s first name <span className="text-charcoal/60">(optional)</span>
            </span>
            <input className="input" maxLength={FIRST_VISIT_LIMITS.name} value={value.parent} onChange={(e) => onChange({ parent: e.target.value })} autoComplete="off" data-fv-parent />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-charcoal">
              Child&apos;s first name <span className="text-charcoal/60">(optional)</span>
            </span>
            <input className="input" maxLength={FIRST_VISIT_LIMITS.name} value={value.child} onChange={(e) => onChange({ child: e.target.value })} autoComplete="off" data-fv-child />
          </label>
        </div>
      </div>

      {/* 2. How they got in touch */}
      <fieldset className="flex flex-col gap-2">
        <legend className={cn(step, "mb-2")}>How did they get in touch?</legend>
        <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
          {FIRST_VISIT_VIA.map((v) => (
            <label key={v.value} className={cn("flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl px-3 text-center text-sm font-medium ring-1 focus-within:ring-2 focus-within:ring-lilac-700", value.via === v.value ? "bg-lilac-100 text-charcoal ring-lilac-400" : "text-charcoal/80 ring-charcoal/15 hover:bg-charcoal/5")}>
              <input type="radio" name={`${id}-via`} className="sr-only" checked={value.via === v.value} onChange={() => onChange({ via: v.value })} data-fv-via={v.value} />
              {v.label}
            </label>
          ))}
        </div>
        <p className={quiet}>{own ? "Your own reply is being used, so this only changes the closing line." : "This picks the opening words."}</p>
      </fieldset>

      {/* 3. Reply */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor={`${id}-reply`} className={step}>
            Your personal reply <span className="font-normal text-charcoal/60">(optional)</span>
          </label>
          {value.reply.trim() && (
            <button type="button" className="btn-ghost min-h-[40px] px-2.5 py-1 text-sm" onClick={() => onChange({ replyOn: !value.replyOn })} data-fv-standard>
              {value.replyOn ? "Use standard opening" : "Use my reply"}
            </button>
          )}
        </div>
        <textarea
          ref={box}
          id={`${id}-reply`}
          className={cn("input min-h-[6rem] leading-relaxed", value.reply.trim() && !value.replyOn && "text-charcoal/50")}
          maxLength={FIRST_VISIT_LIMITS.reply}
          value={value.reply}
          onChange={(e) => onChange({ reply: e.target.value, replyOn: Boolean(e.target.value.trim()) })}
          placeholder="Answer their question here. It goes straight after the greeting."
          data-fv-reply
        />
        <p className={quiet} data-fv-reply-state>
          {own ? "Replaces the standard opening." : value.reply.trim() ? "Not in the email. Your words are kept here in case you want them." : "Leave it empty to use the standard opening."}
        </p>
      </div>

      {/* 4. What to include */}
      <div className="flex flex-col gap-2">
        <h3 className={step}>What to include</h3>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <Switch name="visit" label="First visit times" on={value.show.visit} onChange={(v) => show({ visit: v })} />
          <Switch
            name="enrol"
            label="Online enrolment"
            on={value.show.enrol}
            disabled={!value.links.enrol && !value.show.enrol}
            hint={value.links.enrol ? undefined : "Needs your enrolment form link"}
            onChange={(v) => show({ enrol: v })}
          />
          <Switch name="handbook" label="Whānau handbook" on={value.show.handbook && Boolean(value.links.handbook)} disabled={!value.links.handbook} hint={value.links.handbook ? undefined : "Left out: no handbook is published right now"} onChange={(v) => show({ handbook: v })} />
        </div>
        {value.show.visit && (
          <div className="flex flex-col gap-1" data-fv-times-row>
            <label htmlFor={`${id}-times`} className="text-sm text-charcoal">
              Visit times for this family
            </label>
            {times === null ? (
              <p className={quiet} data-fv-times-gone>The bold times line isn&apos;t in this email any more. Change the visit words in the email below.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id={`${id}-times`}
                    className="input min-w-0 flex-1 sm:max-w-xs"
                    maxLength={FIRST_VISIT_LIMITS.times}
                    autoComplete="off"
                    value={clearing ? "" : times}
                    onChange={(e) => {
                      const v = e.target.value;
                      setClearing(!v.trim());
                      if (v.trim()) onTimes(v);
                    }}
                    onBlur={() => {
                      if (clearing && usualTimes) onTimes(usualTimes);
                      setClearing(false);
                    }}
                    data-fv-times
                  />
                  {usualTimes && times.trim() !== usualTimes.trim() && (
                    <button type="button" className="btn-ghost min-h-[40px] px-2.5 py-1 text-sm" onClick={() => onTimes(usualTimes)} data-fv-times-usual>
                      Use usual times
                    </button>
                  )}
                </div>
                <p className={quiet}>Follows &ldquo;We usually arrange first visits between&rdquo;. This changes this email only.</p>
              </>
            )}
          </div>
        )}
        {(!value.links.enrol || linkEdit) && (
          <div className="flex flex-col gap-2 rounded-xl bg-status-attentionBg/50 px-3 py-2.5 text-sm text-charcoal" data-fv-enrol-setup>
            {setup.enrolReady ? (
              <>
                <label htmlFor={`${id}-link`}>{value.links.enrol ? "Paste the new enrolment form link." : "Paste your public enrolment form link once, and every invitation can use it."}</label>
                <div className="flex flex-wrap gap-2">
                  <input id={`${id}-link`} className="input min-w-0 flex-1" inputMode="url" autoComplete="off" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} data-fv-link />
                  <button type="button" className="btn-secondary" disabled={linkState.busy || !link.trim()} onClick={() => void saveLink()} data-fv-link-save>
                    {linkState.busy ? "Saving…" : "Save link"}
                  </button>
                  {value.links.enrol && (
                    <button type="button" className="btn-ghost" onClick={() => setLinkEdit(false)}>
                      Cancel
                    </button>
                  )}
                </div>
                {linkState.error && (
                  <p role="alert" className="text-status-action" data-fv-link-error>
                    {linkState.error}
                  </p>
                )}
              </>
            ) : (
              <p>The enrolment button needs the latest database update (migration 0158) first. You can still send this as a visit invitation.</p>
            )}
          </div>
        )}
        <details className="rounded-xl border border-charcoal/10 px-3 py-2" open={value.show.fees || value.show.staff || undefined} data-fv-more>
          <summary className="min-h-[28px] cursor-pointer text-sm leading-7 font-medium text-lilac-700">More options</summary>
          <div className="mt-2 flex flex-col gap-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <Switch name="fees" label="Session times and fees" on={value.show.fees} onChange={(v) => show({ fees: v })} />
              <Switch name="staff" label="Include a staff name" on={value.show.staff} disabled={!setup.staffNames.length && !value.show.staff} onChange={(v) => onChange({ show: { ...value.show, staff: v }, ...(v && !value.staff ? { staff: setup.staffNames[0] ?? "" } : {}) })} />
            </div>
            {value.show.fees && (
              <div className="flex flex-col gap-2" data-fv-fees>
                <label htmlFor={`${id}-fees`} className="text-sm text-charcoal">
                  Session times and fees note
                </label>
                <textarea id={`${id}-fees`} className="input min-h-[5rem]" maxLength={FIRST_VISIT_LIMITS.fees} value={value.fees} onChange={(e) => onChange({ fees: e.target.value, feesChecked: false })} placeholder="Type what you've confirmed is current. Earlydesk doesn't fill in any figures here." data-fv-fees-text />
                <label className="flex items-start gap-2 text-sm text-charcoal">
                  <input type="checkbox" className="mt-1 accent-charcoal" checked={value.feesChecked} disabled={!value.fees.trim()} onChange={(e) => onChange({ feesChecked: e.target.checked })} data-fv-fees-checked />
                  I&apos;ve checked these are our current public times and fees.
                </label>
              </div>
            )}
            {value.show.staff && (
              <label className="flex flex-col gap-1 text-sm text-charcoal sm:max-w-xs">
                Name above the team signature
                <select className="input" value={value.staff} onChange={(e) => onChange({ staff: e.target.value })} data-fv-staff>
                  {Array.from(new Set([value.staff, ...setup.staffNames].filter(Boolean))).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {value.links.enrol && setup.enrolReady && !linkEdit && (
              <button type="button" className="btn-ghost self-start px-2 py-1 text-sm" onClick={() => setLinkEdit(true)} data-fv-link-change>
                Change the enrolment form link
              </button>
            )}
          </div>
        </details>
      </div>

      <p className={quiet}>Every other word can be changed too: click it in the email below.</p>
      <p className={quiet} data-fv-sender>
        Sent from <span className="break-all text-charcoal">{sender}</span>. Replies go to <span className="break-all text-charcoal">{setup.replyTo}</span>.
      </p>
    </section>
  );
}
