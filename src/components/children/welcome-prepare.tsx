"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelWelcome, saveRoomTeam, saveWelcomeDraft, saveWelcomePhones, setStaffInFamilyEmails, applyUpdatedWelcomeWording } from "@/lib/actions/onboarding";
import { sendWelcome, sendWelcomeTest, type WelcomeCopyResult } from "@/lib/actions/onboarding-send";
import type { WelcomePrepareData } from "@/lib/data/onboarding";
import { renderDesignEmail } from "@/lib/email-design/render";
import { formatNzDateTime } from "@/lib/nz-time";
import {
  PIN_HIDDEN,
  UPDATE_CARD,
  bookedDays,
  bottlesSuggested,
  buildWelcomeCopy,
  cardDate,
  childNote,
  copyFingerprint,
  copiesLabel,
  effectiveSectionsOff,
  firstDayFor,
  firstName,
  listNames,
  longDate,
  pinOk,
  preselected,
  recipientOptions,
  sectionLabel,
  sectionsOf,
  shortDate,
  teamFor,
  timeRange,
  welcomeChecks,
  freeFor,
  visitsFor,
  SHOW_ALL,
  type CardShow,
  type FirstDay,
  type RoomTeam,
  type Visit,
  type WelcomePhone,
} from "@/lib/onboarding/welcome";
import { SettlingPlanEditor } from "@/components/children/settling-plan";
import { WelcomeSchedulePanel } from "@/components/children/welcome-schedule";
import { cn } from "@/lib/utils";

type Ready = Extract<WelcomePrepareData, { state: "ready" }>;
const box = "rounded-2xl border border-charcoal/10 bg-white px-5 py-4";
const field = "rounded-xl border border-charcoal/15 px-3 py-2 text-sm";
const h2 = "text-sm font-semibold text-charcoal";
const hint = "text-xs text-charcoal/70";
const timeOf = (iso: string) => { try { return new Date(iso).toLocaleTimeString("en-NZ", { hour: "numeric", minute: "2-digit" }); } catch { return "earlier"; } };

