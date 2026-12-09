"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { removeAllergy, saveAllergy, saveDietaryPreferences, setAllergyStatus, type AllergyInput } from "@/lib/actions/child-records";
import { ALLERGY_STATUS_LABEL, INSTRUCTIONS_SOURCE_LABEL, type AllergyRow, type AllergyStatus } from "@/lib/children/records";
import { Field, Notice, RecordSection } from "./shared";
import { cn } from "@/lib/utils";

const EMPTY: AllergyInput = { allergen: "", known_reaction: "", instructions: "", instructions_source: null, plan_location: "", medication_location: "" };

function AllergyForm({ idPrefix, initial, pending, onSave, onCancel, submitLabel }: { idPrefix: string; initial: AllergyInput; pending: boolean; onSave: (a: AllergyInput) => void; onCancel: () => void; submitLabel: string }) {
  const [a, setA] = useState<AllergyInput>(initial);
  const set = <K extends keyof AllergyInput>(k: K, v: AllergyInput[K]) => setA((x) => ({ ...x, [k]: v }));
  return (
    <form
      className="flex flex-col gap-3 rounded-xl border border-status-action/30 bg-status-actionBg/30 p-3 sm:p-4"
      data-allergy-form={idPrefix}
      onSubmit={(e) => {
        e.preventDefault();
        onSave(a);
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Allergic to" htmlFor={`${idPrefix}-allergen`}>
          <input id={`${idPrefix}-allergen`} name="allergen" className="input" required value={a.allergen} onChange={(e) => set("allergen", e.target.value)} placeholder="e.g. Peanuts" />
        </Field>
        <Field label="Known reaction" htmlFor={`${idPrefix}-reaction`}>
          <input id={`${idPrefix}-reaction`} name="known_reaction" className="input" value={a.known_reaction ?? ""} onChange={(e) => set("known_reaction", e.target.value)} placeholder="e.g. Hives, swelling of lips" />
        </Field>
      </div>
      <Field label="What staff should do" htmlFor={`${idPrefix}-instructions`} hint="Use the whānau's or the care plan's own words.">
        <textarea id={`${idPrefix}-instructions`} name="instructions" rows={3} className="input" value={a.instructions ?? ""} onChange={(e) => set("instructions", e.target.value)} />
      </Field>
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <legend className="label">These instructions are</legend>
        {(Object.keys(INSTRUCTIONS_SOURCE_LABEL) as Array<keyof typeof INSTRUCTIONS_SOURCE_LABEL>).map((k) => (
          <label key={k} className="flex items-center gap-1.5">
            <input type="radio" name={`${idPrefix}-source`} checked={a.instructions_source === k} onChange={() => set("instructions_source", k)} />
            {INSTRUCTIONS_SOURCE_LABEL[k]}
          </label>
        ))}
      </fieldset>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Where the care plan is kept" htmlFor={`${idPrefix}-plan`}>
          <input id={`${idPrefix}-plan`} name="plan_location" className="input" value={a.plan_location ?? ""} onChange={(e) => set("plan_location", e.target.value)} placeholder="e.g. Red folder, Tainui room" />
        </Field>
        <Field label="Where prescribed medication is kept" htmlFor={`${idPrefix}-meds`}>
          <input id={`${idPrefix}-meds`} name="medication_location" className="input" value={a.medication_location ?? ""} onChange={(e) => set("medication_location", e.target.value)} placeholder="e.g. Locked cabinet, office" />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onCancel} disabled={pending}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={pending || !a.allergen.trim()} data-save="allergy">
          {pending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}

/** Section 3 — health and allergies. */
export function HealthSection({ childId, status, allergies, dietary }: { childId: string; status: AllergyStatus; allergies: AllergyRow[]; dietary: string | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [diet, setDiet] = useState(dietary ?? "");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string, after?: () => void) => {
    setError(null);
    setNotice(null);
    start(async () => {
      const res = await fn();
      if (!res.ok) return setError((res as any).error);
      setNotice(done);
      after?.();
      router.refresh();
    });
  };

  return (
    <RecordSection id="health" title="3. Health and allergies" description="Allergies are recorded one by one. Dietary preferences are kept separately.">
      <div className="flex flex-col gap-4">
        <fieldset data-allergy-status={status}>
          <legend className="label">Allergy status</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {(["not_confirmed", "none_known", "recorded"] as AllergyStatus[]).map((s) => {
              const on = status === s;
              // "Allergies recorded" opens the form for the first allergy; the other two
              // can't be chosen while allergies are listed.
              const disabled = pending || (s !== "recorded" && allergies.length > 0);
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={on}
                  disabled={disabled && !on}
                  onClick={() => (s === "recorded" ? setEditing("new") : run(() => setAllergyStatus(childId, s), `Allergy status: ${ALLERGY_STATUS_LABEL[s]}.`))}
                  className={cn(
                    "min-h-[40px] rounded-full border px-3.5 text-sm",
                    on ? (s === "recorded" ? "border-status-action bg-status-actionBg font-semibold" : "border-lilac-300 bg-lilac-100 font-semibold") : "border-charcoal/15 bg-white text-charcoal/80",
                    disabled && !on && "opacity-50"
                  )}
                >
                  {on && <span aria-hidden="true">● </span>}
                  {ALLERGY_STATUS_LABEL[s]}
                </button>
              );
            })}
          </div>
          {allergies.length > 0 && <p className="mt-1 text-xs text-charcoal/60">Remove the allergies below to change the status.</p>}
        </fieldset>

        <ul className="flex flex-col gap-2" aria-label="Allergies">
          {allergies.map((a) => (
            <li key={a.id} className="rounded-xl border border-status-action/30 px-3 py-2.5 sm:px-4" data-allergy={a.allergen}>
              {editing === a.id ? (
                <AllergyForm
                  idPrefix={`a-${a.id.slice(0, 6)}`}
                  initial={{ ...a, known_reaction: a.known_reaction ?? "", instructions: a.instructions ?? "", plan_location: a.plan_location ?? "", medication_location: a.medication_location ?? "" }}
                  pending={pending}
                  submitLabel="Save allergy"
                  onCancel={() => setEditing(null)}
                  onSave={(x) => run(() => saveAllergy(childId, a.id, x), `Saved ${x.allergen}.`, () => setEditing(null))}
                />
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <dl className="min-w-0 text-sm">
                    <dt className="font-semibold text-charcoal">{a.allergen}</dt>
                    <dd className="text-charcoal/80">Reaction: {a.known_reaction || "not recorded"}</dd>
                    {a.instructions && <dd className="mt-1 whitespace-pre-wrap text-charcoal">{a.instructions}{a.instructions_source && <span className="text-xs text-charcoal/60"> — {INSTRUCTIONS_SOURCE_LABEL[a.instructions_source]}</span>}</dd>}
                    <dd className="mt-1 text-xs text-charcoal/70">
                      Care plan: {a.plan_location || "not recorded"} · Medication: {a.medication_location || "not recorded"}
                    </dd>
                  </dl>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setEditing(a.id)} disabled={pending}>
                      Edit
                    </button>
                    <button type="button" className="btn-ghost px-2 py-1.5" onClick={() => run(() => removeAllergy(childId, a.id), `Removed ${a.allergen}.`)} disabled={pending}>
                      Remove
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
        {editing === "new" ? (
          <AllergyForm idPrefix="new-allergy" initial={EMPTY} pending={pending} submitLabel="Add allergy" onCancel={() => setEditing(null)} onSave={(x) => run(() => saveAllergy(childId, null, x), `Added ${x.allergen}.`, () => setEditing(null))} />
        ) : (
          <button type="button" className="btn-secondary self-start" onClick={() => setEditing("new")} disabled={pending} data-add-allergy>
            + Add an allergy
          </button>
        )}

        <form
          className="flex flex-col gap-2 border-t border-charcoal/10 pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => saveDietaryPreferences(childId, diet), "Dietary preferences saved.");
          }}
        >
          <Field label="Dietary preferences (not allergies)" htmlFor="dietary" hint="e.g. vegetarian, halal, no pork. Allergies go above.">
            <textarea id="dietary" name="dietary_preferences" rows={2} className="input" value={diet} onChange={(e) => setDiet(e.target.value)} />
          </Field>
          <button type="submit" className="btn-secondary self-end" disabled={pending || diet === (dietary ?? "")}>
            Save dietary preferences
          </button>
        </form>

        {error && <Notice tone="error">{error}</Notice>}
        {notice && <Notice tone="ok">{notice}</Notice>}
      </div>
    </RecordSection>
  );
}
