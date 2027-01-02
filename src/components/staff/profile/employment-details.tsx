"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRightIcon, EditIcon, EyeIcon, PersonIcon, PhoneIcon, CheckCircleIcon, ClockIcon, MailIcon, LockIcon } from "@/components/icons";
import { useRecordEdit } from "@/components/ui/record-shell";
import { ProfileTargetButton } from "./profile-nav";
import { STAFF_CONTRACT_TYPES, STAFF_CONTRACT_TYPE_LABEL } from "@/lib/constants";
import { MASKED_DATE, checkContactForm, checkEmergencyForm, checkRoleForm, maskPhone, type ContactForm, type EmergencyForm, type RoleForm } from "@/lib/staff-profile/employment";
import { setStaffInFamilyEmails } from "@/lib/actions/onboarding";
import { cn } from "@/lib/utils";
import type { UpdateStaffDetailsFields } from "@/lib/actions/staff";
import type { StaffContractType } from "@/lib/supabase/database.types";

type Save = (fields: UpdateStaffDetailsFields) => Promise<void>;
type Section = "role" | "contact" | "emergency" | "notes";

const label = "mb-1.5 block text-sm font-medium text-charcoal";

function longDate(d: string | null): string | null {
  if (!d) return null;
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
function telHref(phone: string) {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

export function ProfileCard({ id, children, className, highlight, ...rest }: React.HTMLAttributes<HTMLElement> & { highlight?: boolean }) {
  return (
    <section
      id={id}
      className={cn("scroll-mt-6 rounded-[1.25rem] border bg-white", highlight ? "border-lilac-400/70 bg-lilac-50/40" : "border-charcoal/10", className)}
      {...rest}
    >
      {children}
    </section>
  );
}

export function CardHead({ title, action, badge }: { title: string; action?: React.ReactNode; badge?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-5 sm:px-6">
      <h2 className="text-lg font-semibold text-charcoal">{title}</h2>
      {badge}
      {action}
    </div>
  );
}

export function EditButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="btn-secondary min-h-[40px] shrink-0 px-3 py-1.5 text-sm">
      <EditIcon className="h-4 w-4" />
      {children}
    </button>
  );
}