export function WelcomePrepare({ data }: { data: Ready }) {
  const router = useRouter();
  const editing = data.editing;
  // An updated settling visits email (0147): visits only, no fees, first days, teachers or sign-in code.
  const isUpdate = data.step === "settling_update";
  const hasVisits = (id: string) => (data.settling?.[id]?.visits.length ?? 0) > 0;
  const [childIds, setChildIds] = useState<string[]>(() =>
    editing ? editing.childIds : isUpdate
      ? data.children.filter((c) => !c.welcome && hasVisits(c.id) && (data.fromChildId ? c.id === data.fromChildId : data.plans[c.id]?.sent)).map((c) => c.id)
      : data.children.filter((c) => preselected(c, data.today) || (c.id === data.fromChildId && !c.welcome)).map((c) => c.id)
  );
  const options = useMemo(() => recipientOptions({ selected: childIds, contacts: data.contacts, billPayer: { name: data.family.name, email: data.family.email } }), [childIds, data]);
  const [picked, setPicked] = useState<Record<string, boolean>>(() => (editing ? Object.fromEntries(editing.recipients.map((r) => [r.key, true])) : {}));
  // Whether this page was opened on a saved draft. A new welcome that's saved part-way keeps its ticked recipients.
  const [openedDraft] = useState(Boolean(editing));
  const recipientOn = (key: string, suggested: boolean) => picked[key] ?? (openedDraft ? false : suggested);
  const recipients = options.filter((o) => !o.blocked && recipientOn(o.key, o.suggested));
  const [includeFees, setIncludeFees] = useState(isUpdate ? false : editing ? editing.includeFees : true);

  // An edited template is used as it is; the updated wording can be looked at first.
  const [tryUpdated, setTryUpdated] = useState(false);
  const [confirmUpdate, setConfirmUpdate] = useState(false);
  const tpl = tryUpdated && data.updatedTemplate ? data.updatedTemplate : { design: data.template, subject: data.subject, previewText: data.previewText };
  const sections = useMemo(() => sectionsOf(tpl.design), [tpl.design]);
  const [off, setOff] = useState<string[]>(() => (editing ? effectiveSectionsOff(editing.sectionsOff, editing.options.layout, sectionsOf(data.template)) : []));

  const [visits, setVisits] = useState<Record<string, Visit[]>>(editing?.visits ?? {});
  const [first, setFirst] = useState<Record<string, FirstDay>>(editing?.options.first ?? {});
  // What each child's card shows: settling visits, regular days, or both (0146).
  const [cardChoice, setCards] = useState<Record<string, CardShow>>(editing?.options.cards ?? {});
  const cards: Record<string, CardShow> = isUpdate ? Object.fromEntries(data.children.map((c) => [c.id, UPDATE_CARD])) : cardChoice;
  const showOf = (id: string) => cards[id] ?? SHOW_ALL;
  const [oneOff, setOneOff] = useState<Record<string, { start: string; end: string }>>({});
  const [note, setNote] = useState(editing?.note ?? "");
  const [bottlesPick, setBottlesPick] = useState<boolean | null>(editing?.options.bottles ?? null);
  const [play, setPlay] = useState<boolean>(editing?.options.play !== false);
  const [team, setTeam] = useState<RoomTeam>(data.team);
  const [teamNote, setTeamNote] = useState<Record<string, string>>({});
  const savedPhones: WelcomePhone[] = data.centre.phones ?? [];
  const [phones, setPhones] = useState<WelcomePhone[]>(() => [0, 1].map((i) => savedPhones[i] ?? { label: "", number: "" }));
  const [phoneNote, setPhoneNote] = useState<string | null>(null);
  const typedPhones = phones.filter((p) => p.number.trim() || p.label.trim());
  const phonesDirty = JSON.stringify(typedPhones.map((p) => [p.label.trim(), p.number.trim()])) !== JSON.stringify(savedPhones.map((p) => [p.label, p.number]));
  // The sign-in code lives only here, in this page, until the email is approved. It's never saved or sent to the server from here.
  const [pin, setPin] = useState<{ on: boolean; key: string | null; code: string; confirmed: boolean; reveal: boolean; stored?: boolean }>({ on: false, key: null, code: "", confirmed: false, reveal: false });

  const [view, setView] = useState<"desktop" | "phone">("desktop");
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  // Stage 2: test, approve and send.
  const [confirming, setConfirming] = useState(false);
  const [testTo, setTestTo] = useState(data.testAddresses[0] ?? "");
  const [testNote, setTestNote] = useState<string | null>(null);
  // Tests sent from this browser: whose copy, exactly what it said (its fingerprint) and when. Used to say,
  // before approving, whether each copy is still what was tested. Never holds a sign-in code.
  const testedKey = `welcome-tested:${data.family.id}`;
  const [tested, setTested] = useState<Record<string, { fp: string; at: string; to: string }>>({});
  useEffect(() => {
    try { const raw = window.sessionStorage.getItem(testedKey); if (raw) setTested(JSON.parse(raw)); } catch { /* no storage: tests are remembered for this visit only */ }
  }, [testedKey]);
  const rememberTest = (key: string, fp: string, to: string) =>
    setTested((t) => {
      const next = { ...t, [key]: { fp, at: new Date().toISOString(), to } };
      try { window.sessionStorage.setItem(testedKey, JSON.stringify(next)); } catch { /* as above */ }
      return next;
    });
  const [results, setResults] = useState<WelcomeCopyResult[] | null>(null);
  // An address alone in the personal line is asked about once (it may have been meant for a test).
  const [noteKept, setNoteKept] = useState(false);
  // Schedule send (0154): never with a sign-in code.
  const [scheduling, setScheduling] = useState(false);

  const chosen = childIds.map((id) => data.details[id]).filter(Boolean);
  const bottles = bottlesPick ?? bottlesSuggested(chosen);
  const recipient = recipients.find((r) => r.key === previewKey) ?? recipients[0] ?? null;
  const pinRecipient = pin.on ? recipients.find((r) => r.key === pin.key) ?? null : null;
  // A code on file (0145, admins): never on this page; the preview shows dots and the server reads it when sending.
  const onFile = Boolean(pinRecipient && (data.codesOnFile ?? []).includes(pinRecipient.key));
  const useStored = Boolean(pin.stored && onFile);
  const pinReady = Boolean(pinRecipient && !pinRecipient.pinBlocked && (useStored || pinOk(pin.code)));
  const roomsOfChosen = Array.from(new Map(chosen.filter((c) => c.room).map((c) => [c.room!.id, c.room!])).values());

  // Once a child has a Settling-in Plan its visits come from there; a draft's own visits are only for children without one.
  const shownVisits = visitsFor(childIds, visits, data.settling);
  const copyFor = (r: NonNullable<typeof recipient>, showCode: boolean) =>
    buildWelcomeCopy(tpl.design, tpl.subject, tpl.previewText, {
      today: data.today, children: chosen, recipient: r, visits: shownVisits, first, cardShow: cards, free: freeFor(data.settling), sectionsOff: off, includeFees, teachers: data.teachers, team, billing: data.billing, centre: { ...data.centre, phones: typedPhones }, note, bottles, play,
      pin: pinReady && r.key === pin.key ? { shown: showCode && !useStored ? pin.code : PIN_HIDDEN } : null,
    });

  const copy = useMemo(
    () => (recipient ? copyFor(recipient, pin.reveal) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recipient?.key, recipient?.childIds.join(), childIds.join(), JSON.stringify([visits, first, cards, team, off, note, bottles, play, includeFees, pin, tryUpdated, phones]), data]
  );
  const html = useMemo(() => (copy ? renderDesignEmail(copy.design, { subject: copy.subject, previewText: copy.previewText, logoUrl: data.logoUrl }) : null), [copy, data.logoUrl]);

  const offSet = new Set(off);
  const checks = welcomeChecks({
    today: data.today, children: chosen, recipients, includeFees, visits: shownVisits, first, cardShow: cards, teachers: data.teachers, team, billing: data.billing, familyId: data.family.id,
    feesSectionOff: sections.some((s) => s.hasFees && offSet.has(s.id)), teachersSectionOff: isUpdate || sections.some((s) => s.hasTeachers && offSet.has(s.id)), signInSectionOff: isUpdate || sections.some((s) => s.hasSignIn && offSet.has(s.id)),
    pin: pin.on ? { on: true, recipientKey: pin.key, code: pin.code, confirmed: pin.confirmed, stored: useStored } : null,
    missing: Array.from(new Set(recipients.flatMap((r) => copyFor(r, false).missing))),
  });
  const blocking = checks.filter((c) => c.blocking);

  const toggleChild = (id: string, on: boolean) => setChildIds((ids) => (on ? [...ids, id] : ids.filter((x) => x !== id)));
  const setVisit = (childId: string, i: number, patch: Partial<Visit>) => setVisits((v) => ({ ...v, [childId]: (v[childId] ?? []).map((x, n) => (n === i ? { ...x, ...patch } : x)) }));
  const save = () =>
    start(async () => {
      setError(null);
      setSaved(null);
      const res = await saveWelcomeDraft({
        familyId: data.family.id, step: isUpdate ? "settling_update" : "enrolment_confirmed", id: editing?.id ?? null, childIds, recipientKeys: recipients.map((r) => r.key), sectionsOff: off, includeFees, version: editing?.version ?? null,
        visits: Object.fromEntries(childIds.map((id) => [id, (visits[id] ?? []).filter((v) => v.text || v.date)])), first, cards, note, bottles, play,
      });
      if (!res.ok) { setError(res.error); return; }
      setSaved(res.note ?? `Saved as a draft. Nothing has been sent.${pin.on ? " The sign-in code isn't saved with it: it stays only on this page, and you'll type it again if you come back later." : ""}`);
      router.replace(`/children/welcome?email=${res.id}`);
      router.refresh();
    });

  const teamDirty = roomsOfChosen.some((room) => JSON.stringify(team[room.id] ?? []) !== JSON.stringify(data.team[room.id] ?? []));
  // What stops Approve & send (beyond the check list): things previewed here that aren't saved.
  const notSaved = [teamDirty ? "Save the room team order first (or put it back)." : null, phonesDirty ? "Save the phone numbers first (or clear them)." : null, tryUpdated ? "You're previewing the updated wording. Go back to your wording, or choose Use updated wording." : null].filter((x): x is string => Boolean(x));
  const canSend = data.sendReady && blocking.length === 0 && notSaved.length === 0 && recipients.length > 0 && chosen.length > 0;

  /** Saves the draft exactly as it is on screen and gives back its id and version. */
  const saveNow = async (): Promise<{ id: string; version: number } | null> => {
    const res = await saveWelcomeDraft({
      familyId: data.family.id, step: isUpdate ? "settling_update" : "enrolment_confirmed", id: editing?.id ?? null, childIds, recipientKeys: recipients.map((r) => r.key), sectionsOff: off, includeFees, version: editing?.version ?? null,
      visits: Object.fromEntries(childIds.map((id) => [id, (visits[id] ?? []).filter((v) => v.text || v.date)])), first, cards, note, bottles, play,
    });
    if (!res.ok) { setError(res.error); return null; }
    if (res.note) { setError(res.note); return null; }
    return { id: res.id, version: res.version ?? (editing ? editing.version + 1 : 1) };
  };
  const sendTest = () =>
    start(async () => {
      setError(null); setTestNote(null);
      if (!recipient) return;
      // A test must be this preview, exactly. Things shown here but not saved would be missing from it.
      if (notSaved.length) { setTestNote(`No test was sent, because it wouldn't match this preview. ${notSaved.join(" ")}`); return; }
      const saved = await saveNow();
      if (!saved) return;
      // The code is never in a test: where it would be, the test shows dots.
      const fingerprint = copyFingerprint(copyFor(recipient, false), recipient.email);
      const res = await sendWelcomeTest({ emailId: saved.id, to: testTo, recipientKey: recipient.key, maskedCode: pinReady && recipient.key === pin.key, fingerprint });
      if (res.ok) rememberTest(recipient.key, fingerprint, res.to);
      setTestNote(res.ok ? `Test sent to you (${res.to}): ${firstName(recipient.name)}'s copy, exactly as previewed${pinReady && recipient.key === pin.key ? ", sign-in code shown as dots" : ""}. Family not emailed.` : res.error);
      router.replace(`/children/welcome?email=${saved.id}`);
      router.refresh();
    });
  const approveAndSend = () =>
    start(async () => {
      setError(null); setResults(null);
      const saved = await saveNow();
      if (!saved) { setConfirming(false); return; }
      const code = pinReady && pin.confirmed && pin.key ? (useStored ? { recipientKey: pin.key, stored: true } : { recipientKey: pin.key, code: pin.code }) : null;
      // Each copy exactly as previewed (the code hidden), so the server can check it's sending the same thing.
      const fingerprints = Object.fromEntries(recipients.map((r) => [r.key, copyFingerprint(copyFor(r, false), r.email)]));
      const res = await sendWelcome({ emailId: saved.id, version: saved.version, fingerprints, pin: code });
      // The code has done its one job: it doesn't stay on this page.
      setPin({ on: false, key: null, code: "", confirmed: false, reveal: false });
      setConfirming(false);
      if (!res.ok) setError(res.error);
      else setResults(res.results);
      router.replace(`/children/welcome?email=${saved.id}`);
      router.refresh();
    });

  const others = data.emails.filter((e) => e.step === data.step && e.id !== editing?.id);
  const word = isUpdate ? "updated visits email" : "welcome";
  const conds = copy?.conds ?? [];

  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,27rem)_minmax(0,1fr)]" data-welcome-prepare>
      <div className="flex flex-col gap-4">
        {editing?.holdReason && (
          <p role="status" className="rounded-2xl border border-status-action/40 bg-status-actionBg px-5 py-4 text-sm text-charcoal" data-welcome-held>
            <span className="font-semibold">Not sent: held at its scheduled time.</span> {editing.holdReason} It&apos;s a draft again; nothing went to the family.
          </p>
        )}
        {others.length > 0 && (
          <div className={cn(box, "text-sm")} data-welcome-others>
            <p className="font-medium text-charcoal">{isUpdate ? "Updated visits emails for this family" : "Welcome emails already started for this family"}</p>
            <ul className="mt-1 flex flex-col gap-1">
              {others.map((e) => (
                <li key={e.id}>
                  <Link href={`/children/welcome?email=${e.id}`} className="text-lilac-700 hover:underline">{listNames(e.childIds.map((id) => data.details[id]?.name ?? "A child"))}</Link>
                  <span className="text-charcoal/70"> · {e.status === "draft" ? (e.holdReason ? "Held, needs review" : "Draft") : e.status === "scheduled" && e.scheduledFor ? `Scheduled · ${formatNzDateTime(e.scheduledFor)}` : e.status[0].toUpperCase() + e.status.slice(1)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {isUpdate && (
          <p className={cn(box, "text-sm text-charcoal")} data-welcome-update-intro>
            A short email with the latest settling visits from each child&apos;s Settling-in Plan, in the same design as the welcome. It goes to the same people and has the same checks. Nothing is sent until you approve it.
          </p>
        )}

        {!isUpdate && data.templateState === "customised" && data.updatedTemplate && (
          <div className={cn(box, "text-sm")} data-welcome-template-update>
            <p className="font-medium text-charcoal">Updated welcome wording is available</p>
            <p className={hint}>Your edited template is being used. Nothing changes unless you choose it, and your version is kept.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="btn-secondary min-h-[40px]" onClick={() => setTryUpdated(!tryUpdated)} data-welcome-preview-updated>{tryUpdated ? "Back to my wording" : "Preview updated welcome"}</button>
              {!confirmUpdate && <button type="button" className="btn-ghost min-h-[40px]" onClick={() => setConfirmUpdate(true)} data-welcome-use-updated>Use updated wording</button>}
            </div>
            {confirmUpdate && (
              <div className="mt-2 flex flex-col gap-2" data-welcome-use-updated-confirm>
                <p>This replaces the template for future welcome emails. Your edited one is kept as a separate, switched-off template. Sent emails don&apos;t change.</p>
                <div className="flex gap-2">
                  <button type="button" className="btn-primary min-h-[40px]" disabled={pending} data-welcome-use-updated-go
                    onClick={() => start(async () => { const r = await applyUpdatedWelcomeWording(); if (r.ok) { setConfirmUpdate(false); setTryUpdated(false); router.refresh(); } else setError(r.error); })}>Use updated wording</button>
                  <button type="button" className="btn-ghost min-h-[40px]" onClick={() => setConfirmUpdate(false)}>Keep mine</button>
                </div>
              </div>
            )}
          </div>
        )}

        <section className={box} data-welcome-children>
          <h2 className={h2}>Children</h2>
          <p className={hint}>{data.family.name}&apos;s family account. One {word} covers every child ticked.</p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {data.children.map((c) => {
              const cn2 = isUpdate
                ? c.welcome && c.welcome.id !== editing?.id ? `Already in an updated visits email (${c.welcome.status})` : !hasVisits(c.id) ? "No upcoming settling visits in their plan" : data.plans[c.id]?.sent ? null : "Their welcome hasn't been sent with these visits"
                : childNote(c, data.today);
              const disabled = Boolean(c.welcome && c.welcome.id !== editing?.id) || (isUpdate && !hasVisits(c.id) && !childIds.includes(c.id));
              return (
                <li key={c.id}>
                  <label className={cn("flex items-start gap-2 text-sm", disabled && "opacity-60")}>
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-600" checked={childIds.includes(c.id)} disabled={disabled} onChange={(e) => toggleChild(c.id, e.target.checked)} data-welcome-child={c.id} />
                    <span>
                      <span className="font-medium text-charcoal">{firstName(c.fullName, c.preferredName)}</span>
                      <span className="text-charcoal/70"> · {c.startDate ? `starts ${shortDate(c.startDate)}` : "no start date"}</span>
                      {cn2 && <span className="block text-xs text-charcoal/60">{cn2}</span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>

        <section className={box} data-welcome-recipients>
          <h2 className={h2}>Who it goes to</h2>
          {options.length === 0 && <p className="mt-2 text-sm text-charcoal/70">No parent, guardian or bill payer with an email address.</p>}
          <ul className="mt-2 flex flex-col gap-1.5">
            {options.map((o) => (
              <li key={o.key}>
                <label className={cn("flex items-start gap-2 text-sm", o.blocked && "opacity-60")}>
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-600" checked={!o.blocked && recipientOn(o.key, o.suggested)} disabled={Boolean(o.blocked)} data-welcome-recipient={o.key}
                    onChange={(e) => { setPicked({ ...picked, [o.key]: e.target.checked }); if (!e.target.checked && pin.key === o.key) setPin({ ...pin, key: null, code: "", confirmed: false, reveal: false }); }} />
                  <span>
                    <span className="font-medium text-charcoal">{o.name}</span>
                    <span className="text-charcoal/70"> · {o.email}</span>
                    <span className="block text-xs text-charcoal/60">
                      {o.blocked ? o.blocked : [o.billing ? "Bill payer" : null, o.guardian ? "Parent or guardian" : null, o.collect.length ? "On the pick-up list" : "Not on the pick-up list", `About ${listNames(o.childIds.map((id) => data.details[id]?.name ?? ""))}`].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-charcoal/60">Someone missing? Only people ticked as a parent or guardian are offered. <Link href="/children/contacts/parents" className="text-lilac-700 hover:underline" data-welcome-guardians-link>Parents and guardians</Link></p>
          {recipients.length > 0 && <p className={cn("mt-2 text-sm", recipients.length > 1 ? "font-medium text-charcoal" : "text-charcoal/70")} data-welcome-copies>{copiesLabel(recipients.length)}{recipients.length > 1 ? " Each shows only that person's children; fees are only in the bill payer's." : ""}</p>}
        </section>

        {chosen.length > 0 && (
          <section className={box} data-welcome-days>
            <h2 className={h2}>{isUpdate ? "Settling visits" : "First few days"}</h2>
            <p className={hint}>{isUpdate ? "The visits come from each child's Settling-in Plan, as they are now. Changes made here are saved to the plan." : "Days and hours come from each child's booking on their start date."} {isUpdate ? "" : data.settling ? "Settling visits come from each child's Settling-in Plan; changes made here are saved to the plan." : "Add the settling visits you've confirmed; none are made up."}</p>
            {chosen.map((c) => {
              const f = firstDayFor(c, first[c.id]);
              const days = bookedDays(c.booking);
              const list = visits[c.id] ?? [];
              const typed = oneOff[c.id] ?? { start: "", end: "" };
              const plan = data.settling ? data.plans[c.id] : undefined;
              const show = showOf(c.id);
              const setShow = (patch: Partial<CardShow>) => setCards({ ...cardChoice, [c.id]: { ...show, ...patch } });
              return (
                <div key={c.id} className="mt-3 border-t border-charcoal/10 pt-3 first:border-t-0" data-welcome-day={c.id}>
                  <p className="text-sm font-medium text-charcoal">{c.name}<span className="font-normal text-charcoal/70"> · {c.room?.name ?? "no room"}</span></p>
                  <p className="text-xs text-charcoal/70">
                    {c.startDate ? `Starts ${longDate(c.startDate)}` : "No start date"} · {days.length ? days.map((d) => `${d.day.slice(0, 3)} ${d.times}`).join(", ") : "no booked days"}
                    {" · "}<Link href={`/children/${c.id}?tab=bookings`} className="text-lilac-700 hover:underline">Edit</Link>
                  </p>
                  {data.settling && !isUpdate && (
                    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-charcoal" data-welcome-show={c.id}>
                      <span className="text-xs text-charcoal/70">Include in {c.name}&apos;s card:</span>
                      <label className="inline-flex items-center gap-2"><input type="checkbox" checked={show.visits} onChange={(e) => setShow({ visits: e.target.checked })} data-welcome-show-visits={c.id} />Settling visits</label>
                      <label className="inline-flex items-center gap-2"><input type="checkbox" checked={show.regular} onChange={(e) => setShow({ regular: e.target.checked })} data-welcome-show-regular={c.id} />Regular days (start date, days and fees)</label>
                    </div>
                  )}
                  {show.regular && f.mismatch && c.startDate && (
                    <div className="mt-2 rounded-xl bg-[#fdf0dc] px-3 py-2 text-sm text-charcoal" data-welcome-first-mismatch={c.id}>
                      <p>{c.name} starts on {longDate(c.startDate, false)} but isn&apos;t booked that day. Which is the first day at the centre?</p>
                      <div className="mt-2 flex flex-col gap-2">
                        {f.suggestion && (
                          <button type="button" className="btn-secondary min-h-[40px] justify-start text-left" data-welcome-first-booked={c.id}
                            onClick={() => setFirst({ ...first, [c.id]: { ...f.suggestion!, forStart: c.startDate } })}>
                            {cardDate(f.suggestion.date)}, {timeRange(f.suggestion.start, f.suggestion.end)} (first booked day)
                          </button>
                        )}
                        <div className="flex flex-wrap items-end gap-2">
                          <label className="flex flex-col text-xs">From<input type="time" className={field} value={typed.start} onChange={(e) => setOneOff({ ...oneOff, [c.id]: { ...typed, start: e.target.value } })} data-welcome-oneoff-start={c.id} /></label>
                          <label className="flex flex-col text-xs">To<input type="time" className={field} value={typed.end} onChange={(e) => setOneOff({ ...oneOff, [c.id]: { ...typed, end: e.target.value } })} data-welcome-oneoff-end={c.id} /></label>
                          <button type="button" className="btn-secondary min-h-[40px]" disabled={!timeRange(typed.start, typed.end)} data-welcome-first-oneoff={c.id}
                            onClick={() => setFirst({ ...first, [c.id]: { date: c.startDate!, start: typed.start, end: typed.end, forStart: c.startDate } })}>
                            One-off session on {shortDate(c.startDate)}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                  {show.regular && f.confirmed && f.first && (
                    <p className="mt-2 text-sm text-charcoal" data-welcome-first-confirmed={c.id}>
                      First day confirmed: {f.first.date}{f.first.times ? `, ${f.first.times}` : ""}.{" "}
                      <button type="button" className="text-lilac-700 underline" onClick={() => { const next = { ...first }; delete next[c.id]; setFirst(next); }}>Change</button>
                    </p>
                  )}
                  {plan && show.visits && (
                    <div className="mt-3" data-welcome-plan={c.id}>
                      <SettlingPlanEditor plan={plan} context={data.planContext[c.id]} childName={c.name} compact />
                    </div>
                  )}
                  {(!plan || (plan.visits.length === 0 && list.length > 0)) && show.visits && <div className="mt-2 flex flex-col gap-2">
                    {plan && <p className={hint} data-welcome-old-visits={c.id}>These visits were saved with this draft before {c.name} had a Settling-in Plan. They&apos;re used until visits are added to the plan above.</p>}
                    {list.map((v, i) => (
                      <div key={i} className="flex flex-wrap items-end gap-2" data-welcome-visit={`${c.id}:${i}`}>
                        {v.text ? (
                          <span className="text-sm text-charcoal">{v.text}</span>
                        ) : (
                          <>
                            <label className="flex flex-col text-xs">Visit<input type="date" className={field} value={v.date} min={data.today} onChange={(e) => setVisit(c.id, i, { date: e.target.value })} data-welcome-visit-date /></label>
                            <label className="flex flex-col text-xs">From<input type="time" className={field} value={v.start ?? ""} onChange={(e) => setVisit(c.id, i, { start: e.target.value || null })} data-welcome-visit-start /></label>
                            <label className="flex flex-col text-xs">To<input type="time" className={field} value={v.end ?? ""} onChange={(e) => setVisit(c.id, i, { end: e.target.value || null })} data-welcome-visit-end /></label>
                          </>
                        )}
                        <button type="button" className="btn-ghost min-h-[40px]" onClick={() => setVisits({ ...visits, [c.id]: list.filter((_x, n) => n !== i) })} aria-label={`Remove visit ${i + 1} for ${c.name}`}>Remove</button>
                      </div>
                    ))}
                    {!plan && <button type="button" className="btn-ghost min-h-[40px] self-start" onClick={() => setVisits({ ...visits, [c.id]: [...list, { date: "", start: null, end: null }] })} data-welcome-visit-add={c.id}>+ Add a settling visit</button>}
                  </div>}
                </div>
              );
            })}
          </section>
        )}

        {!isUpdate && roomsOfChosen.length > 0 && (
          <section className={box} data-welcome-team>
            <h2 className={h2}>Meet the team</h2>
            <p className={hint}>Who families see for each room, in this order. It&apos;s saved for the room, so every welcome email uses it. Rooms, ticks and photos are only ever changed by you.</p>
            {roomsOfChosen.map((room) => {
              const inRoom = data.teachers.filter((t) => t.roomId === room.id);
              const t = teamFor(room.id, data.teachers, team);
              const ids = t.shown.map((x) => x.id);
              const dirty = JSON.stringify(team[room.id] ?? []) !== JSON.stringify(data.team[room.id] ?? []);
              const set = (next: string[]) => setTeam({ ...team, [room.id]: next });
              const move = (i: number, by: number) => { const next = [...ids]; const [x] = next.splice(i, 1); next.splice(i + by, 0, x); set(next); };
              return (
                <div key={room.id} className="mt-3 border-t border-charcoal/10 pt-3 first:border-t-0" data-welcome-team-room={room.name}>
                  <p className="text-sm font-medium text-charcoal">{room.name}<span className="font-normal text-charcoal/70"> · {listNames(chosen.filter((c) => c.room?.id === room.id).map((c) => c.name))}</span></p>
                  {ids.length === 0 && <p className="mt-1 text-sm text-charcoal/70">Nobody is shown for this room yet, so its team is left out of the email.</p>}
                  <ol className="mt-1 flex flex-col gap-1">
                    {t.shown.map((s, i) => (
                      <li key={s.id} className="flex flex-wrap items-center gap-2 text-sm" data-welcome-team-shown={s.id}>
                        <span className="w-5 text-charcoal/60">{i + 1}.</span>
                        <span className="font-medium text-charcoal">{firstName(s.name)}</span>
                        {!s.hasPhoto && <span className="text-xs text-charcoal/70">no photo (initials shown) · <Link href={`/staff/${s.id}`} className="text-lilac-700 hover:underline">Profile</Link></span>}
                        <span className="ml-auto flex gap-1">
                          <button type="button" className="btn-ghost min-h-[36px] px-2" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${firstName(s.name)} up`} data-welcome-team-up={s.id}>↑</button>
                          <button type="button" className="btn-ghost min-h-[36px] px-2" disabled={i === ids.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${firstName(s.name)} down`} data-welcome-team-down={s.id}>↓</button>
                          <button type="button" className="btn-ghost min-h-[36px] px-2" disabled={ids.length === 1} title={ids.length === 1 ? "To show nobody for this room, switch the teachers section off below." : undefined} onClick={() => set(ids.filter((x) => x !== s.id))} aria-label={`Leave ${firstName(s.name)} out`} data-welcome-team-omit={s.id}>Leave out</button>
                        </span>
                      </li>
                    ))}
                  </ol>
                  {inRoom.filter((s) => !ids.includes(s.id)).length > 0 && (
                    <ul className="mt-2 flex flex-col gap-1 text-sm" data-welcome-team-others>
                      {inRoom.filter((s) => !ids.includes(s.id)).map((s) => (
                        <li key={s.id} className="flex flex-wrap items-center gap-2 text-charcoal/80" data-welcome-team-other={s.id}>
                          <span>{firstName(s.name)}</span>
                          {s.shown ? (
                            <button type="button" className="btn-ghost ml-auto min-h-[36px] px-2" onClick={() => set([...ids, s.id])} data-welcome-team-add={s.id}>Add</button>
                          ) : (
                            <>
                              <span className="text-xs text-charcoal/70">not ticked to appear in family emails</span>
                              <button type="button" className="btn-ghost ml-auto min-h-[36px] px-2" disabled={pending} data-welcome-team-allow={s.id}
                                onClick={() => start(async () => { const r = await setStaffInFamilyEmails({ staffId: s.id, show: true }); if (r.ok) router.refresh(); else setTeamNote({ ...teamNote, [room.id]: r.error }); })}>Allow in family emails</button>
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {t.dropped.map((d) => (
                    <p key={d.id} className="mt-1 text-xs text-charcoal/70" data-welcome-team-dropped={d.id}>{d.name ? firstName(d.name) : "Someone chosen earlier"} {d.reason}, so they&apos;re left out. <Link href={`/staff/${d.id}`} className="text-lilac-700 hover:underline">Profile</Link></p>
                  ))}
                  {dirty && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button type="button" className="btn-secondary min-h-[40px]" disabled={pending || !data.extrasReady} data-welcome-team-save={room.name}
                        onClick={() => start(async () => { const r = await saveRoomTeam({ roomId: room.id, staffIds: ids }); setTeamNote({ ...teamNote, [room.id]: r.ok ? `Saved for ${room.name}.` : r.error }); if (r.ok) router.refresh(); })}>Save {room.name} team</button>
                      {!data.extrasReady && <span className="text-xs text-charcoal/70">Saving the order needs the latest database update (0142). The preview shows it meanwhile.</span>}
                    </div>
                  )}
                  {teamNote[room.id] && <p role="status" className="mt-1 text-xs text-charcoal" data-welcome-team-note>{teamNote[room.id]}</p>}
                </div>
              );
            })}
          </section>
        )}

        {!isUpdate && <section className={box} data-welcome-phones>
          <h2 className={h2}>Phone numbers families see</h2>
          <p className={hint}>Up to two, each with who it reaches. Saved for every welcome email. The number on invoices isn&apos;t changed.{savedPhones.length === 0 ? ` None saved yet, so the welcome shows the Settings number${data.centre.phone ? ` (${data.centre.phone})` : ""}.` : ""}</p>
          {phones.map((ph, i) => (
            <div key={i} className="mt-2 flex flex-wrap gap-2">
              <input className={cn(field, "w-28")} placeholder={i === 0 ? "Name" : "Centre"} maxLength={30} value={ph.label} onChange={(e) => setPhones(phones.map((x, n) => (n === i ? { ...x, label: e.target.value } : x)))} aria-label={`Who number ${i + 1} reaches`} data-welcome-phone-label={i} />
              <input className={cn(field, "min-w-[9rem] flex-1")} placeholder="Phone number" inputMode="tel" maxLength={20} value={ph.number} onChange={(e) => setPhones(phones.map((x, n) => (n === i ? { ...x, number: e.target.value } : x)))} aria-label={`Phone number ${i + 1}`} data-welcome-phone-number={i} />
            </div>
          ))}
          {phonesDirty && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" className="btn-secondary min-h-[40px]" disabled={pending || !data.extrasReady} data-welcome-phones-save
                onClick={() => start(async () => { const r = await saveWelcomePhones({ phones: typedPhones }); setPhoneNote(r.ok ? "Saved for every welcome email." : r.error); if (r.ok) router.refresh(); })}>Save phone numbers</button>
              {!data.extrasReady && <span className="text-xs text-charcoal/70">Saving needs the latest database update (0142). The preview shows them meanwhile.</span>}
            </div>
          )}
          {phoneNote && <p role="status" className="mt-1 text-xs text-charcoal" data-welcome-phones-note>{phoneNote}</p>}
        </section>}

        <section className={box} data-welcome-note>
          <h2 className={h2}>A personal line <span className="font-normal text-charcoal/60">(optional)</span></h2>
          <p className={hint}>One line in your own words, after the opening. Every adult this welcome goes to sees it. Left out if empty.</p>
          <input
            className={cn(field, "mt-2 w-full")}
            maxLength={300}
            value={note}
            onChange={(e) => { setNote(e.target.value); setNoteKept(false); }}
            placeholder="We’ll make sure the diggers are out when you come back!"
            // Never filled in by the browser: an address saved for another form must not land in a family's email.
            name="welcome-personal-line"
            autoComplete="off"
            data-1p-ignore
            data-lpignore="true"
            data-welcome-note-input
          />
          {/^\s*[^\s@]+@[^\s@]+\.[^\s@]+\s*$/.test(note) && !noteKept && (
            <div role="alert" className="mt-2 rounded-xl border border-status-attention/40 bg-status-attentionBg/50 px-3 py-2 text-sm text-charcoal" data-welcome-note-address>
              <p className="font-medium">Did you mean to send a test?</p>
              <p className="mt-0.5">This line goes in the family&apos;s email exactly as typed, and it&apos;s only an email address. Tests are sent from <span className="font-medium">Send test to myself</span>, to an address you choose there.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="btn-primary min-h-[44px]" onClick={() => setNote("")} data-welcome-note-clear>Clear the line</button>
                <button type="button" className="btn-ghost min-h-[44px]" onClick={() => setNoteKept(true)} data-welcome-note-keep>Keep it</button>
              </div>
            </div>
          )}
        </section>

        {!isUpdate && <section className={box} data-welcome-pin>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-600" checked={pin.on} onChange={(e) => setPin({ on: e.target.checked, key: e.target.checked ? recipients.find((r) => !r.pinBlocked)?.key ?? null : null, code: "", confirmed: false, reveal: false, stored: true })} data-welcome-pin-toggle />
            <span><span className="font-semibold text-charcoal">Include personal sign-in code</span><span className="block text-xs text-charcoal/60">The code you&apos;ve already set up on the foyer tablet for one adult. Earlydesk doesn&apos;t create or change codes.</span></span>
          </label>
          {pin.on && (
            <div className="mt-3 flex flex-col gap-2 text-sm" data-welcome-pin-form>
              <label className="flex flex-col gap-1 text-xs">Whose code is it?
                <select className={field} value={pin.key ?? ""} onChange={(e) => setPin({ ...pin, key: e.target.value || null, code: "", confirmed: false, reveal: false, stored: true })} data-welcome-pin-who>
                  <option value="">Choose one adult</option>
                  {recipients.map((r) => <option key={r.key} value={r.key} disabled={Boolean(r.pinBlocked)}>{r.name}{r.pinBlocked ? " (can't have a code here)" : ""}</option>)}
                </select>
              </label>
              {recipients.filter((r) => r.pinBlocked).map((r) => <p key={r.key} className="text-xs text-charcoal/70" data-welcome-pin-blocked={r.key}>{firstName(r.name)}: {r.pinBlocked} Their welcome can still go without a code.</p>)}
              {pinRecipient && !pinRecipient.pinBlocked && onFile && (
                <div className="flex flex-col gap-1.5" data-welcome-pin-source>
                  <label className="flex items-start gap-2"><input type="radio" name="pin-source" checked={useStored} onChange={() => setPin({ ...pin, stored: true, code: "", confirmed: false, reveal: false })} data-welcome-pin-stored />
                    <span>Use {firstName(pinRecipient.name)}&apos;s code on file<span className="block text-xs text-charcoal/60">It isn&apos;t shown here. It&apos;s read when the email is sent and goes only in {firstName(pinRecipient.name)}&apos;s own copy.</span></span></label>
                  <label className="flex items-start gap-2"><input type="radio" name="pin-source" checked={!useStored} onChange={() => setPin({ ...pin, stored: false, confirmed: false })} data-welcome-pin-typed /><span>Type a code</span></label>
                </div>
              )}
              {pinRecipient && !pinRecipient.pinBlocked && useStored && (
                <label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-600" checked={pin.confirmed} onChange={(e) => setPin({ ...pin, confirmed: e.target.checked })} data-welcome-pin-confirm />
                  <span>Send {firstName(pinRecipient.name)}&apos;s own code to <strong>{pinRecipient.email}</strong>, which is {firstName(pinRecipient.name)}&apos;s own address.</span>
                </label>
              )}
              {pinRecipient && !pinRecipient.pinBlocked && !useStored && (
                <>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="flex flex-col gap-1 text-xs">{firstName(pinRecipient.name)}&apos;s 4-digit code
                      <input className={cn(field, "w-28 tracking-[0.3em]")} type={pin.reveal ? "text" : "password"} inputMode="numeric" autoComplete="off" maxLength={4} value={pin.code}
                        onChange={(e) => setPin({ ...pin, code: e.target.value.replace(/\D/g, "").slice(0, 4), confirmed: false })} data-welcome-pin-code />
                    </label>
                    <button type="button" className="btn-ghost min-h-[40px]" onClick={() => setPin({ ...pin, reveal: !pin.reveal })} data-welcome-pin-reveal>{pin.reveal ? "Hide" : "Show"}</button>
                  </div>
                  {pin.code.length > 0 && !pinOk(pin.code) && <p className="text-xs text-charcoal/70" data-welcome-pin-invalid>Four digits, for example 0482. A leading zero is kept.</p>}
                  <label className="flex items-start gap-2">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-600" checked={pin.confirmed} disabled={!pinOk(pin.code)} onChange={(e) => setPin({ ...pin, confirmed: e.target.checked })} data-welcome-pin-confirm />
                    <span>This is {firstName(pinRecipient.name)}&apos;s own code, and <strong>{pinRecipient.email}</strong> is {firstName(pinRecipient.name)}&apos;s own address.</span>
                  </label>
                  <p className="text-xs text-charcoal/70">The delivered email will show the code, so check the address. It only ever appears in {firstName(pinRecipient.name)}&apos;s own copy: never in the subject, a draft, a test or the email history. Code emails are sent straight after approval, not scheduled.</p>
                </>
              )}
            </div>
          )}
        </section>}

        {!isUpdate && <section className={box} data-welcome-sections>
          <h2 className={h2}>What&apos;s included</h2>
          <label className="mt-2 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-600" checked={includeFees} onChange={(e) => setIncludeFees(e.target.checked)} data-welcome-fees-toggle />
            <span>Weekly fees for the bill payer<span className="block text-xs text-charcoal/60">Off: nobody gets fees, references or billing wording.</span></span>
          </label>
          <label className="mt-2 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-600" checked={bottles} onChange={(e) => setBottlesPick(e.target.checked)} data-welcome-bottles-toggle />
            <span>Bottles, milk and nappies line</span>
          </label>
          <label className="mt-2 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-600" checked={play} onChange={(e) => setPlay(e.target.checked)} data-welcome-play-toggle />
            <span>&ldquo;Come back for a play&rdquo; line<span className="block text-xs text-charcoal/60">Off: neither settling-visit line is included, for children going straight in.</span></span>
          </label>
          <ul className="mt-3 grid grid-cols-1 gap-1 border-t border-charcoal/10 pt-3 sm:grid-cols-2 xl:grid-cols-1">
            {sections.map((s) => (
              <li key={s.id}>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="h-4 w-4 accent-lilac-600" checked={!off.includes(s.id)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== s.id) : [...off, s.id])} data-welcome-section={s.id} />
                  <span>{sectionLabel(s, conds, copy?.values)}{copy?.sections.auto.includes(s.id) && !off.includes(s.id) ? <span className="text-xs text-charcoal/60"> · not in {recipient ? `${firstName(recipient.name)}'s` : "this"} copy</span> : null}</span>
                </label>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-charcoal/60">Switching one off takes out everything under that heading. The sign-off always stays. Wording is edited in the &quot;Welcome to Beach Kids (design)&quot; template.</p>
        </section>}

        <section className={box} data-welcome-check>
          {checks.length > 0 && (
            <div className="mb-3 text-sm" data-welcome-problems>
              <p className="font-medium text-charcoal">Check before sending</p>
              <ul className="mt-1 flex flex-col gap-1.5 text-charcoal/85">
                {checks.map((c) => (
                  <li key={c.text} className="flex gap-2" data-welcome-check-item={c.blocking ? "blocking" : "note"}>
                    <span aria-hidden="true">{c.blocking ? "●" : "○"}</span>
                    <span>{c.text}{c.href ? <> <Link href={c.href} className="text-lilac-700 hover:underline">{c.link}</Link></> : null}</span>
                  </li>
                ))}
              </ul>
              {blocking.length > 0 && <p className="mt-1.5 text-xs text-charcoal/60">● needs sorting before it can be approved. ○ is for your information.</p>}
            </div>
          )}
          {blocking.length === 0 && recipients.length > 0 && chosen.length > 0 && <p className="text-sm text-charcoal" data-welcome-ready>Everything needed is filled in. Nothing goes out until you press Approve &amp; send and confirm.</p>}
          {notSaved.length > 0 && <ul className="mt-2 flex flex-col gap-1 text-sm text-charcoal" data-welcome-not-saved>{notSaved.map((t) => <li key={t}>● {t}</li>)}</ul>}
          {results && (
            <ul className="mt-2 flex flex-col gap-1 text-sm text-charcoal" role="status" data-welcome-results>
              {results.map((r) => <li key={r.key} data-welcome-result={r.ok ? "sent" : "failed"}>{r.ok ? "Sent to" : "Not sent to"} {r.name} ({r.email}){r.ok ? "." : `: ${r.error}`}</li>)}
            </ul>
          )}
          {error && <p role="alert" className="mt-2 text-sm text-charcoal" data-welcome-error>{error}</p>}
          {saved && <p role="status" className="mt-2 text-sm text-charcoal" data-welcome-saved>{saved}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn-primary min-h-[44px]" disabled={pending || !childIds.length || !recipients.length} onClick={save} data-welcome-save>{pending ? "Saving…" : editing ? "Save draft" : "Save as draft"}</button>
            {!confirming && <button type="button" className="btn-secondary min-h-[44px]" disabled={pending || !canSend} onClick={() => { setError(null); setScheduling(false); setConfirming(true); }} data-welcome-approve>Approve &amp; send…</button>}
            {!confirming && !scheduling && !isUpdate && data.scheduleReady && <button type="button" className="btn-secondary min-h-[44px]" disabled={pending || (!canSend && !pin.on)} onClick={() => { setError(null); setScheduling(true); }} data-welcome-schedule-open>Schedule send…</button>}
            {editing && !cancelling && <button type="button" className="btn-ghost min-h-[44px]" onClick={() => setCancelling(true)} data-welcome-cancel>Cancel this email</button>}
          </div>
          {scheduling && !confirming && (
            <WelcomeSchedulePanel
              codeOn={pin.on}
              disabled={pending || !canSend}
              saveNow={saveNow}
              onLeaveCodeOut={() => setPin({ on: false, key: null, code: "", confirmed: false, reveal: false })}
              onSendNow={() => { setScheduling(false); setConfirming(true); }}
              onClose={() => setScheduling(false)}
            />
          )}
          {!data.sendReady && <p className="mt-2 text-xs text-charcoal/70" data-welcome-needs-0143>Approving and sending need the latest database update (0143). Drafts and previews work meanwhile.</p>}
          {confirming && (
            <div className="mt-3 rounded-xl bg-[#f5f3ee] px-4 py-3 text-sm text-charcoal" data-welcome-confirm>
              <p className="font-semibold">{recipients.length === 1 ? `Send this ${word} now?` : `Send these ${recipients.length} separate private copies now?`}</p>
              <ul className="mt-2 flex flex-col gap-1.5">
                {recipients.map((r) => (
                  <li key={r.key} data-welcome-confirm-copy={r.key}>
                    <span className="font-medium">{r.name}</span> · {r.email}
                    <span className="block text-xs text-charcoal/70">
                      About {listNames(r.childIds.map((id) => data.details[id]?.name ?? ""))} · {includeFees && r.billing && !sections.some((x) => x.hasFees && offSet.has(x.id)) ? "with weekly fees" : "no fees"}
                      {pinReady && pin.confirmed && r.key === pin.key ? ` · includes ${firstName(r.name)}'s sign-in code` : ""}
                    </span>
                    {(() => {
                      const t = tested[r.key];
                      const state = !t ? "none" : t.fp === copyFingerprint(copyFor(r, false), r.email) ? "same" : "changed";
                      return (
                        <span className={cn("block text-xs", state === "changed" ? "font-medium text-charcoal" : "text-charcoal/70")} data-welcome-tested={state}>
                          {state === "none" ? "No test of this copy has been sent from this browser." : state === "same" ? `Same as the test sent at ${timeOf(t!.at)}.` : `Changed since the test sent at ${timeOf(t!.at)}. Send another test if you want to see it first.`}
                        </span>
                      );
                    })()}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-charcoal/70">Each person gets their own email, addressed only to them. It goes straight away and can&apos;t be unsent.{pinReady && pin.confirmed ? " The sign-in code is in that one email only and isn't kept by Earlydesk; your sending service keeps a copy of emails it delivers." : ""}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="btn-primary min-h-[44px]" disabled={pending || !canSend} onClick={approveAndSend} data-welcome-send-go>{pending ? "Sending…" : `Approve & send ${recipients.length === 1 ? "1 email" : `${recipients.length} emails`}`}</button>
                <button type="button" className="btn-ghost min-h-[44px]" disabled={pending} onClick={() => setConfirming(false)} data-welcome-send-back>Not yet</button>
              </div>
            </div>
          )}
          {editing && cancelling && (
            <div className="mt-3 flex flex-col gap-2 text-sm" data-welcome-cancel-form>
              <p>It&apos;s kept with your reason, and the children can go in a new welcome email.</p>
              <input className={field} placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} data-welcome-cancel-reason />
              <div className="flex gap-2">
                <button type="button" className="btn-primary min-h-[40px]" disabled={pending} data-welcome-cancel-go
                  onClick={() => start(async () => { const r = await cancelWelcome({ id: editing.id, reason }); if (r.ok) { router.replace(`/children/welcome?family=${data.family.id}`); router.refresh(); } else setError(r.error); })}>Cancel email</button>
                <button type="button" className="btn-ghost min-h-[40px]" onClick={() => setCancelling(false)}>Keep it</button>
              </div>
            </div>
          )}
        </section>
      </div>

      <section className={cn(box, "flex flex-col gap-3 xl:sticky xl:top-4")} data-welcome-preview>
        <div className="flex flex-wrap items-start justify-between gap-3">
          {recipient && copy ? (
            <div className="min-w-0" data-welcome-previewing>
              <p className="text-xs font-semibold uppercase tracking-wider text-lilac-700">Personalised preview</p>
              <h2 className="mt-0.5 text-base font-semibold text-charcoal">Previewing {firstName(recipient.name)}&apos;s welcome email</h2>
              <p className="text-sm text-charcoal">{listNames(recipient.childIds.map((id) => firstName(data.details[id]?.name ?? "")).filter(Boolean))}</p>
              <p className="text-xs text-charcoal/70">Using actual enrolment information · Subject: <span data-welcome-subject>{copy.subject}</span></p>
            </div>
          ) : (
            <h2 className={h2}>Preview</h2>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {recipients.length > 1 && (
              <select className="rounded-xl border border-charcoal/15 px-2 py-1.5 text-sm" value={recipient?.key ?? ""} onChange={(e) => setPreviewKey(e.target.value)} data-welcome-preview-as>
                {recipients.map((r) => <option key={r.key} value={r.key}>{r.name}&apos;s copy</option>)}
              </select>
            )}
            <div className="flex rounded-xl border border-charcoal/15 p-0.5 text-sm">
              {(["desktop", "phone"] as const).map((v) => (
                <button key={v} type="button" className={cn("rounded-lg px-3 py-1", view === v ? "bg-charcoal text-white" : "text-charcoal")} onClick={() => setView(v)} aria-pressed={view === v} data-welcome-view={v}>{v === "desktop" ? "Desktop" : "Mobile"}</button>
              ))}
            </div>
          </div>
        </div>
        {data.testAddresses.length > 0 && recipient && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#f5f3ee] px-3 py-2" data-welcome-test>
            <button type="button" className="btn-secondary min-h-[40px]" disabled={pending || !childIds.length || !recipients.length} onClick={sendTest} data-welcome-test-go>{pending ? "Working…" : "Send test to myself"}</button>
            <label className="flex items-center gap-1.5 text-xs text-charcoal/80">to
              <select className="rounded-xl border border-charcoal/15 bg-white px-2 py-1.5 text-sm text-charcoal" value={testTo} onChange={(e) => setTestTo(e.target.value)} data-welcome-test-to>
                {data.testAddresses.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
            <p className="w-full text-xs text-charcoal/70">
              Sends {firstName(recipient.name)}&apos;s copy exactly as shown here, marked [Test], to an Earlydesk account address only. The draft is saved first. A sign-in code always shows as dots.
              {tested[recipient.key] ? ` Last test of this copy: ${timeOf(tested[recipient.key].at)}${tested[recipient.key].fp === copyFingerprint(copyFor(recipient, false), recipient.email) ? ", same as now." : ", and it has changed since."}` : ""}
            </p>
            {testNote && <p role="status" className="w-full text-sm text-charcoal" data-welcome-test-note>{testNote}</p>}
          </div>
        )}
        {html && recipient ? (
          <>
            {/* This label is part of the page, never of the email. */}
            <p className="text-center text-xs text-charcoal/70" data-welcome-preview-label>
              <span className="font-semibold uppercase tracking-wider text-charcoal">Preview</span> · {recipient.name}&apos;s copy{copy?.conds.includes("pin") ? ` · sign-in code ${pin.reveal ? "showing" : "hidden"}` : ""}{tryUpdated ? " · updated wording" : ""}
            </p>
            <iframe title="Welcome email preview" srcDoc={html} className={cn("mx-auto h-[calc(100vh-13rem)] min-h-[34rem] rounded-xl border border-charcoal/10 bg-white", view === "phone" ? "w-[390px] max-w-full" : "w-full")} data-welcome-iframe />
          </>
        ) : (
          <p className="text-sm text-charcoal/70">Choose a child and who it goes to, to see the email.</p>
        )}
        <p className="text-xs text-charcoal/60">Photos in this preview are short-lived links. Nothing is sent from this page.</p>
      </section>
    </div>
  );
}
