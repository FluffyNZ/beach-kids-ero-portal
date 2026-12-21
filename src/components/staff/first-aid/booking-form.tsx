"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightIcon, CalendarIcon, ChevronDownIcon, ClockIcon, InfoIcon, MailIcon, MapPinIcon, MedkitIcon, PeopleIcon, PersonIcon, PlusIcon } from "@/components/icons";
import { Modal } from "@/components/ui/modal";
import { cancelFirstAidBooking, prepareFirstAidEmails, saveFirstAidBooking } from "@/lib/actions/first-aid";
import { firstAidBookingDesign } from "@/lib/email-design/presets";
import { normalizeDesign } from "@/lib/email-design/model";
import { fillDesign, renderDesignEmail } from "@/lib/email-design/render";
import {
  COURSE_LABEL, DEFAULT_PROVIDER, bookingProblem, clockTime, emailValues, firstNameOf, longDate, previewFor, subjectFor,
  type CourseType, type FirstAidBookingInput, type StaffOption,
} from "@/lib/first-aid/booking";
import { cn } from "@/lib/utils";
import { EmailFrame, FirstAidCrumbs, PersonDot, PersonSwitch, PreviewHeading } from "./parts";

export type BookingFormProps = {
  id: string;
  version: number | null;
  initial: FirstAidBookingInput;
  staff: StaffOption[];
  sender: Record<string, string | null>;
  logoUrl: string;
  /** The profile the page was opened from (for the breadcrumb). */
  fromStaffId: string | null;
};

const card = "rounded-[20px] border border-[#E6E2EC] bg-white px-5 py-5 sm:px-6";
const fieldLabel = "mb-1.5 block text-[13px] font-semibold text-charcoal";
const box = "relative flex min-h-[44px] w-full items-center gap-2.5 rounded-xl border border-[#DCD8E2] bg-white px-3.5 text-[15px] text-charcoal focus-within:border-charcoal/40 focus-within:ring-2 focus-within:ring-charcoal/10";
const PREVIEW_LINK = "https://earlydesk.nz/first-aid/calendar/preview";

