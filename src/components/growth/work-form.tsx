"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { discardGrowthUpload, saveWork, shareWork, uploadGrowthFile, decideSuggestion, type UploadedFile, type WorkInput } from "@/lib/actions/growth";
import { CalendarIcon, ChevronRightIcon, CloseIcon, DocumentIcon, LinkIcon, LockIcon, NoteIcon, PaperclipIcon, PeopleIcon, SendIcon, TargetIcon } from "@/components/icons";
import { Avatar } from "@/components/growth/bits";
import { STRANDS, WORK_TYPES, fileSizeLabel, firstName, isHttpsUrl, nameList, nzDateLong, titleFromFileName, titleFromText } from "@/lib/growth/constants";
import { suggestTags } from "@/lib/growth/suggest";
import { cn } from "@/lib/utils";

export type FormPerson = { profileId: string; name: string; title: string | null; subject: boolean; capabilities: string[] };
export type FormCycle = { id: string; title: string; status: string };
export type FormGoal = { id: string; cycleId: string; description: string; isFocus: boolean };
export type FormExisting = {
  id: string;
  version: number;
  status: "draft" | "shared";
  sharedVersion: number;
  cycleId: string;
  kind: WorkInput["kind"];
  workType: string;
  title: string;
  workDate: string;
  tried: string | null;
  tamariki: string | null;
  nextTry: string | null;
  contribution: string | null;
  linkUrl: string | null;
  file: UploadedFile | null;
  goalId: string | null;
  provider?: string | null;
  hours?: number | null;
  attendance?: string | null;
  strands: string[];
  standards: number[];
  audience: { people: string[]; subject: boolean };
  decided: string[];
};
export type FormSource = { kind: string; id: string; label: string; workType?: string; title?: string; workDate?: string };
export type FormDone = { id: string; staffId: string; workDate: string; shared: boolean; title: string };

