"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { StatusPill, type PillTone } from "@/components/ui/status-pill";
import { SaveStatus, type SaveState } from "@/components/ui/save-status";
import { SignaturePad, type SignaturePadHandle } from "@/components/staff/signature-pad";
import { StaffDocumentRowActions } from "@/components/staff/staff-document-row-actions";
import { AddStaffDocumentModal } from "@/components/staff/add-staff-document-modal";
import { recordStaffDocumentUpload, type RecordStaffDocumentFields } from "@/lib/actions/staff";
import { abandonSafetyCheck, completeSafetyCheck, saveSafetyDraft } from "@/lib/actions/safety-checks";
import { openPoliceVet } from "@/lib/actions/police-vets";
import { STAFF_DOCUMENT_CATEGORY_LABEL } from "@/lib/constants";
import type { StaffDocumentCategory } from "@/lib/supabase/database.types";
import {
  backdatedTo,
  checklistCtx,
  completionProblems,
  concernsFrom,
  longDate,
  progress,
  readAnswers,
  stepState,
  stepsFor,
  stepsToDo,
  visibleFields,
  type ChecklistAnswers,
  type Field,
  type Step,
  type StepAnswers,
  type StepState,
  type Value,
} from "@/lib/safety-checks/checklist";
import { nextDueFrom } from "@/lib/safety-checks/status";
import type { ChecklistDoc, SafetyChecklistData } from "@/lib/data/safety-checks";
import { cn } from "@/lib/utils";

type Ready = Extract<SafetyChecklistData, { state: "ready" }>;

const STATE_PILL: Record<StepState, { tone: PillTone; label: string }> = {
  done: { tone: "ready", label: "Done" },
  todo: { tone: "attention", label: "To do" },
  optional: { tone: "neutral", label: "Optional" },
  info: { tone: "neutral", label: "Not needed" },
};

const AUTOSAVE_MS = 1200;