export function FirstAidBookingForm(props: BookingFormProps) {
  const router = useRouter();
  const [b, setB] = useState<FirstAidBookingInput>(props.initial);
  const [version, setVersion] = useState<number | null>(props.version);
  const [saved, setSaved] = useState<string>(props.version === null ? "" : JSON.stringify(props.initial));
  const [mode, setMode] = useState<"own" | "colleague">(props.initial.staffIds.filter(Boolean).length > 1 ? "colleague" : "own");
  const [noteOpen, setNoteOpen] = useState(Boolean(props.initial.note.trim()));
  const [tab, setTab] = useState<"booking" | "preview">("booking");
  const [shown, setShown] = useState<string>(props.initial.staffIds[0] ?? "");
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [pending, start] = useTransition();
  const busy = useRef(false);

  const staffIds = mode === "colleague" ? b.staffIds.slice(0, 2) : b.staffIds.slice(0, 1);
  const current: FirstAidBookingInput = { ...b, staffIds: staffIds.filter(Boolean) };
  const dirty = JSON.stringify(current) !== saved;
  const problem = bookingProblem(current);
  const person = (id: string) => props.staff.find((s) => s.id === id) ?? null;
  const people = current.staffIds.map(person).filter((p): p is StaffOption => Boolean(p));
  const shownId = people.some((p) => p.id === shown) ? shown : people[0]?.id ?? "";
  const set = <K extends keyof FirstAidBookingInput>(k: K, v: FirstAidBookingInput[K]) => { setB((x) => ({ ...x, [k]: v })); setMsg(null); };
  const setStaff = (i: 0 | 1, id: string) => { setB((x) => { const ids = [...x.staffIds]; ids[i] = id; return { ...x, staffIds: ids }; }); setMsg(null); };

  // The live preview: the real email design, filled in from what's on screen.
  const html = useMemo(() => {
    const p = people.find((x) => x.id === shownId);
    if (!p) return "";
    const colleague = people.find((x) => x.id !== p.id) ?? null;
    const values = emailValues({ booking: current, person: p, colleague, calendarUrl: PREVIEW_LINK, sender: props.sender });
    const dash = (v: string) => v || "—";
    const filled = fillDesign(normalizeDesign(firstAidBookingDesign()), subjectFor(current.provider, current.course), previewFor(current), {
      ...values,
      provider: dash(values.provider),
      course_date: current.date ? values.course_date : "Date to be confirmed",
      course_time: current.start && current.end ? values.course_time : "—",
      venue: dash(values.venue),
      staff_note: current.note.trim(),
    });
    return renderDesignEmail(filled.design, { subject: filled.subject, previewText: filled.previewText, logoUrl: props.logoUrl });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(current), shownId, props.logoUrl]);

  const save = async (): Promise<number | null> => {
    const res = await saveFirstAidBooking({ ...current, id: props.id, version });
    if (!res.ok) { setMsg({ text: res.error, error: true }); return null; }
    setVersion(res.version);
    setSaved(JSON.stringify(current));
    return res.version;
  };
  const onSave = () => start(async () => {
    if (busy.current) return;
    busy.current = true;
    setMsg(null);
    const wasNew = version === null;
    const v = await save();
    busy.current = false;
    if (v === null) return;
    setMsg({ text: "Booking saved and added to the Calendar. No emails have been sent.", error: false });
    if (wasNew) router.replace(`/staff/first-aid/${props.id}?saved=1`);
    else router.refresh();
  });
  const onPrepare = () => start(async () => {
    if (busy.current) return;
    busy.current = true;
    setMsg(null);
    // Valid changes are saved once, first; the emails are made from the saved booking.
    const v = dirty || version === null ? await save() : version;
    if (v === null) { busy.current = false; return; }
    const res = await prepareFirstAidEmails({ id: props.id, version: v });
    busy.current = false;
    if (!res.ok) { setMsg({ text: res.error, error: true }); return; }
    router.push(`/staff/first-aid/${props.id}/emails`);
  });
  const onCancelBooking = () => start(async () => {
    if (version === null) return;
    const res = await cancelFirstAidBooking({ id: props.id, version });
    if (!res.ok) { setMsg({ text: res.error, error: true }); setConfirmCancel(false); return; }
    setConfirmCancel(false);
    router.replace(props.fromStaffId ? `/staff/${props.fromStaffId}?tab=qualifications#panel-first-aid` : "/calendar");
    router.refresh();
  });

  const countLabel = people.length > 1 ? `${people.length} staff` : "1 person";
  const one = people.length <= 1;
  const prepareLabel = one ? "Prepare email" : "Prepare emails";

  const form = (
    <div className="flex flex-col gap-4">
      <section className={card} aria-labelledby="fa-course" data-first-aid-course>
        <h2 id="fa-course" className="text-[19px] font-semibold tracking-[-0.01em] text-charcoal">Course details</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={fieldLabel}>Provider</span>
            <span className={box}>
              <MedkitIcon className="h-[18px] w-[18px] shrink-0 text-charcoal/70" />
              <input className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[15px] outline-none" maxLength={80} value={b.provider} onChange={(e) => set("provider", e.target.value)} data-fa-provider />
            </span>
          </label>
          <label className="block">
            <span className={fieldLabel}>Course type</span>
            <span className={box}>
              <select className="min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 pr-6 text-[15px] outline-none" value={b.course} onChange={(e) => set("course", e.target.value as CourseType)} data-fa-course>
                <option value="recertification">{COURSE_LABEL.recertification}</option>
                <option value="full">{COURSE_LABEL.full}</option>
              </select>
              <ChevronDownIcon className="pointer-events-none absolute right-3.5 h-4 w-4 text-charcoal/60" />
            </span>
          </label>
        </div>
        <label className="mt-4 block">
          <span className={fieldLabel}>Course date</span>
          <span className={box}>
            <CalendarIcon className="h-[18px] w-[18px] shrink-0 text-charcoal/70" />
            <span className={cn("flex-1", !b.date && "text-charcoal/45")} aria-hidden="true">{b.date ? longDate(b.date) : "Choose a date"}</span>
            <ChevronDownIcon className="h-4 w-4 text-charcoal/60" />
            <input type="date" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={b.date} onChange={(e) => set("date", e.target.value)} aria-label="Course date" data-fa-date onClick={(e) => (e.currentTarget as any).showPicker?.()} />
          </span>
        </label>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4">
          {(["start", "end"] as const).map((k) => (
            <label key={k} className="block">
              <span className={fieldLabel}>{k === "start" ? "Start time" : "Finish time"}</span>
              <span className={box}>
                <ClockIcon className="h-[18px] w-[18px] shrink-0 text-charcoal/70" />
                <span className={cn("flex-1", !b[k] && "text-charcoal/45")} aria-hidden="true">{b[k] ? clockTime(b[k]) : "Add a time"}</span>
                <input type="time" step={300} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={b[k]} onChange={(e) => set(k, e.target.value)} aria-label={k === "start" ? "Start time" : "Finish time"} data-fa-time={k} onClick={(e) => (e.currentTarget as any).showPicker?.()} />
              </span>
            </label>
          ))}
        </div>
        <label className="mt-4 block">
          <span className={fieldLabel}>Venue</span>
          <span className={box}>
            <MapPinIcon className="h-[18px] w-[18px] shrink-0 text-charcoal/70" />
            <input className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[15px] outline-none" maxLength={160} value={b.venue} onChange={(e) => set("venue", e.target.value)} placeholder="Where the course is held" data-fa-venue />
          </span>
        </label>
        {noteOpen ? (
          <label className="mt-4 block">
            <span className={fieldLabel}>Note for staff <span className="font-normal text-charcoal/55">(optional, in each email)</span></span>
            <textarea className="input min-h-[5rem] text-[15px]" maxLength={1000} value={b.note} onChange={(e) => set("note", e.target.value)} placeholder="For example: please bring your lunch." data-fa-note />
          </label>
        ) : (
          <button type="button" className="mt-4 inline-flex min-h-[40px] items-center gap-1.5 text-[13px] font-semibold text-lilac-700 hover:underline" onClick={() => setNoteOpen(true)} data-fa-add-note>
            <PlusIcon className="h-3.5 w-3.5" />
            Add a note for staff
          </button>
        )}
      </section>

      <section className={card} aria-labelledby="fa-who" data-first-aid-who>
        <div className="flex items-center justify-between gap-3">
          <h2 id="fa-who" className="text-[19px] font-semibold tracking-[-0.01em] text-charcoal">Who&apos;s attending?</h2>
          <span className="rounded-full bg-[#F1EEF7] px-2.5 py-1 text-[11px] font-semibold text-lilac-700" data-fa-count>{countLabel}</span>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Who's attending">
          {([["own", "On their own", PersonIcon], ["colleague", "With a colleague", PeopleIcon]] as const).map(([k, label, Icon]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={mode === k}
              onClick={() => { setMode(k); setMsg(null); }}
              className={cn(
                "inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-2 text-[13.5px] font-semibold transition-colors sm:gap-2 sm:px-3 sm:text-[14px]",
                mode === k ? "border-[#B9ADDC] bg-[#F3F0F8] text-lilac-700" : "border-[#DCD8E2] bg-white text-charcoal hover:bg-charcoal/[0.03]"
              )}
              data-fa-mode={k}
            >
              <Icon className="h-[18px] w-[18px]" />
              {label}
            </button>
          ))}
        </div>
        <div className={cn("mt-4 grid grid-cols-1 gap-4", mode === "colleague" && "sm:grid-cols-2")}>
          <StaffPicker label="Staff member" value={b.staffIds[0] ?? ""} onChange={(id) => setStaff(0, id)} staff={props.staff} exclude={mode === "colleague" ? b.staffIds[1] : undefined} attr="0" />
          {mode === "colleague" && <StaffPicker label="Attending with" value={b.staffIds[1] ?? ""} onChange={(id) => setStaff(1, id)} staff={props.staff} exclude={b.staffIds[0]} second attr="1" />}
        </div>
        <p className="mt-3 text-[12.5px] text-charcoal/60" data-fa-who-hint>
          {mode === "colleague" ? "Each person gets their own email saying who’s going with them." : people[0] ? `Only ${firstNameOf(people[0].name)} will receive a booking email.` : "Choose who’s attending."}
        </p>
      </section>

      {msg && (
        <p role={msg.error ? "alert" : "status"} className={cn("rounded-xl px-4 py-3 text-sm", msg.error ? "bg-status-actionBg text-charcoal" : "bg-[#F3F0F8] text-charcoal")} data-fa-msg>
          {msg.text}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3 max-sm:grid max-sm:grid-cols-2">
        <button type="button" className="btn-secondary min-h-[48px] whitespace-nowrap rounded-xl px-5 text-[15px] max-sm:px-3 font-semibold" disabled={pending || Boolean(problem) || (!dirty && version !== null)} onClick={onSave} data-fa-save>
          {pending ? "Saving…" : "Save booking"}
        </button>
        <button type="button" className="btn-primary min-h-[48px] whitespace-nowrap rounded-xl px-5 text-[15px] max-sm:px-3 font-semibold" disabled={pending || Boolean(problem)} onClick={onPrepare} data-fa-prepare>
          <MailIcon className="h-[18px] w-[18px]" />
          {prepareLabel}
          <ArrowRightIcon className="h-[18px] w-[18px]" />
        </button>
      </div>
      <p className="flex items-start gap-2 text-[12.5px] leading-5 text-charcoal/60" data-fa-footnote>
        <InfoIcon className="mt-0.5 h-4 w-4 shrink-0" />
        {problem && dirty ? problem : "Saving adds this booking to the Calendar. Nothing is sent until you review the emails. The current certificate and expiry date stay as they are."}
      </p>
      {version !== null && (
        <button type="button" className="self-start text-[13px] font-medium text-charcoal/60 underline-offset-4 hover:text-status-action hover:underline" onClick={() => setConfirmCancel(true)} data-fa-cancel>
          Cancel this booking
        </button>
      )}
      <Modal open={confirmCancel} onClose={() => setConfirmCancel(false)} title="Cancel this booking?">
        <div className="flex flex-col gap-4 text-sm text-charcoal" data-fa-cancel-confirm>
          <p>It comes off the Calendar and each person&apos;s profile, and the &ldquo;Add to calendar&rdquo; links in any emails stop working. The booking is kept in the history. Nobody is emailed.</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setConfirmCancel(false)}>Keep it</button>
            <button type="button" className="btn-danger min-h-[44px]" disabled={pending} onClick={onCancelBooking} data-fa-cancel-go>Cancel booking</button>
          </div>
        </div>
      </Modal>
    </div>
  );

  const preview = (
    <div className="flex flex-col gap-4" data-first-aid-preview>
      <div className="flex flex-wrap items-center justify-between gap-3 max-lg:hidden">
        <PreviewHeading />
        {people.length > 0 && <PersonSwitch people={people.map((p) => ({ id: p.id, label: firstNameOf(p.name) }))} value={shownId} onChange={setShown} />}
      </div>
      {people.length > 0 && (
        <PersonSwitch className="flex w-full lg:hidden" people={people.map((p) => ({ id: p.id, label: firstNameOf(p.name) }))} value={shownId} onChange={setShown} />
      )}
      {html ? <EmailFrame html={html} title="Email preview" /> : <p className="rounded-2xl border border-dashed border-charcoal/20 px-5 py-10 text-center text-sm text-charcoal/60">Choose who&apos;s attending to see their email.</p>}
      <div className="grid grid-cols-2 gap-3 lg:hidden">
        <button type="button" className="btn-secondary min-h-[48px] rounded-xl text-[15px] font-semibold" onClick={() => setTab("booking")}>Booking</button>
        <button type="button" className="btn-primary min-h-[48px] rounded-xl text-[15px] font-semibold" disabled={pending || Boolean(problem)} onClick={onPrepare} data-fa-review-mobile>Review {one ? "email" : "emails"}</button>
      </div>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-[1180px]" data-first-aid-booking>
      <div className="grid grid-cols-1 gap-x-11 gap-y-4 lg:grid-cols-[minmax(0,486px)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <FirstAidCrumbs staffId={props.fromStaffId} />
          <h1 className="text-[28px] font-bold tracking-[-0.02em] text-charcoal sm:text-[34px]">First aid booking</h1>
          <div className="flex gap-6 border-b border-charcoal/10 lg:hidden" role="tablist" aria-label="Booking or email preview">
            {(["booking", "preview"] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                className={cn("-mb-px min-h-[44px] border-b-2 text-[14px] font-semibold", tab === k ? "border-lilac-700 text-lilac-700" : "border-transparent text-charcoal/60")} data-fa-tab={k}>
                {k === "booking" ? "Booking" : "Email preview"}
              </button>
            ))}
          </div>
          <div className={cn("mt-1", tab !== "booking" && "max-lg:hidden")}>{form}</div>
          <div className={cn("lg:hidden", tab !== "preview" && "hidden")}>{preview}</div>
        </div>
        <div className="max-lg:hidden lg:pt-1">{preview}</div>
      </div>
    </div>
  );
}

function StaffPicker({ label, value, onChange, staff, exclude, second = false, attr }: { label: string; value: string; onChange: (id: string) => void; staff: StaffOption[]; exclude?: string; second?: boolean; attr: string }) {
  const chosen = staff.find((s) => s.id === value);
  return (
    <label className="block">
      <span className={fieldLabel}>{label}</span>
      <span className={cn(box, "min-h-[46px] pl-2.5")}>
        {chosen ? <PersonDot name={chosen.name} second={second} /> : <span className="h-7 w-7 shrink-0 rounded-full bg-charcoal/5" aria-hidden="true" />}
        <span className={cn("flex-1 truncate text-[14px] font-semibold", !chosen && "font-normal text-charcoal/45")} aria-hidden="true">{chosen ? chosen.name : "Choose someone"}</span>
        <ChevronDownIcon className="h-4 w-4 shrink-0 text-charcoal/60" />
        <select className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} data-fa-staff={attr}>
          <option value="">Choose someone</option>
          {staff.filter((s) => s.id !== exclude).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </span>
    </label>
  );
}