export function Rows({ rows }: { rows: { label: string; value: React.ReactNode; muted?: boolean; key?: string }[] }) {
  return (
    <dl className="divide-y divide-charcoal/10 border-t border-charcoal/10">
      {rows.map((r) => (
        <div key={r.key ?? r.label} className="flex items-baseline justify-between gap-4 px-5 py-3 sm:px-6" data-row={r.key ?? r.label}>
          <dt className="shrink-0 text-[0.95rem] text-charcoal/70">{r.label}</dt>
          <dd className={cn("min-w-0 break-words text-right text-[0.95rem]", r.muted ? "text-charcoal/55" : "text-charcoal")}>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Save / Cancel for a card's editor, asking before throwing away changes. */
function EditorButtons({ dirty, pending, onCancel, error }: { dirty: boolean; pending: boolean; onCancel: () => void; error: string | null }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      {error && (
        <p role="alert" className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-charcoal">
          {error}
        </p>
      )}
      {confirm ? (
        // Keyed so React never reuses the Save button's element for these (a reused submit button would save on "Keep editing").
        <div key="confirm" className="flex flex-wrap items-center justify-end gap-2 rounded-lg bg-status-attentionBg px-3 py-2" data-discard-confirm>
          <span className="mr-auto text-sm text-charcoal">Discard your changes?</span>
          <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setConfirm(false)}>
            Keep editing
          </button>
          <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={onCancel} data-discard>
            Discard
          </button>
        </div>
      ) : (
        <div key="buttons" className="flex justify-end gap-2">
          <button type="button" className="btn-secondary min-h-[44px]" disabled={pending} onClick={() => (dirty ? setConfirm(true) : onCancel())} data-cancel>
            Cancel
          </button>
          <button type="submit" className="btn-primary min-h-[44px]" disabled={pending} data-save>
            {pending ? "Saving…" : "Save changes"}
          </button>
        </div>
      )}
    </div>
  );
}

function Saved({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <p role="status" className="mx-5 mb-4 flex items-center gap-1.5 rounded-lg bg-status-readyBg px-3 py-2 text-sm text-charcoal sm:mx-6" data-saved>
      <CheckCircleIcon className="h-4 w-4 text-status-ready" />
      Saved
    </p>
  );
}

/** One card's editor state: open/closed, a form, saving, "Saved", and opening on request from the Overview. */
function useCardEditor<T extends object>(section: Section, initial: () => T) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<T>(initial);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(form) !== JSON.stringify(initial());

  useEffect(() => {
    const onOpen = (e: Event) => {
      if ((e as CustomEvent).detail === section) {
        setForm(initial());
        setError(null);
        setOpen(true);
      }
    };
    window.addEventListener("staff-profile-edit", onOpen);
    return () => window.removeEventListener("staff-profile-edit", onOpen);
  }, [section, initial]);

  // Leaving the page with unsaved changes asks first.
  useEffect(() => {
    if (!open || !dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [open, dirty]);

  return {
    open,
    form,
    error,
    saved,
    pending,
    dirty,
    set: <K extends keyof T>(k: K, v: T[K]) => setForm((f) => ({ ...f, [k]: v })),
    begin: () => {
      setForm(initial());
      setError(null);
      setSaved(false);
      setOpen(true);
    },
    cancel: () => {
      setOpen(false);
      setError(null);
    },
    submit: (problem: string | null, run: () => Promise<void>) => {
      setError(problem);
      if (problem) return;
      start(async () => {
        try {
          await run();
          setOpen(false);
          setSaved(true);
          window.setTimeout(() => setSaved(false), 4000);
          router.refresh();
        } catch (err) {
          const msg = err instanceof Error ? err.message : "";
          // In production Next.js replaces server error text with a generic message; say something useful instead.
          setError(/^(Could not save|Pay rate)/.test(msg) ? msg : "Couldn't save these changes. Please try again.");
        }
      });
    },
  };
}

export type RoleValues = {
  /** Undefined before migration 0166, and then it isn't shown. */
  rosterName?: string | null;
  firstName: string;
  role: string | null;
  roomId: string | null;
  roomName: string | null;
  isRelief: boolean;
  contractType: StaffContractType | null;
  minHours: number | null;
  startDate: string | null;
  endDate: string | null;
};

/** Role & hours: readable by default, its own editor when needed. */
export function RoleHoursCard({
  values,
  rooms,
  onSave,
  tenure,
  agreement,
}: {
  values: RoleValues;
  rooms: { id: string; name: string }[];
  onSave: Save;
  tenure: string | null;
  /** Admin logins: whether an employment agreement is on file. Null hides the link (not visible to this login). */
  agreement: { onFile: boolean } | null;
}) {
  const initial = (): RoleForm => ({
    rosterName: values.rosterName ?? "",
    role: values.role ?? "",
    roomId: values.roomId ?? "",
    isRelief: values.isRelief,
    contractType: values.contractType ?? "",
    minHours: values.minHours === null ? "" : String(values.minHours),
    startDate: values.startDate ?? "",
    endDate: values.endDate ?? "",
  });
  const ed = useCardEditor<RoleForm>("role", initial);
  const f = ed.form;

  return (
    <ProfileCard id="panel-employment" highlight={ed.open} data-card="role">
      <CardHead title="Role & hours" action={!ed.open && <EditButton onClick={ed.begin}>Edit role</EditButton>} badge={ed.open ? <span className="rounded-full bg-lilac-100 px-2.5 py-0.5 text-xs font-semibold text-lilac-700">Editing</span> : undefined} />
      {ed.open ? (
        <form
          className="flex flex-col gap-4 border-t border-charcoal/10 px-5 py-5 sm:px-6"
          onSubmit={(e) => {
            e.preventDefault();
            ed.submit(checkRoleForm(f), () =>
              onSave({
                role: f.role.trim() || null,
                room_id: f.roomId || null,
                is_relief: f.isRelief,
                contract_type: (f.contractType || null) as StaffContractType | null,
                min_hours: f.minHours !== "" ? Number(f.minHours) : null,
                start_date: f.startDate || null,
                end_date: f.endDate || null,
                ...(values.rosterName !== undefined ? { roster_name: f.rosterName.trim() || null } : {}),
              })
            );
          }}
          noValidate
          data-editor="role"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={label} htmlFor="role-position">Position</label>
              <input id="role-position" className="input" placeholder="e.g. Kaiako" maxLength={120} value={f.role} onChange={(e) => ed.set("role", e.target.value)} />
            </div>
            <div>
              <label className={label} htmlFor="role-room">Usual room</label>
              <select id="role-room" className="input" value={f.roomId} onChange={(e) => ed.set("roomId", e.target.value)}>
                <option value="">No room</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={label} htmlFor="role-type">Employment type</label>
              <select id="role-type" className="input" value={f.contractType} onChange={(e) => ed.set("contractType", e.target.value)}>
                <option value="">Not recorded</option>
                {STAFF_CONTRACT_TYPES.map((c) => (
                  <option key={c} value={c}>{STAFF_CONTRACT_TYPE_LABEL[c]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={label} htmlFor="role-hours">Contracted minimum (hours a week)</label>
              <input id="role-hours" type="number" inputMode="decimal" min={0} step="0.5" className="input" value={f.minHours} onChange={(e) => ed.set("minHours", e.target.value)} />
            </div>
            <div>
              <label className={label} htmlFor="role-start">Started</label>
              <input id="role-start" type="date" className="input" value={f.startDate} onChange={(e) => ed.set("startDate", e.target.value)} />
            </div>
            <div>
              <label className={label} htmlFor="role-end">End date (optional)</label>
              <input id="role-end" type="date" className="input" value={f.endDate} onChange={(e) => ed.set("endDate", e.target.value)} />
            </div>
          </div>
          {values.rosterName !== undefined && (
            <div>
              <label className={label} htmlFor="role-roster-name">Roster name (optional)</label>
              <input id="role-roster-name" className="input" maxLength={40} placeholder={values.firstName} value={f.rosterName} onChange={(e) => ed.set("rosterName", e.target.value)} aria-describedby="role-roster-name-help" />
              <p id="role-roster-name-help" className="mt-1 text-xs text-charcoal/70">The name they go by, used when you share the roster. Leave it empty to use their first name and last initial.</p>
            </div>
          )}
          <label className="flex items-start gap-2.5 text-sm text-charcoal">
            <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-charcoal/40 accent-charcoal" checked={f.isRelief} onChange={(e) => ed.set("isRelief", e.target.checked)} />
            <span>
              Relief or casual
              <span className="block text-xs text-charcoal/70">Shows under “Relief” on the weekly roster when no room is set.</span>
            </span>
          </label>
          <EditorButtons dirty={ed.dirty} pending={ed.pending} onCancel={ed.cancel} error={ed.error} />
        </form>
      ) : (
        <>
          <Rows
            rows={[
              { label: "Position", value: values.role ?? "Not recorded", muted: !values.role },
              { label: "Usual room", value: values.roomName ?? (values.isRelief ? "Relief (no fixed room)" : "No room"), muted: !values.roomName },
              {
                label: "Employment type",
                value: values.contractType ? `${STAFF_CONTRACT_TYPE_LABEL[values.contractType]}${values.isRelief && values.contractType !== "relief" ? " · relief" : ""}` : "Not recorded",
                muted: !values.contractType,
              },
              { label: "Contracted minimum", value: values.minHours !== null ? `${Math.round(values.minHours * 10) / 10} h a week` : "Not recorded", muted: values.minHours === null },
              ...(values.rosterName !== undefined ? [{ label: "Roster name", value: values.rosterName ?? "First name and last initial", muted: !values.rosterName }] : []),
              { label: "Started", value: longDate(values.startDate) ?? "Not recorded", muted: !values.startDate },
              ...(values.endDate ? [{ label: "End date", value: longDate(values.endDate) }] : []),
            ]}
          />
          <Saved show={ed.saved} />
          {(agreement || tenure) && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-charcoal/10 px-5 py-4 sm:px-6">
              {agreement ? (
                <ProfileTargetButton variant="link" target={{ kind: "tab", tab: "documents", anchor: "doc-slot-contract" }}>
                  {agreement.onFile ? "View agreement" : "No agreement on file"}
                  <ChevronRightIcon className="h-4 w-4" />
                </ProfileTargetButton>
              ) : (
                <span />
              )}
              {tenure && <span className="text-sm text-charcoal/70" data-tenure>{tenure}</span>}
            </div>
          )}
        </>
      )}
    </ProfileCard>
  );
}

/** Contact details. Mobile and date of birth are hidden until shown, for privacy on a shared screen. */
export function ContactCard({ email, mobile, dateOfBirth, onSave, today }: { email: string | null; mobile: string | null; dateOfBirth: string | null; onSave: Save; today: string }) {
  const [reveal, setReveal] = useState(false);
  const initial = (): ContactForm => ({ email: email ?? "", mobile: mobile ?? "", dateOfBirth: dateOfBirth ?? "" });
  const ed = useCardEditor<ContactForm>("contact", initial);
  const f = ed.form;
  const [y, m, d] = (dateOfBirth ?? "").split("-");
  return (
    <ProfileCard id="panel-contact" highlight={ed.open} data-card="contact">
      <CardHead
        title="Contact details"
        action={!ed.open && <EditButton onClick={ed.begin}>Edit contact</EditButton>}
        badge={ed.open ? <span className="rounded-full bg-lilac-100 px-2.5 py-0.5 text-xs font-semibold text-lilac-700">Editing</span> : undefined}
      />
      {ed.open ? (
        <form
          className="flex flex-col gap-4 border-t border-charcoal/10 px-5 py-5 sm:px-6"
          onSubmit={(e) => {
            e.preventDefault();
            ed.submit(checkContactForm(f, today), () => onSave({ email: f.email.trim() || null, mobile_phone: f.mobile.trim() || null, date_of_birth: f.dateOfBirth || null }));
          }}
          noValidate
          data-editor="contact"
        >
          <div>
            <label className={label} htmlFor="contact-mobile">Mobile</label>
            <input id="contact-mobile" type="tel" inputMode="tel" className="input" maxLength={40} value={f.mobile} onChange={(e) => ed.set("mobile", e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="contact-email">Email</label>
            <input id="contact-email" type="email" inputMode="email" className="input" maxLength={200} value={f.email} onChange={(e) => ed.set("email", e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="contact-dob">Date of birth</label>
            <input id="contact-dob" type="date" className="input" value={f.dateOfBirth} onChange={(e) => ed.set("dateOfBirth", e.target.value)} />
          </div>
          <EditorButtons dirty={ed.dirty} pending={ed.pending} onCancel={ed.cancel} error={ed.error} />
        </form>
      ) : (
        <>
          <Rows
            rows={[
              {
                label: "Mobile",
                key: "mobile",
                value: mobile ? (reveal ? <a href={telHref(mobile)} className="font-medium tabular-nums text-lilac-700 hover:underline">{mobile}</a> : <span className="tabular-nums">{maskPhone(mobile)}</span>) : "Not recorded",
                muted: !mobile,
              },
              { label: "Email", key: "email", value: email ? <a href={`mailto:${email}`} className="break-all text-charcoal hover:underline">{email}</a> : "Not recorded", muted: !email },
              { label: "Date of birth", key: "dob", value: dateOfBirth ? (reveal ? `${d} / ${m} / ${y}` : MASKED_DATE) : "Not recorded", muted: !dateOfBirth },
            ]}
          />
          <Saved show={ed.saved} />
          {(mobile || dateOfBirth) && (
            <div className="border-t border-charcoal/10 px-5 py-3 sm:px-6">
              <button type="button" className="inline-flex min-h-[36px] items-center gap-1.5 text-sm font-semibold text-lilac-700 hover:underline" onClick={() => setReveal((r) => !r)} aria-pressed={reveal} data-reveal>
                <EyeIcon className="h-4 w-4" />
                {reveal ? "Hide details" : "Show details"}
              </button>
            </div>
          )}
        </>
      )}
    </ProfileCard>
  );
}

/** The emergency contact: a summary, opened to call or edit it. */
export function EmergencyCard({ name, relationship, phone, firstName, onSave }: { name: string | null; relationship: string | null; phone: string | null; firstName: string; onSave: Save }) {
  const initial = (): EmergencyForm => ({ name: name ?? "", relationship: relationship ?? "", phone: phone ?? "" });
  const ed = useCardEditor<EmergencyForm>("emergency", initial);
  const f = ed.form;
  const has = Boolean(name || phone);
  const callName = name?.trim().split(/\s+/)[0];
  return (
    <ProfileCard id="panel-emergency" highlight={ed.open} data-card="emergency">
      <div className="flex items-center justify-between gap-3 px-5 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-lilac-50 text-lilac-700">
            <PersonIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="font-semibold text-charcoal">Emergency contact</p>
            <p className="truncate text-sm text-charcoal/70" data-emergency-summary>
              {has ? [name ?? "Name not recorded", relationship].filter(Boolean).join(" · ") : "Not recorded"}
            </p>
          </div>
        </div>
        {ed.open ? (
          <span className="rounded-full bg-lilac-100 px-2.5 py-0.5 text-xs font-semibold text-lilac-700">Editing</span>
        ) : (
          <button type="button" className="btn-secondary min-h-[44px] shrink-0 px-3.5" onClick={ed.begin} data-emergency-edit>
            {has ? "View or edit" : "Add"}
          </button>
        )}
      </div>
      {ed.open && (
        <>
          {phone && (
            <div className="flex items-center justify-between gap-3 border-t border-charcoal/10 px-5 py-3 sm:px-6">
              <span className="tabular-nums text-charcoal">{phone}</span>
              <a href={telHref(phone)} className="btn-secondary min-h-[44px]" data-emergency-call-card>
                <PhoneIcon className="h-4 w-4" />
                Call {callName ?? ""}
              </a>
            </div>
          )}
          <form
            className="flex flex-col gap-4 border-t border-charcoal/10 px-5 py-5 sm:px-6"
            onSubmit={(e) => {
              e.preventDefault();
              ed.submit(checkEmergencyForm(f), () =>
                onSave({ emergency_contact_name: f.name.trim() || null, emergency_contact_relationship: f.relationship.trim() || null, emergency_contact_phone: f.phone.trim() || null })
              );
            }}
            noValidate
            data-editor="emergency"
          >
            <p className="text-sm text-charcoal/70">For {firstName}. Contact details stay as they are; only the emergency contact changes.</p>
            <div>
              <label className={label} htmlFor="em-name">Full name</label>
              <input id="em-name" className="input" maxLength={120} value={f.name} onChange={(e) => ed.set("name", e.target.value)} />
            </div>
            <div>
              <label className={label} htmlFor="em-rel">Relationship to {firstName}</label>
              <input id="em-rel" className="input" maxLength={80} value={f.relationship} onChange={(e) => ed.set("relationship", e.target.value)} />
            </div>
            <div>
              <label className={label} htmlFor="em-phone">Mobile number</label>
              <input id="em-phone" type="tel" inputMode="tel" className="input" maxLength={40} value={f.phone} onChange={(e) => ed.set("phone", e.target.value)} />
            </div>
            <EditorButtons dirty={ed.dirty} pending={ed.pending} onCancel={ed.cancel} error={ed.error} />
          </form>
        </>
      )}
      <Saved show={ed.saved} />
    </ProfileCard>
  );
}

/** "Meet your teachers" in family welcome emails, as a switch. */
export function FamilyEmailsCard({ staffId, firstName, on, hasRoom, hasPhoto }: { staffId: string; firstName: string; on: boolean; hasRoom: boolean; hasPhoto: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(on);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <ProfileCard data-family-email-toggle>
      <label className="flex cursor-pointer items-center justify-between gap-4 px-5 py-4 sm:px-6">
        <span className="flex min-w-0 items-center gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-charcoal/[0.05] text-charcoal/80">
            <MailIcon className="h-5 w-5" />
          </span>
          <span className="min-w-0">
            <span className="block font-semibold text-charcoal">Family welcome emails</span>
            <span className="block text-sm text-charcoal/70">
              Show {firstName} in “Meet your teachers”{hasPhoto ? ", with their profile photo" : ""}
            </span>
            <span className="block text-xs text-charcoal/60">{hasRoom ? "Shown to families of children starting in their room." : "They need a usual room to be shown."} Tick only with their agreement.</span>
          </span>
        </span>
        <span className="relative inline-flex shrink-0">
          <input
            type="checkbox"
            role="switch"
            aria-checked={value}
            className="peer sr-only"
            checked={value}
            disabled={pending}
            onChange={(e) => {
              const next = e.target.checked;
              setValue(next);
              start(async () => {
                const r = await setStaffInFamilyEmails({ staffId, show: next });
                if (!r.ok) {
                  setValue(!next);
                  setError(r.error);
                } else {
                  setError(null);
                  router.refresh();
                }
              });
            }}
            data-family-email-on
          />
          <span aria-hidden="true" className="h-7 w-12 rounded-full bg-charcoal/20 transition-colors peer-checked:bg-lilac-700 peer-focus-visible:ring-2 peer-focus-visible:ring-lilac-700 peer-focus-visible:ring-offset-2" />
          <span aria-hidden="true" className="absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
        </span>
      </label>
      {error && (
        <p role="alert" className="mx-5 mb-4 text-sm text-charcoal sm:mx-6">
          {error}
        </p>
      )}
    </ProfileCard>
  );
}

/** The induction pack, at a glance. */
export function InductionCard({ staffId, completedOn, checked, total, signedOn }: { staffId: string; completedOn: string | null; checked: number; total: number; signedOn: string | null }) {
  const done = Boolean(completedOn);
  return (
    <ProfileCard id="panel-induction" data-card="induction">
      <div className="flex items-center justify-between gap-3 px-5 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3.5">
          <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", done ? "bg-status-readyBg text-status-ready" : "bg-lilac-50 text-lilac-700")}>
            {done ? <CheckCircleIcon className="h-5 w-5" /> : <ClockIcon className="h-5 w-5" />}
          </span>
          <div className="min-w-0">
            <p className="font-semibold text-charcoal">Induction</p>
            <p className="text-sm text-charcoal/70" data-induction-status>
              {done ? `Completed ${longDate(completedOn!.slice(0, 10))}` : checked > 0 ? `In progress · ${checked} of ${total} items ticked` : "Not started"}
              {!done && signedOn ? ` · signed ${longDate(signedOn.slice(0, 10))}` : ""}
            </p>
          </div>
        </div>
        <Link href={`/staff/${staffId}/induction`} className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-lilac-700 hover:underline max-sm:min-h-[44px]">
          {done ? "Open pack" : checked > 0 ? "Continue" : "Start"}
          <ChevronRightIcon className="h-4 w-4" />
        </Link>
      </div>
    </ProfileCard>
  );
}

/** General notes: visible to anyone who can view the profile, edited in place. */
export function GeneralNotesCard({ notes, onSave }: { notes: string | null; onSave: Save }) {
  const ed = useCardEditor<{ text: string }>("notes", () => ({ text: notes ?? "" }));
  return (
    <ProfileCard id="panel-general-notes" highlight={ed.open} data-card="notes">
      <CardHead title="General notes" action={!ed.open && <EditButton onClick={ed.begin}>Edit</EditButton>} />
      <p className="-mt-1 px-5 pb-3 text-sm text-charcoal/70 sm:px-6">Visible to anyone who can view this profile.</p>
      {ed.open ? (
        <form
          className="flex flex-col gap-3 border-t border-charcoal/10 px-5 py-4 sm:px-6"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            ed.submit(ed.form.text.length > 4000 ? "Keep notes under 4,000 characters." : null, () => onSave({ notes: ed.form.text.trim() || null }));
          }}
          data-editor="notes"
        >
          <label className="sr-only" htmlFor="general-notes">General notes</label>
          <textarea id="general-notes" className="input min-h-[120px]" value={ed.form.text} onChange={(e) => ed.set("text", e.target.value)} />
          <EditorButtons dirty={ed.dirty} pending={ed.pending} onCancel={ed.cancel} error={ed.error} />
        </form>
      ) : (
        <p className={cn("whitespace-pre-line break-words border-t border-charcoal/10 px-5 py-4 text-[0.95rem] sm:px-6", notes ? "text-charcoal" : "text-charcoal/60")} data-general-notes>
          {notes || "No general notes recorded."}
        </p>
      )}
      <Saved show={ed.saved} />
    </ProfileCard>
  );
}

/** Pay (admin logins): hidden until Show, for a shared screen. Changed in Edit profile, as before. */
export function PayCard({ payRate, taxCode, step, recognisedService }: { payRate: number | null; taxCode: string | null; step: string | null; recognisedService: string | null }) {
  const [reveal, setReveal] = useState(false);
  const { openEdit } = useRecordEdit();
  const hide = (v: string) => (reveal ? v : v.replace(/[0-9A-Za-z]/g, "•"));
  return (
    <ProfileCard id="panel-pay" data-card="pay">
      <CardHead title="Pay" action={<EditButton onClick={openEdit}>Edit</EditButton>} />
      <Rows
        rows={[
          { label: "Hourly rate", key: "rate", value: payRate !== null ? <span className="tabular-nums">{hide(`$${payRate.toFixed(2)}`)}</span> : "Not recorded", muted: payRate === null },
          { label: "Tax code", key: "tax", value: taxCode ? hide(taxCode) : "Not recorded", muted: !taxCode },
          { label: "Pay parity step", key: "step", value: step ?? "Not recorded", muted: !step },
          { label: "Recognised service", key: "service", value: recognisedService ?? "Not recorded", muted: !recognisedService },
        ]}
      />
      <div className="flex items-center justify-between border-t border-charcoal/10 px-5 py-3 sm:px-6">
        <span className="flex items-center gap-1.5 text-sm text-charcoal/60">
          <LockIcon className="h-4 w-4" />
          Private
        </span>
        {(payRate !== null || taxCode) && (
          <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-lilac-700 hover:underline max-sm:min-h-[44px]" onClick={() => setReveal((r) => !r)} aria-pressed={reveal} data-pay-reveal>
            {reveal ? "Hide details" : "Reveal details"}
            <ChevronRightIcon className="h-4 w-4" />
          </button>
        )}
      </div>
      <p className="border-t border-charcoal/10 px-5 py-3 text-xs text-charcoal/60 sm:px-6">Pay rate and tax code are changed in Edit profile; step and recognised service under Qualifications.</p>
    </ProfileCard>
  );
}