type Tab = "note" | "file" | "link";

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(16).padStart(8, "0")}-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, "0")}`);

/**
 * Adding or editing a piece of work. "lead": an authorised lead files work
 * for a staff member (Note / File / Link, then Add to profile, shared with
 * the staff member and the lead). "self": a staff member's own work in My
 * growth (a private draft until they choose to share it).
 */
export function WorkForm({
  mode,
  staff,
  me,
  cycles,
  defaultCycleId,
  goals,
  people,
  today,
  existing,
  source,
  onDone,
  onCancel,
  onDirtyChange,
  observation = false,
}: {
  /** A coach's observation: three prompts, private while drafting, then shared with the teacher. */
  observation?: boolean;
  mode: "lead" | "self";
  staff: { id: string; name: string; roomName: string | null };
  me: { profileId: string; name: string };
  cycles: FormCycle[];
  defaultCycleId: string | null;
  goals: FormGoal[];
  people: FormPerson[];
  today: string;
  existing?: FormExisting | null;
  source?: FormSource | null;
  onDone: (r: FormDone) => void;
  onCancel: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const open = cycles.filter((c) => c.status === "open");
  const [cycleId, setCycleId] = useState<string>(existing?.cycleId ?? (open.length === 1 ? open[0].id : defaultCycleId && open.some((c) => c.id === defaultCycleId) && open.length === 1 ? defaultCycleId : ""));
  const [tab, setTab] = useState<Tab>(existing?.file ? "file" : existing?.linkUrl && !existing?.tried ? "link" : "note");
  const [title, setTitle] = useState(existing?.title ?? source?.title ?? "");
  const [titleTouched, setTitleTouched] = useState(Boolean(existing?.title || source?.title));
  const [workDate, setWorkDate] = useState(existing?.workDate ?? source?.workDate ?? today);
  const [workType, setWorkType] = useState(existing?.workType ?? source?.workType ?? (observation ? "observation" : mode === "lead" ? "planning" : "teaching_note"));
  const [tried, setTried] = useState(existing?.tried ?? "");
  const [tamariki, setTamariki] = useState(existing?.tamariki ?? "");
  const [nextTry, setNextTry] = useState(existing?.nextTry ?? "");
  const [contribution, setContribution] = useState(existing?.contribution ?? "");
  const [link, setLink] = useState(existing?.linkUrl ?? "");
  const [file, setFile] = useState<UploadedFile | null>(existing?.file ?? null);
  const [uploading, setUploading] = useState(false);
  const [goalId, setGoalId] = useState<string>(existing?.goalId ?? "");
  const [provider, setProvider] = useState(existing?.provider ?? "");
  const [hours, setHours] = useState(existing?.hours ? String(existing.hours) : "");
  const [attendance, setAttendance] = useState(existing?.attendance ?? (source?.kind === "first_aid_booking" ? "booked" : ""));
  const [strands, setStrands] = useState<string[]>(existing?.strands ?? []);
  const [standards, setStandards] = useState<number[]>(existing?.standards ?? []);
  const [decided, setDecided] = useState<Record<string, "accepted" | "rejected">>(Object.fromEntries((existing?.decided ?? []).map((k) => [k, "rejected" as const])));
  const [showLinks, setShowLinks] = useState(Boolean(existing?.goalId || existing?.strands.length || existing?.standards.length));
  const [showAttach, setShowAttach] = useState(Boolean(existing?.file || existing?.linkUrl));
  const [showMore, setShowMore] = useState(Boolean(existing?.nextTry));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "save" | "share" | "upload">(null);
  const [saved, setSaved] = useState<{ id: string; version: number; status: "draft" | "shared"; sharedVersion: number } | null>(existing ? { id: existing.id, version: existing.version, status: existing.status, sharedVersion: existing.sharedVersion } : null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "failed" | "conflict">(existing ? "saved" : "idle");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [clientKey] = useState(newKey);
  const [confirming, setConfirming] = useState<null | string[]>(null);
  const [choosing, setChoosing] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const dirtyRef = useRef(false);

  // Who it can be shared with: the staff member's own login, and anyone assigned to them.
  const subject = people.find((p) => p.subject) ?? null;
  const eligible = people.filter((p) => !p.subject && p.capabilities.length > 0 && p.profileId !== me.profileId);
  const coaches = eligible.filter((p) => p.capabilities.includes("coach") || p.capabilities.includes("mentor"));
  const defaultPeople = existing?.audience.people.length
    ? existing.audience.people
    : mode === "self"
      ? (coaches.length ? coaches : eligible.filter((p) => p.capabilities.includes("work"))).slice(0, 1).map((p) => p.profileId)
      : [];
  const [audience, setAudience] = useState<string[]>(defaultPeople);
  const [toSubject, setToSubject] = useState<boolean>(existing && existing.status === "shared" ? existing.audience.subject : mode === "lead");

  const cycleGoals = goals.filter((g) => g.cycleId === cycleId);
  const focus = cycleGoals.find((g) => g.isFocus) ?? null;
  const subjectFirst = firstName(staff.name);

  const markDirty = useCallback(() => {
    dirtyRef.current = true;
    onDirtyChange?.(true);
    if (saveState === "saved") setSaveState("idle");
  }, [onDirtyChange, saveState]);

  // Suggest an editable title from the file name or the first sentence.
  useEffect(() => {
    if (titleTouched) return;
    if (tab === "file" && file) setTitle(titleFromFileName(file.name));
    else if (tried.trim()) setTitle(titleFromText(tried));
    else if (tab === "link" && link) setTitle("");
  }, [tried, file, tab, link, titleTouched]);

  const suggestions = useMemo(
    () =>
      suggestTags({
        text: [title, tried, tamariki, nextTry, contribution].join(" \n "),
        workType,
        goalText: cycleGoals.find((g) => g.id === goalId)?.description ?? null,
        strands,
        standards,
        decided: Object.keys(decided),
      }),
    [title, tried, tamariki, nextTry, contribution, workType, goalId, strands, standards, decided, cycleGoals],
  );

  const input = (): WorkInput => ({
    id: saved?.id ?? null,
    clientKey,
    cycleId,
    kind: tab === "file" ? "file" : tab === "link" ? "link" : source ? "reference" : "note",
    workType,
    title: title.trim() || (tab === "file" && file ? titleFromFileName(file.name) : titleFromText(tried)) || (source?.label ?? ""),
    workDate,
    tried: tried || null,
    tamariki: tamariki || null,
    nextTry: nextTry || null,
    contribution: contribution || null,
    linkUrl: (tab === "link" || mode === "self") && link.trim() ? link.trim() : null,
    file: (tab === "file" || mode === "self") ? file : null,
    goalId: goalId || null,
    strands,
    standards,
    provider: workType === "professional_learning" ? provider || null : null,
    hours: workType === "professional_learning" && hours ? Number(hours) : null,
    attendance: workType === "professional_learning" ? attendance || null : null,
    sourceKind: source?.kind ?? null,
    sourceId: source?.id ?? null,
    sourceLabel: source?.label ?? null,
    expectedVersion: saved?.version ?? null,
  });

  const localProblem = (): string | null => {
    if (!cycleId) return open.length > 1 ? "Choose which growth cycle this belongs to." : "There's no open growth cycle to add work to.";
    const i = input();
    if (!i.title) return "Give the work a short title.";
    if (link.trim() && !isHttpsUrl(link.trim())) return "Links must start with https:// and be a full web address.";
    if (!i.tried?.trim() && !i.linkUrl && !i.file && !i.sourceId) return tab === "file" ? "Choose a file to attach." : tab === "link" ? "Add an https:// link." : "Write a sentence about the work — that's enough to start.";
    return null;
  };

  async function persist(): Promise<typeof saved> {
    const problem = localProblem();
    if (problem) {
      setError(problem);
      return null;
    }
    setError(null);
    setSaveState("saving");
    const res = await saveWork(input());
    if (!res.ok) {
      setError(res.error);
      setSaveState(res.conflict ? "conflict" : "failed");
      return null;
    }
    const next = { id: res.id, version: res.version, status: res.status, sharedVersion: res.sharedVersion };
    setSaved(next);
    setSaveState("saved");
    setSavedAt(new Date().toLocaleTimeString("en-NZ", { hour: "numeric", minute: "2-digit" }));
    dirtyRef.current = false;
    onDirtyChange?.(false);
    // Remember any suggestion that was ticked or skipped, now that the work exists.
    for (const [k, d] of Object.entries(decided)) if (!(existing?.decided ?? []).includes(k)) void decideSuggestion(res.id, k, d);
    return next;
  }

  async function onSaveDraft() {
    setBusy("save");
    const r = await persist();
    setBusy(null);
    if (r && mode === "lead") onDone({ id: r.id, staffId: staff.id, workDate, shared: r.status === "shared", title: input().title });
  }

  // Quietly keep a staff member's draft safe as they type (their own, private).
  useEffect(() => {
    if (mode !== "self" || !dirtyRef.current || busy) return;
    if (localProblem()) return;
    const t = setTimeout(() => {
      if (dirtyRef.current && !busy) void persist();
    }, 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tried, tamariki, nextTry, title, workDate, workType, goalId, strands, standards, link, file, cycleId]);

  const chosenPeople = eligible.filter((p) => audience.includes(p.profileId));
  const audienceNames = [
    ...(toSubject && subject && mode === "lead" ? [subjectFirst] : toSubject && mode === "lead" ? [subjectFirst] : []),
    ...chosenPeople.map((p) => firstName(p.name)),
  ];
  const readers = mode === "lead" ? nameList([...audienceNames, `${firstName(me.name)} (you)`]) : nameList(chosenPeople.map((p) => firstName(p.name)));
  const canShare = mode === "lead" || chosenPeople.length > 0;

  function changesBeforeShare(): string[] {
    const notes: string[] = [];
    const before = new Set(existing?.audience.people ?? []);
    const removed = [...before].filter((id) => !audience.includes(id)).map((id) => eligible.find((p) => p.profileId === id)?.name ?? "Someone");
    const addedReviewer = chosenPeople.filter((p) => !before.has(p.profileId) && p.capabilities.includes("review"));
    if (saved && saved.status === "shared" && (saved.sharedVersion !== saved.version || dirtyRef.current)) notes.push(`${nameList(chosenPeople.map((p) => firstName(p.name))) || "They"} will see your changes as a new version. The earlier version is kept.`);
    if (removed.length) notes.push(`${nameList(removed.map(firstName))} will no longer see this. Replies already written stay in the thread, and any issued statement is unchanged.`);
    if (addedReviewer.length) notes.push(`${nameList(addedReviewer.map((p) => firstName(p.name)))} is your reviewer, so they'll be able to select this for your annual review.`);
    if (existing?.audience.subject && !toSubject && mode === "lead") notes.push(`${subjectFirst} will no longer see this.`);
    return notes;
  }

  async function onShare(confirmed = false) {
    const problem = localProblem();
    if (problem) return setError(problem);
    if (!canShare) return setError("Choose who to share it with.");
    if (!confirmed) {
      const notes = changesBeforeShare();
      if (notes.length) return setConfirming(notes);
    }
    setConfirming(null);
    setBusy("share");
    const r = dirtyRef.current || !saved ? await persist() : saved;
    if (!r) return setBusy(null);
    const res = await shareWork(r.id, r.version, chosenPeople.map((p) => p.profileId), mode === "lead" ? toSubject : false);
    setBusy(null);
    if (!res.ok) {
      setError(res.error);
      if (res.conflict) setSaveState("conflict");
      return;
    }
    setSaved({ ...r, status: "shared", sharedVersion: res.version });
    onDone({ id: r.id, staffId: staff.id, workDate, shared: true, title: input().title });
  }

  async function pickFile(f: File | null | undefined) {
    if (!f) return;
    setError(null);
    if (f.size > 10 * 1024 * 1024) return setError("That file is bigger than 10 MB. Try a smaller copy, or add a secure link instead.");
    if (!/\.(pdf|docx)$/i.test(f.name)) return setError("Only PDF and Word (.docx) files can be added.");
    setUploading(true);
    setBusy("upload");
    const form = new FormData();
    form.set("file", f);
    const res = await uploadGrowthFile(form);
    setUploading(false);
    setBusy(null);
    if (!res.ok) return setError(res.error);
    if (file && file.path !== existing?.file?.path) void discardGrowthUpload(file.path);
    setFile(res.file);
    setTab("file");
    markDirty();
  }

  function removeFile() {
    if (file && file.path !== existing?.file?.path) void discardGrowthUpload(file.path);
    setFile(null);
    markDirty();
  }

  const fileChip = file && (
    <div className="flex items-center gap-3 rounded-2xl border border-lilac-200 bg-lilac-50/70 px-4 py-3.5" data-file-chip>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-lilac-700">
        <DocumentIcon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-charcoal">{file.name}</span>
        <span className="block text-sm text-charcoal/65">
          {saved?.id && existing?.file?.path === file.path ? "Attached" : "Ready to attach"} · {fileSizeLabel(file.size)}
        </span>
      </span>
      <button type="button" className="rounded-lg p-2 text-charcoal/60 hover:bg-white hover:text-charcoal" aria-label={`Remove ${file.name}`} onClick={removeFile} data-file-remove>
        <CloseIcon className="h-4 w-4" />
      </button>
    </div>
  );

  const filePicker = (
    <div className="flex flex-col gap-2">
      {fileChip ?? (
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          disabled={uploading}
          className="flex min-h-[88px] w-full flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-charcoal/20 bg-white px-4 py-4 text-center hover:border-lilac-400 hover:bg-lilac-50/40"
          data-file-choose
        >
          <PaperclipIcon className="h-5 w-5 text-lilac-700" />
          <span className="font-semibold text-charcoal">{uploading ? "Uploading…" : "Choose a PDF or Word file"}</span>
          <span className="text-sm text-charcoal/60">Up to 10 MB. Remove children&apos;s names first.</span>
        </button>
      )}
      {fileChip && (
        <button type="button" className="self-start text-sm font-semibold text-lilac-700 hover:underline" onClick={() => fileInput.current?.click()} data-file-replace>
          Replace file
        </button>
      )}
      <input
        ref={fileInput}
        type="file"
        className="sr-only"
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={(e) => {
          void pickFile(e.target.files?.[0]);
          e.target.value = "";
        }}
        data-file-input
        aria-label="Choose a PDF or Word file"
      />
    </div>
  );

  const linkInput = (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-charcoal">Secure link</span>
      <input
        className="input min-h-[44px]"
        inputMode="url"
        placeholder="https://"
        value={link}
        onChange={(e) => {
          setLink(e.target.value);
          markDirty();
        }}
        data-link-input
      />
      <span className="mt-1 block text-xs text-charcoal/60">A link to where the original is kept (for example Storypark or a shared drive). Earlydesk doesn&apos;t open it or copy anything from it.</span>
    </label>
  );

  const learningFields = workType === "professional_learning" && (
    <div className="grid grid-cols-1 gap-3 rounded-2xl border border-charcoal/10 p-4 sm:grid-cols-3" data-learning-fields>
      <label className="block sm:col-span-3">
        <span className="mb-1.5 block text-sm font-semibold text-charcoal">Provider <span className="font-normal text-charcoal/55">Optional</span></span>
        <input className="input min-h-[44px]" maxLength={200} value={provider} onChange={(e) => { setProvider(e.target.value); markDirty(); }} data-provider />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold text-charcoal">Hours <span className="font-normal text-charcoal/55">Optional</span></span>
        <input className="input min-h-[44px]" inputMode="decimal" value={hours} onChange={(e) => { setHours(e.target.value.replace(/[^0-9.]/g, "")); markDirty(); }} data-hours />
      </label>
      <label className="block sm:col-span-2">
        <span className="mb-1.5 block text-sm font-semibold text-charcoal">Attendance</span>
        <select className="input min-h-[44px]" value={attendance} onChange={(e) => { setAttendance(e.target.value); markDirty(); }} data-attendance>
          <option value="">Not recorded</option>
          <option value="booked">Booked</option>
          <option value="attended">Attended</option>
          <option value="did_not_attend">Didn&apos;t attend</option>
        </select>
        {source?.kind === "first_aid_booking" && <span className="mt-1 block text-xs text-charcoal/60">A booking doesn&apos;t record that the course was completed. Change this once it has been.</span>}
      </label>
    </div>
  );

  const linksSection = (
    <div className="border-t border-charcoal/10 pt-4">
      <button type="button" className="inline-flex min-h-[44px] items-center gap-2 font-semibold text-lilac-700 hover:underline" aria-expanded={showLinks} onClick={() => setShowLinks(!showLinks)} data-links-toggle>
        <TargetIcon className="h-5 w-5" />
        {mode === "self" ? "Link to my focus" : "Link to a goal or curriculum strand"}
        {mode === "self" && <span className="font-normal text-charcoal/55">Optional</span>}
      </button>
      {showLinks && (
        <div className="mt-3 flex flex-col gap-4" data-links>
          {cycleGoals.length > 0 && (
            <label className="block">
              <span className="mb-1.5 block text-sm font-semibold text-charcoal">Goal from this cycle</span>
              <select
                className="input min-h-[44px]"
                value={goalId}
                onChange={(e) => {
                  setGoalId(e.target.value);
                  markDirty();
                }}
                data-goal-select
              >
                <option value="">No goal</option>
                {cycleGoals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.isFocus ? `Agreed focus: ${g.description}` : g.description}
                  </option>
                ))}
              </select>
            </label>
          )}
          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold text-charcoal">Te Whāriki strands</legend>
            <div className="flex flex-wrap gap-2">
              {STRANDS.map((s) => {
                const on = strands.includes(s.key);
                return (
                  <label key={s.key} className={cn("inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full border px-3 text-sm", on ? "border-lilac-400 bg-lilac-50 text-lilac-700" : "border-charcoal/15 text-charcoal")}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-lilac-700"
                      checked={on}
                      onChange={() => {
                        setStrands(on ? strands.filter((x) => x !== s.key) : [...strands, s.key]);
                        markDirty();
                      }}
                      data-strand={s.key}
                    />
                    {s.maori}
                  </label>
                );
              })}
            </div>
          </fieldset>
          {standards.length > 0 && (
            <p className="text-sm text-charcoal/70">
              Standards: {standards.map((n) => `Standard ${n}`).join(", ")}{" "}
              <button type="button" className="font-semibold text-lilac-700 hover:underline" onClick={() => { setStandards([]); markDirty(); }}>
                Clear
              </button>
            </p>
          )}
          {suggestions.length > 0 && (
            <div className="rounded-2xl border border-charcoal/10 p-4" data-suggestions>
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-semibold text-charcoal">Suggested links</p>
                <span className="text-sm text-charcoal/55">Optional</span>
              </div>
              <ul className="mt-2 flex flex-col gap-3">
                {suggestions.map((s) => (
                  <li key={s.key} className="flex items-start gap-3" data-suggestion={s.key}>
                    <input
                      type="checkbox"
                      className="mt-1 h-5 w-5 accent-lilac-700"
                      checked={false}
                      aria-label={`Add ${s.label}`}
                      onChange={() => {
                        if (s.kind === "strand") setStrands([...strands, s.value]);
                        else setStandards([...standards, Number(s.value)]);
                        setDecided({ ...decided, [s.key]: "accepted" });
                        markDirty();
                      }}
                      data-suggestion-accept={s.key}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-charcoal">{s.label}</span>
                      <span className="block text-sm text-charcoal/65">{s.reason}</span>
                    </span>
                    <button
                      type="button"
                      className="shrink-0 rounded-lg px-2 py-1 text-sm font-semibold text-lilac-700 hover:bg-lilac-50"
                      onClick={() => {
                        setDecided({ ...decided, [s.key]: "rejected" });
                        if (saved?.id) void decideSuggestion(saved.id, s.key, "rejected");
                      }}
                      data-suggestion-skip={s.key}
                    >
                      Skip
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-charcoal/55">Worked out from your own words here. Nothing is sent anywhere or added unless you tick it.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );

  const cyclePicker =
    open.length > 1 ? (
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold text-charcoal">Growth cycle</span>
        <select className="input min-h-[44px]" value={cycleId} onChange={(e) => { setCycleId(e.target.value); setGoalId(""); markDirty(); }} data-cycle-select>
          <option value="">Choose a cycle…</option>
          {open.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
      </label>
    ) : null;

  const audiencePicker = (
    <div className="rounded-2xl border border-charcoal/10 p-4" data-audience-picker>
      <p className="font-semibold text-charcoal">Who can see it</p>
      <ul className="mt-2 flex flex-col gap-2">
        {mode === "lead" && (
          <li>
            <label className="flex min-h-[40px] items-center gap-3">
              <input type="checkbox" className="h-5 w-5 accent-lilac-700" checked={toSubject} onChange={(e) => setToSubject(e.target.checked)} data-audience-subject />
              <span>
                {staff.name}
                <span className="block text-xs text-charcoal/60">{subject ? "They can read it and add a reflection." : "They'll see it once their login is linked."}</span>
              </span>
            </label>
          </li>
        )}
        {eligible.map((p) => (
          <li key={p.profileId}>
            <label className="flex min-h-[40px] items-center gap-3">
              <input
                type="checkbox"
                className="h-5 w-5 accent-lilac-700"
                checked={audience.includes(p.profileId)}
                onChange={(e) => setAudience(e.target.checked ? [...audience, p.profileId] : audience.filter((x) => x !== p.profileId))}
                data-audience-person={p.profileId}
              />
              <span>
                {p.name}
                <span className="block text-xs text-charcoal/60">{[p.title, p.capabilities.includes("review") ? "Reviewer" : p.capabilities.includes("coach") ? "Coach" : p.capabilities.includes("mentor") ? "Mentor" : "Lead"].filter(Boolean).join(" · ")}</span>
              </span>
            </label>
          </li>
        ))}
        {mode === "lead" && (
          <li className="flex min-h-[40px] items-center gap-3 text-charcoal/70">
            <input type="checkbox" className="h-5 w-5" checked disabled aria-label="You" />
            {me.name} (you)
          </li>
        )}
      </ul>
      <button type="button" className="mt-2 text-sm font-semibold text-lilac-700 hover:underline" onClick={() => setChoosing(false)}>
        Done
      </button>
    </div>
  );

  const errorBox = error && (
    <p role="alert" className="rounded-xl bg-status-actionBg px-4 py-3 text-sm text-charcoal" data-form-error>
      {error}
    </p>
  );

  const confirmBox = confirming && (
    <div role="alertdialog" aria-labelledby="share-confirm-title" className="rounded-2xl border border-lilac-200 bg-lilac-50 p-4" data-share-confirm>
      <p id="share-confirm-title" className="font-semibold text-charcoal">
        Before you share
      </p>
      <ul className="mt-1 list-disc pl-5 text-sm text-charcoal/80">
        {confirming.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-ghost min-h-[44px]" onClick={() => setConfirming(null)}>
          Go back
        </button>
        <button type="button" className="btn-primary min-h-[44px]" onClick={() => void onShare(true)} data-share-confirm-go>
          Share
        </button>
      </div>
    </div>
  );

  const saveStatus = (
    <span className="text-sm text-charcoal/60" aria-live="polite" data-save-state={saveState}>
      {saveState === "saving"
        ? "Saving…"
        : saveState === "saved"
          ? `Saved${savedAt ? ` ${savedAt}` : ""}${mode === "self" && saved?.status !== "shared" ? " · only you" : ""}`
          : saveState === "failed"
            ? (
                <button type="button" className="font-semibold text-status-action hover:underline" onClick={() => void persist()}>
                  Not saved — retry
                </button>
              )
            : saveState === "conflict"
              ? "Changed on another device — reload to see it"
              : ""}
    </span>
  );

  // ---------------------------------------------------------------- self (My growth)
  if (mode === "self") {
    return (
      <div className="flex min-h-full flex-col" data-work-form="self">
        <div className="sticky top-0 z-10 -mx-4 flex items-center justify-between gap-3 border-b border-charcoal/10 bg-white px-4 py-3 sm:mx-0 sm:rounded-t-2xl">
          <button type="button" onClick={onCancel} className="rounded-lg p-2 text-charcoal hover:bg-charcoal/5" aria-label="Close" data-form-close>
            <CloseIcon className="h-5 w-5" />
          </button>
          <h1 className="flex-1 text-lg font-semibold text-charcoal">{existing ? "Edit work" : "Add work"}</h1>
          <button type="button" className="min-h-[44px] rounded-lg px-2 font-semibold text-lilac-700 hover:bg-lilac-50 disabled:opacity-50" disabled={Boolean(busy)} onClick={() => void onSaveDraft()} data-save-draft>
            {busy === "save" ? "Saving…" : "Save draft"}
          </button>
        </div>
        <div className="flex flex-1 flex-col gap-5 py-5">
          {cyclePicker}
          <label className="block">
            <span className="mb-2 block text-[1.05rem] font-semibold text-charcoal">What did you try?</span>
            <textarea
              className="input min-h-[120px] text-[1rem] leading-relaxed"
              value={tried}
              onChange={(e) => {
                setTried(e.target.value);
                markDirty();
              }}
              placeholder="At the water table I waited after asking who wanted a turn…"
              data-tried
            />
          </label>
          <label className="block">
            <span className="mb-2 flex items-baseline justify-between text-[1.05rem] font-semibold text-charcoal">
              What did tamariki show you?
              <span className="text-sm font-normal text-charcoal/55">Optional</span>
            </span>
            <textarea className="input min-h-[96px] text-[1rem] leading-relaxed" value={tamariki} onChange={(e) => { setTamariki(e.target.value); markDirty(); }} data-tamariki />
          </label>
          {showMore ? (
            <label className="block">
              <span className="mb-2 flex items-baseline justify-between text-[1.05rem] font-semibold text-charcoal">
                What will you try next?
                <span className="text-sm font-normal text-charcoal/55">Optional</span>
              </span>
              <textarea className="input min-h-[80px] text-[1rem]" value={nextTry} onChange={(e) => { setNextTry(e.target.value); markDirty(); }} data-next-try />
            </label>
          ) : (
            <button type="button" className="self-start text-sm font-semibold text-lilac-700 hover:underline" onClick={() => setShowMore(true)} data-show-more>
              + What will you try next?
            </button>
          )}
          {learningFields}
          <div className="divide-y divide-charcoal/10 border-y border-charcoal/10">
            <label className="flex min-h-[56px] items-center gap-3">
              <CalendarIcon className="h-5 w-5 text-charcoal/60" />
              <span className="flex-1 font-semibold text-charcoal">Date</span>
              <input type="date" className="rounded-lg border-0 bg-transparent text-right text-charcoal/80 focus:ring-2 focus:ring-lilac-700" value={workDate} max={`${Number(today.slice(0, 4)) + 1}${today.slice(4)}`} onChange={(e) => { setWorkDate(e.target.value); markDirty(); }} data-work-date aria-label="Date of work" />
            </label>
            <div>
              <button type="button" className="flex min-h-[56px] w-full items-center gap-3 text-left" aria-expanded={showAttach} onClick={() => setShowAttach(!showAttach)} data-attach-toggle>
                <PaperclipIcon className="h-5 w-5 text-charcoal/60" />
                <span className="flex-1 font-semibold text-charcoal">Attach a file or link</span>
                <span className="text-charcoal/55">{file ? "1 file" : link ? "1 link" : "Optional"}</span>
                <ChevronRightIcon className={cn("h-4 w-4 text-charcoal/45 transition-transform", showAttach && "rotate-90")} />
              </button>
              {showAttach && (
                <div className="flex flex-col gap-4 pb-4">
                  {filePicker}
                  {linkInput}
                </div>
              )}
            </div>
            <details className="group">
              <summary className="flex min-h-[56px] cursor-pointer list-none items-center gap-3">
                <NoteIcon className="h-5 w-5 text-charcoal/60" />
                <span className="flex-1 font-semibold text-charcoal">Title and type</span>
                <span className="max-w-[45%] truncate text-charcoal/55">{title || "Suggested from your note"}</span>
                <ChevronRightIcon className="h-4 w-4 text-charcoal/45 transition-transform group-open:rotate-90" />
              </summary>
              <div className="flex flex-col gap-3 pb-4">
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold text-charcoal">Title</span>
                  <input className="input min-h-[44px]" value={title} maxLength={200} onChange={(e) => { setTitle(e.target.value); setTitleTouched(true); markDirty(); }} data-title />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold text-charcoal">Type of work</span>
                  <select className="input min-h-[44px]" value={workType} onChange={(e) => { setWorkType(e.target.value); markDirty(); }} data-work-type>
                    {WORK_TYPES.map((w) => (
                      <option key={w.key} value={w.key}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </details>
          </div>
          {linksSection}
          <p className="flex items-start gap-2.5 text-sm text-charcoal/65" data-privacy-note>
            <LockIcon className="mt-0.5 h-4 w-4 shrink-0" />
            Leave out names and identifying details. Your draft is only visible to you.
          </p>
          {errorBox}
          {confirmBox}
        </div>
        <div className="sticky bottom-[68px] -mx-4 flex flex-col gap-2 border-t border-charcoal/10 bg-white px-4 py-3 sm:bottom-0 sm:mx-0" data-form-footer>
          <div className="flex items-center justify-between gap-2">
            {saveStatus}
            {eligible.length > 0 && (
              <button type="button" className="text-sm font-semibold text-lilac-700 hover:underline" onClick={() => setChoosing(!choosing)} data-change-audience>
                Change who
              </button>
            )}
          </div>
          {choosing && audiencePicker}
          {canShare ? (
            <button type="button" className="btn-primary min-h-[52px] w-full text-base" disabled={Boolean(busy)} onClick={() => void onShare()} data-share>
              <SendIcon className="h-5 w-5" />
              {busy === "share" ? "Sharing…" : saved?.status === "shared" && saved.sharedVersion !== saved.version ? `Share changes with ${readers}` : `Share with ${readers}`}
            </button>
          ) : (
            <p className="rounded-xl bg-charcoal/[0.04] px-4 py-3 text-sm text-charcoal/75" data-no-coach>
              Nobody is assigned to support you yet, so there&apos;s no one to share with. You can keep drafting — ask an admin to assign a coach.
            </p>
          )}
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- lead (staff profile, Add staff work)
  return (
    <div className="flex flex-col gap-5" data-work-form="lead">
      <div className="flex items-center gap-3.5 border-b border-charcoal/10 pb-4">
        <Avatar name={staff.name} />
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold text-charcoal">{staff.name}</p>
          <p className="truncate text-sm text-charcoal/65">{[staff.roomName, open.find((c) => c.id === cycleId)?.title].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
      {cyclePicker}
      <div role="tablist" aria-label="What are you adding?" className="flex gap-6 border-b border-charcoal/10">
        {(
          [
            ["note", "Note", NoteIcon],
            ["file", "File", PaperclipIcon],
            ["link", "Link", LinkIcon],
          ] as const
        ).map(([k, label, Icon]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className={cn("-mb-px inline-flex min-h-[44px] items-center gap-2 border-b-2 px-1 text-[1.02rem]", tab === k ? "border-lilac-700 font-semibold text-lilac-700" : "border-transparent text-charcoal/65 hover:text-charcoal")}
            onClick={() => setTab(k)}
            data-tab={k}
          >
            <Icon className="h-5 w-5" />
            {label}
          </button>
        ))}
      </div>
      {tab === "file" && filePicker}
      {tab === "link" && linkInput}
      {tab === "note" && !observation && (
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-charcoal">Note</span>
          <textarea className="input min-h-[110px] text-[1rem]" value={tried} onChange={(e) => { setTried(e.target.value); markDirty(); }} placeholder="What happened, in a sentence or two" data-tried />
        </label>
      )}
      {tab === "note" && observation && (
        <div className="flex flex-col gap-4" data-observation-prompts>
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-charcoal">What did I notice?</span>
            <textarea className="input min-h-[96px] text-[1rem]" value={tried} onChange={(e) => { setTried(e.target.value); markDirty(); }} data-tried />
          </label>
          <label className="block">
            <span className="mb-1.5 flex justify-between text-sm font-semibold text-charcoal">What did tamariki do?<span className="font-normal text-charcoal/55">Optional</span></span>
            <textarea className="input min-h-[80px] text-[1rem]" value={tamariki} onChange={(e) => { setTamariki(e.target.value); markDirty(); }} data-tamariki />
          </label>
          <label className="block">
            <span className="mb-1.5 flex justify-between text-sm font-semibold text-charcoal">What could we try next?<span className="font-normal text-charcoal/55">Optional</span></span>
            <textarea className="input min-h-[80px] text-[1rem]" value={nextTry} onChange={(e) => { setNextTry(e.target.value); markDirty(); }} data-next-try />
          </label>
        </div>
      )}
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold text-charcoal">Title</span>
        <input className="input min-h-[44px]" value={title} maxLength={200} onChange={(e) => { setTitle(e.target.value); setTitleTouched(true); markDirty(); }} placeholder="Suggested from the file or note" data-title />
      </label>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-charcoal">Date of work</span>
          <input type="date" className="input min-h-[48px]" value={workDate} onChange={(e) => { setWorkDate(e.target.value); markDirty(); }} data-work-date />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-charcoal">Type of work</span>
          <select className="input min-h-[48px]" value={workType} onChange={(e) => { setWorkType(e.target.value); markDirty(); }} data-work-type>
            {WORK_TYPES.map((w) => (
              <option key={w.key} value={w.key}>
                {w.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {learningFields}
      {!observation && <label className="block">
        <span className="mb-1.5 flex items-baseline justify-between text-sm font-semibold text-charcoal">
          What did {subjectFirst} contribute?
          <span className="font-normal text-charcoal/55">Optional</span>
        </span>
        <textarea className="input min-h-[96px] text-[1rem]" value={contribution} onChange={(e) => { setContribution(e.target.value); markDirty(); }} placeholder="For a group plan, what this kaiako added" data-contribution />
      </label>}
      {linksSection}
      <div className="border-t border-charcoal/10 pt-4">
        <div className="flex items-start gap-3">
          <PeopleIcon className="mt-0.5 h-5 w-5 text-charcoal/60" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-charcoal" data-audience-summary>
              {toSubject || chosenPeople.length ? readers : `Only you (${me.name})`}
            </p>
            <p className="text-sm text-charcoal/65">
              {toSubject ? `${subjectFirst} can add a reflection. ` : ""}No email will be sent.{" "}
              <button type="button" className="font-semibold text-lilac-700 hover:underline" onClick={() => setChoosing(!choosing)} data-change-audience>
                Change
              </button>
            </p>
          </div>
        </div>
        {choosing && <div className="mt-3">{audiencePicker}</div>}
      </div>
      <p className="flex items-start gap-2.5 text-sm text-charcoal/65" data-privacy-note>
        <LockIcon className="mt-0.5 h-4 w-4 shrink-0" />
        {observation ? "Private to you until you share it. " : "Use de-identified files. "}Leave out children&apos;s names and identifying details.
      </p>
      {errorBox}
      {confirmBox}
      <div className="sticky bottom-0 -mx-5 mt-1 flex items-center justify-end gap-3 border-t border-charcoal/10 bg-white px-5 py-3 sm:-mx-6 sm:px-6">
        <span className="mr-auto">{saveStatus}</span>
        <button type="button" className="btn-secondary min-h-[48px] px-6" onClick={onCancel} data-form-cancel>
          Cancel
        </button>
        {observation ? (
          <>
            <button type="button" className="btn-secondary min-h-[48px] px-5" disabled={Boolean(busy)} onClick={() => void onSaveDraft()} data-save-draft>
              {busy === "save" ? "Saving…" : "Save draft"}
            </button>
            <button type="button" className="btn-primary min-h-[48px] px-5" disabled={Boolean(busy)} onClick={() => void onShare()} data-share>
              <SendIcon className="h-4 w-4" />
              {busy === "share" ? "Sharing…" : `Share with ${nameList([...(toSubject ? [subjectFirst] : []), ...chosenPeople.map((p) => firstName(p.name))]) || subjectFirst}`}
            </button>
          </>
        ) : (
          <button type="button" className="btn-primary min-h-[48px] px-6" disabled={Boolean(busy)} onClick={() => void (toSubject || chosenPeople.length ? onShare() : onSaveDraft())} data-add-to-profile>
            {busy === "share" || busy === "save" ? "Adding…" : existing ? "Save changes" : "Add to profile"}
          </button>
        )}
      </div>
    </div>
  );
}

export { nzDateLong };