/** Staff profile → Start new check: the initial or three-yearly checklist. */
export function SafetyChecklist({ data }: { data: Ready }) {
  const router = useRouter();
  const ctx = useMemo(() => checklistCtx(data), [data]);
  const [answers, setAnswers] = useState<ChecklistAnswers>(() => readAnswers(data.check.answers, ctx, data.meName));
  const [version, setVersion] = useState(data.check.version);
  const [save, setSave] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [completeError, setCompleteError] = useState<{ error: string; problems?: string[] } | null>(null);
  const [completed, setCompleted] = useState<{ nextDue: string } | null>(null);
  const [completing, startComplete] = useTransition();
  const [upload, setUpload] = useState<StaffDocumentCategory | null>(null);
  const dirty = useRef(false);
  const latest = useRef({ answers, version });
  latest.current = { answers, version };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef<Promise<boolean> | null>(null);

  const steps = stepsFor(ctx, answers);
  const prog = progress(steps, answers);
  const problems = completionProblems(ctx, answers);
  const backdated = backdatedTo(ctx, answers);

  const flush = useCallback(async (): Promise<boolean> => {
    if (saving.current) await saving.current;
    if (!dirty.current) return true;
    dirty.current = false;
    setSave("saving");
    const run = (async () => {
      const res = await saveSafetyDraft({ staffId: data.person.staffId, checkId: data.check.id, answers: latest.current.answers, version: latest.current.version });
      if (res.ok) {
        setVersion(res.version);
        latest.current.version = res.version;
        setSave(dirty.current ? "dirty" : "saved");
        setSaveError(null);
        return true;
      }
      dirty.current = true;
      setSave("error");
      setSaveError(res.error);
      return false;
    })();
    saving.current = run;
    const ok = await run;
    saving.current = null;
    return ok;
  }, [data.check.id, data.person.staffId]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  function set(step: string, key: string, value: Value) {
    setAnswers((a) => ({ ...a, steps: { ...a.steps, [step]: { ...(a.steps[step] ?? {}), [key]: value } } }));
    dirty.current = true;
    setSave("dirty");
    setCompleteError(null);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
  }

  function complete() {
    setCompleteError(null);
    startComplete(async () => {
      if (timer.current) clearTimeout(timer.current);
      if (!(await flush())) return;
      const res = await completeSafetyCheck({ staffId: data.person.staffId, checkId: data.check.id, answers: latest.current.answers, version: latest.current.version });
      if (res.ok) {
        // No refresh here: the server page would swap this confirmation for the
        // "already completed" note. The profile and Home were revalidated by the action.
        setCompleted({ nextDue: res.nextDue });
      } else {
        if (res.version) {
          setVersion(res.version);
          latest.current.version = res.version;
        }
        setCompleteError({ error: res.error, problems: res.problems });
      }
    });
  }

  async function onUpload(fields: RecordStaffDocumentFields) {
    const res = await recordStaffDocumentUpload(data.person.staffId, fields);
    if (res.success) router.refresh();
    return res;
  }

  const profileHref = `/staff/${data.person.staffId}?tab=documents#panel-safety-checking`;

  if (completed) {
    return (
      <div className="rounded-2xl border border-charcoal/10 bg-white px-6 py-6" data-checklist-completed>
        <h2 className="text-lg font-semibold text-charcoal">Saved to {data.person.name}&apos;s profile</h2>
        <p className="mt-2 text-sm text-charcoal/80">
          The signed PDF is under Safety Checking on their Documents tab, and it&apos;s in the check history. {answers.steps.risk?.decision === "not_suitable" ? "The decision was Not suitable, so no next check date is set." : `Next check due ${longDate(completed.nextDue)}.`}
        </p>
        <Link href={profileHref} className="btn-primary mt-4 inline-flex min-h-[44px] items-center">
          Back to {data.person.name}
        </Link>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[15rem_1fr]" data-checklist={data.check.kind}>
      <nav aria-label="Checklist steps" className="lg:sticky lg:top-4 lg:self-start">
        <div className="rounded-2xl border border-charcoal/10 bg-white px-4 py-4">
          <p className="text-sm font-semibold text-charcoal" data-checklist-progress>
            {prog.done} of {prog.total} steps done
          </p>
          <div className="mt-2 h-1.5 w-full rounded-full bg-charcoal/10" aria-hidden="true">
            <div className="h-1.5 rounded-full bg-lilac-600" style={{ width: `${prog.total ? (prog.done / prog.total) * 100 : 0}%` }} />
          </div>
          <ol className="mt-3 hidden flex-col gap-1 text-sm lg:flex">
            {steps.map((s) => {
              const st = stepState(s, answers);
              return (
                <li key={s.key}>
                  <a href={`#step-${s.key}`} className="flex items-center gap-2 rounded-lg px-2 py-1 text-charcoal hover:bg-charcoal/5">
                    <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", st === "done" ? "bg-status-ready" : st === "todo" ? "bg-status-attention" : "bg-charcoal/20")} />
                    <span className="truncate">{s.title}</span>
                    <span className="sr-only">: {STATE_PILL[st].label}</span>
                  </a>
                </li>
              );
            })}
          </ol>
          <SaveStatus state={save} className="mt-3" />
          {saveError && (
            <p role="alert" className="mt-1 text-xs text-charcoal" data-checklist-save-error>
              {saveError}
            </p>
          )}
        </div>
      </nav>

      <div className="flex flex-col gap-4">
        <p className="rounded-xl border border-charcoal/10 bg-lilac-50 px-4 py-3 text-sm text-charcoal">
          Tick each step as you check it. A document on the profile doesn&apos;t tick anything by itself: you confirm you&apos;ve looked at it. Your answers save as you go, and the check isn&apos;t complete until it&apos;s signed below.
        </p>
        {steps.map((s) => (
          <StepCard
            key={s.key}
            step={s}
            answers={answers}
            state={stepState(s, answers)}
            documents={data.documents}
            onChange={(k, v) => set(s.key, k, v)}
            onUpload={(cat) => setUpload(cat)}
            staffId={data.person.staffId}
            extra={s.key === "risk" ? <RiskPreamble steps={steps} answers={answers} concerns={concernsFrom(ctx, answers)} /> : null}
          />
        ))}

        <div className="rounded-2xl border border-charcoal/10 bg-white px-5 py-5" data-checklist-finish>
          {problems.length > 0 ? (
            <div className="text-sm text-charcoal" data-checklist-problems>
              <p className="font-medium">Before this can be completed:</p>
              <ul className="mt-1 list-disc pl-5">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-sm text-charcoal">Everything is answered. Completing saves the signed PDF to {data.person.name}&apos;s profile and sets the next check date.</p>
          )}
          {backdated && (
            <p className="mt-3 rounded-xl border border-charcoal/10 bg-lilac-50 px-4 py-3 text-sm text-charcoal" data-checklist-backdated>
              Back-dated: this check will be recorded as completed on {longDate(backdated)}, with the next check due {longDate(nextDueFrom(backdated))}. The PDF and history also show it was entered today.
            </p>
          )}
          {completeError && (
            <div role="alert" className="mt-3 rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal" data-checklist-complete-error>
              {completeError.error}
              {completeError.problems && (
                <ul className="mt-1 list-disc pl-5">
                  {completeError.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" className="btn-primary min-h-[44px]" disabled={problems.length > 0 || completing} onClick={complete} data-checklist-complete>
              {completing ? "Saving…" : "Complete & save to profile"}
            </button>
            <button type="button" className="btn-secondary min-h-[44px]" disabled={completing} onClick={() => void flush()} data-checklist-save>
              Save draft
            </button>
            <Link href={profileHref} className="btn-ghost min-h-[44px] inline-flex items-center" onClick={() => void flush()}>
              Back to profile
            </Link>
          </div>
          <Discard staffId={data.person.staffId} checkId={data.check.id} onDone={() => router.push(profileHref)} />
        </div>
      </div>

      <AddStaffDocumentModal open={upload !== null} onClose={() => setUpload(null)} onUpload={onUpload} fixedCategory={upload ?? undefined} />
    </div>
  );
}

function RiskPreamble({ steps, answers, concerns }: { steps: Step[]; answers: ChecklistAnswers; concerns: string[] }) {
  const left = stepsToDo(steps, answers);
  return (
    <div className="flex flex-col gap-2 text-sm" data-risk-preamble>
      {left.length > 0 && (
        <p className="rounded-xl bg-status-attentionBg px-3 py-2 text-charcoal" data-risk-left>
          Still to finish above: {left.map((s) => s.title).join(", ")}.
        </p>
      )}
      <div className="rounded-xl border border-charcoal/10 px-3 py-2" data-risk-concerns>
        <p className="font-medium text-charcoal">Matters to weigh</p>
        {concerns.length === 0 ? (
          <p className="text-charcoal/80">Nothing flagged in the steps above.</p>
        ) : (
          <ul className="list-disc pl-5 text-charcoal">
            {concerns.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function StepCard({
  step,
  answers,
  state,
  documents,
  onChange,
  onUpload,
  extra,
  staffId,
}: {
  staffId: string;
  step: Step;
  answers: ChecklistAnswers;
  state: StepState;
  documents: ChecklistDoc[];
  onChange: (key: string, value: Value) => void;
  onUpload: (category: StaffDocumentCategory) => void;
  extra: React.ReactNode;
}) {
  const a = answers.steps[step.key] ?? {};
  const pill = STATE_PILL[state];
  return (
    <section id={`step-${step.key}`} className="scroll-mt-6 rounded-2xl border border-charcoal/10 bg-white px-5 py-5" data-step={step.key} data-step-state={state}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-charcoal">{step.title}</h2>
        <StatusPill tone={pill.tone}>{pill.label}</StatusPill>
      </div>
      {step.help && <p className="mt-1 text-sm text-charcoal/75">{step.help}</p>}
      {step.info && <p className="mt-2 text-sm text-charcoal" data-step-info>{step.info}</p>}
      {extra && <div className="mt-3">{extra}</div>}
      {step.fields.length > 0 && (
        <div className="mt-4 flex flex-col gap-4">
          {visibleFields(step, a).map((f) => (
            <FieldRow key={f.key} field={f} value={a[f.key]} stepAnswers={a} documents={documents} onChange={(v) => onChange(f.key, v)} onUpload={onUpload} stepKey={step.key} staffId={staffId} />
          ))}
        </div>
      )}
    </section>
  );
}

const inputCls = "w-full rounded-xl border border-charcoal/20 bg-white px-3 py-2 text-sm text-charcoal focus:border-charcoal focus:outline-none focus:ring-2 focus:ring-charcoal/20";

function FieldRow({
  field: f,
  value,
  documents,
  onChange,
  onUpload,
  stepKey,
  staffId,
}: {
  staffId: string;
  field: Field;
  value: Value;
  stepAnswers: StepAnswers;
  documents: ChecklistDoc[];
  onChange: (v: Value) => void;
  onUpload: (category: StaffDocumentCategory) => void;
  stepKey: string;
}) {
  const id = `f-${stepKey}-${f.key}`;
  const label = (
    <span className="text-sm font-medium text-charcoal">
      {f.label}
      {!f.required && f.type !== "tick" && <span className="font-normal text-charcoal/60"> (optional)</span>}
    </span>
  );
  const hint = f.hint ? <span className="text-xs text-charcoal/70">{f.hint}</span> : null;

  if (f.type === "tick") {
    return (
      <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border border-charcoal/10 px-3 py-2.5 hover:bg-charcoal/[0.03]" data-field={f.key}>
        <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-lilac-600" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
        <span className="text-sm text-charcoal">{f.label}</span>
      </label>
    );
  }
  if (f.type === "yesno" || f.type === "yesnona") {
    const opts = f.type === "yesno" ? [["yes", "Yes"], ["no", "No"]] : [["yes", "Yes"], ["no", "No"], ["na", "Not applicable"]];
    return (
      <fieldset className="flex flex-col gap-1.5" data-field={f.key}>
        <legend className="mb-1.5">{label}</legend>
        {hint}
        <div className="flex flex-wrap gap-2">
          {opts.map(([v, l]) => (
            <label key={v} className={cn("inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border px-4 text-sm", value === v ? "border-charcoal bg-charcoal text-white" : "border-charcoal/20 text-charcoal hover:bg-charcoal/5")}>
              <input type="radio" name={id} value={v} className="sr-only" checked={value === v} onChange={() => onChange(v)} />
              {l}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  if (f.type === "signature") return <SignatureField value={value} onChange={onChange} />;
  if (f.type === "doc") return <DocField field={f} value={value} documents={documents} onChange={onChange} onUpload={onUpload} id={id} label={label} staffId={staffId} />;

  return (
    <label className="flex flex-col gap-1.5" htmlFor={id} data-field={f.key}>
      {label}
      {hint}
      {f.type === "select" ? (
        <select id={id} className={inputCls} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">Choose…</option>
          {f.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : f.type === "longtext" ? (
        <textarea id={id} rows={4} className={inputCls} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value)} maxLength={4000} />
      ) : (
        <input id={id} type={f.type === "date" ? "date" : "text"} className={cn(inputCls, f.type === "date" && "max-w-[12rem]")} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value)} maxLength={f.type === "text" ? 500 : undefined} />
      )}
    </label>
  );
}

function DocField({
  field: f,
  value,
  documents,
  onChange,
  onUpload,
  id,
  label,
  staffId,
}: {
  staffId: string;
  field: Field;
  value: Value;
  documents: ChecklistDoc[];
  onChange: (v: Value) => void;
  onUpload: (category: StaffDocumentCategory) => void;
  id: string;
  label: React.ReactNode;
}) {
  const cats = f.categories ?? [];
  const preferred = documents.filter((d) => cats.includes(d.category));
  const others = documents.filter((d) => !cats.includes(d.category));
  const chosen = documents.find((d) => d.id === value) ?? null;
  const catLabel = (c: string) => (c === "police_vet" ? "Police vet result" : c === "overseas_police_certificate" ? "Overseas police certificate" : STAFF_DOCUMENT_CATEGORY_LABEL[c as StaffDocumentCategory] ?? c);
  const name = (d: ChecklistDoc) => [d.filename, catLabel(d.category), d.uploadedAt ? `uploaded ${longDate(d.uploadedAt.slice(0, 10))}` : null].filter(Boolean).join(" · ");
  return (
    <div className="flex flex-col gap-1.5" data-field={f.key}>
      <label htmlFor={id}>{label}</label>
      {cats.length > 0 && preferred.length === 0 && (
        <p className="text-sm text-charcoal" data-doc-missing>
          <StatusPill tone="attention">Not on profile</StatusPill> <span className="ml-1">No {cats.map(catLabel).join(" or ")} document is on their profile yet.</span>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <select id={id} className={cn(inputCls, "max-w-xl")} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">Choose a document…</option>
          {preferred.length > 0 && (
            <optgroup label={cats.map(catLabel).join(" / ")}>
              {preferred.map((d) => (
                <option key={d.id} value={d.id}>
                  {name(d)}
                </option>
              ))}
            </optgroup>
          )}
          {others.length > 0 && (
            <optgroup label="Other documents on their profile">
              {others.map((d) => (
                <option key={d.id} value={d.id}>
                  {name(d)}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        {cats.length > 0 &&
          (cats.some((c) => c === "police_vet" || c === "overseas_police_certificate") ? (
            <a href={`/staff/${staffId}?tab=documents#panel-police-vets`} target="_blank" rel="noopener" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" data-doc-upload-protected>
              Add under Police vet results
            </a>
          ) : (
            <button type="button" className="btn-ghost min-h-[40px]" onClick={() => onUpload(cats[0] as StaffDocumentCategory)} data-doc-upload>
              Upload
            </button>
          ))}
      </div>
      {chosen && (chosen.protectedResult ? <ProtectedOpen id={chosen.id} /> : <StaffDocumentRowActions storagePath={chosen.storagePath} filename={chosen.filename} />)}
      {typeof value === "string" && value && !chosen && <p className="text-sm text-charcoal">The document chosen earlier is no longer on their profile. Choose another.</p>}
    </div>
  );
}

/** Draws the signature, then keeps it as a small white-background JPEG for the PDF. */
function SignatureField({ value, onChange }: { value: Value; onChange: (v: Value) => void }) {
  const pad = useRef<SignaturePadHandle>(null);
  const [error, setError] = useState<string | null>(null);
  async function use() {
    setError(null);
    const blob = pad.current && !pad.current.isEmpty() ? await pad.current.toBlob() : null;
    if (!blob) return setError("Sign in the box first.");
    const url = await toJpeg(blob).catch(() => null);
    if (!url) return setError("The signature couldn't be read. Try again.");
    onChange(url);
  }
  if (typeof value === "string" && value.startsWith("data:image/jpeg")) {
    return (
      <div className="flex flex-col gap-2" data-field="signature" data-signed>
        <span className="text-sm font-medium text-charcoal">Signature</span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={value} alt="Your signature" className="h-20 w-auto max-w-xs rounded-lg border border-charcoal/10 bg-white object-contain" />
        <button type="button" className="btn-ghost w-fit min-h-[40px]" onClick={() => onChange(null)} data-signature-clear>
          Sign again
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2" data-field="signature">
      <span className="text-sm font-medium text-charcoal">Signature</span>
      <div className="max-w-md rounded-xl border border-charcoal/20">
        <SignaturePad ref={pad} height={140} />
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn-secondary min-h-[40px]" onClick={() => void use()} data-signature-use>
          Use this signature
        </button>
        <button type="button" className="btn-ghost min-h-[40px]" onClick={() => pad.current?.clear()}>
          Clear
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-charcoal">
          {error}
        </p>
      )}
    </div>
  );
}

async function toJpeg(blob: Blob): Promise<string> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const scale = Math.min(1, 600 / img.width);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * scale));
    c.height = Math.max(1, Math.round(img.height * scale));
    const g = c.getContext("2d");
    if (!g) throw new Error("no canvas");
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function Discard({ staffId, checkId, onDone }: { staffId: string; checkId: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open)
    return (
      <button type="button" className="mt-4 text-sm font-medium text-charcoal/70 underline-offset-4 hover:underline" onClick={() => setOpen(true)} data-checklist-discard>
        Discard this check
      </button>
    );
  return (
    <div className="mt-4 flex flex-col gap-2 rounded-xl border border-charcoal/10 px-4 py-3" data-checklist-discard-form>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium text-charcoal">Why is it being discarded? It stays in the history as discarded.</span>
        <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
      </label>
      {error && (
        <p role="alert" className="text-sm text-charcoal">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-secondary min-h-[40px]"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await abandonSafetyCheck({ staffId, checkId, reason });
              if (res.ok) onDone();
              else setError(res.error);
            })
          }
          data-checklist-discard-confirm
        >
          {pending ? "Discarding…" : "Discard check"}
        </button>
        <button type="button" className="btn-ghost min-h-[40px]" onClick={() => setOpen(false)}>
          Keep it
        </button>
      </div>
    </div>
  );
}

/** Opens a protected Police vet result through its own short-lived, logged link. */
function ProtectedOpen({ id }: { id: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className="flex items-center gap-2 text-sm">
      <button
        type="button"
        className="btn-ghost min-h-[36px] text-sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await openPoliceVet({ id, download: false });
            if (res.ok) window.open(res.url, "_blank", "noopener,noreferrer");
            else setError(res.error);
          })
        }
        data-doc-open-protected
      >
        {pending ? "Opening…" : "Open (logged)"}
      </button>
      {error && <span role="alert">{error}</span>}
    </span>
  );
}
