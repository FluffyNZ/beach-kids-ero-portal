"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createChildRecord, saveChildDetails } from "@/lib/actions/child-records";
import { saveChildNsn } from "@/lib/actions/child-nsn";
import { checkNsn } from "@/lib/children/nsn";
import { AnswerSourceFields, PermissionChecklist, changedAnswers, newChildChecklistRows, type AnswerSource } from "./permissions-section";
import type { PermissionAnswer } from "@/lib/children/records";
import { ETHNICITY_OPTIONS, GENDER_OPTIONS, LANGUAGE_OPTIONS } from "@/lib/children/records";
import { getCurrentAge } from "@/lib/age";
import { formatAgeParts } from "@/lib/child-format";
import { Field, Notice, RecordSection, TagPicker } from "./shared";

export type DetailsValues = {
  full_name: string;
  preferred_name: string | null;
  date_of_birth: string | null;
  gender: string | null;
  residential_address: string | null;
  ethnicities: string[];
  home_languages: string[];
  /** Existing children with only an age entered. */
  age_years?: number | null;
  age_months?: number | null;
};

function ageText(dob: string, today: string): string | null {
  const a = getCurrentAge(dob, new Date(`${today}T12:00:00Z`));
  return a ? formatAgeParts(a.totalMonths, "long") : null;
}

/** Section 1 — child details. In "create" mode it's the first step of Add
 * child (with room, start date and bill payer); afterwards the same fields
 * edit the same record. */
export function DetailsSection({
  mode,
  childId,
  values,
  today,
  rooms = [],
  billPayerOptions = [],
  nsn = null,
}: {
  /** Only for staff who manage enrolments: the NSN field (null hides it). */
  nsn?: { value: string | null } | null;
  mode: "create" | "edit";
  childId?: string;
  values: DetailsValues;
  today: string;
  rooms?: Array<{ id: string; name: string }>;
  billPayerOptions?: Array<{ id: string; full_name: string }>;
}) {
  const router = useRouter();
  const [v, setV] = useState<DetailsValues>(values);
  const [extra, setExtra] = useState({ room_id: "", start_date: "", bill_payer_name: "", age_years: "", age_months: "", special: "" });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [feeChange, setFeeChange] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [nsnText, setNsnText] = useState(nsn?.value ?? "");
  const [nsnSaved, setNsnSaved] = useState(nsn?.value ?? "");
  // Add child only: the permissions checklist, saved with the child.
  const permRows = useMemo(() => newChildChecklistRows(), []);
  const [permAnswers, setPermAnswers] = useState<Record<string, PermissionAnswer | null>>({});
  const [permSource, setPermSource] = useState<AnswerSource>({ given_by: "", given_by_contact_id: null, evidence_reference: "Enrolment form", decided_on: today });
  const permChanges = changedAnswers(permRows, permAnswers);
  const permCount = Object.keys(permChanges).length;
  const set = <K extends keyof DetailsValues>(k: K, val: DetailsValues[K]) => {
    setSaved(false);
    setFeeChange(null);
    setV((cur) => ({ ...cur, [k]: val }));
  };
  const age = useMemo(() => (v.date_of_birth ? ageText(v.date_of_birth, today) : null), [v.date_of_birth, today]);
  const hadOnlyAge = !values.date_of_birth && (values.age_years !== null && values.age_years !== undefined);

  const submit = (confirmFeeChange = false) => {
    setError(null);
    if (nsn) {
      const n = checkNsn(nsnText);
      if (!n.ok) return setError(n.error);
    }
    start(async () => {
      if (mode === "create") {
        const num = (s: string) => (s.trim() === "" ? null : Number(s));
        const res = await createChildRecord({
          ...v,
          age_years: v.date_of_birth ? null : num(extra.age_years),
          age_months: v.date_of_birth ? null : num(extra.age_months),
          room_id: extra.room_id || null,
          start_date: extra.start_date || null,
          bill_payer_name: extra.bill_payer_name || null,
          special_weekly_override: num(extra.special),
          permissions: permCount ? { answers: permChanges, ...permSource } : null,
          nsn: nsn ? nsnText : null,
        });
        if (!res.ok) return setError(res.error);
        router.push(`/children/${res.childId}/record?new=1${res.permissionsError ? "&permissions=unsaved" : ""}${res.nsnError ? "&nsn=unsaved" : ""}`);
        return;
      }
      const res = await saveChildDetails(childId!, v, { confirmFeeChange });
      if (!res.ok) {
        if ("feeChange" in res) return setFeeChange(res.error);
        return setError(res.error);
      }
      if (nsn && nsnText.trim() !== nsnSaved.trim()) {
        const n = await saveChildNsn(childId!, nsnText);
        if (!n.ok) return setError(`Details saved, but not the NSN: ${n.error}`);
        setNsnSaved(n.nsn ?? "");
        setNsnText(n.nsn ?? "");
      }
      setSaved(true);
      router.refresh();
    });
  };

  return (
    <RecordSection
      id="details"
      title="1. Child details"
      description={mode === "create" ? "Only the name is needed to start. Save, then add the rest now or later." : nsn ? "Name, date of birth, gender, NSN, address, ethnicity and languages." : "Name, date of birth, gender, address, ethnicity and languages."}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit(false);
        }}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="full_name">
            <input id="full_name" name="full_name" className="input" required value={v.full_name} onChange={(e) => set("full_name", e.target.value)} autoComplete="off" />
          </Field>
          <Field label="Preferred name (optional)" htmlFor="preferred_name" hint="What the child likes to be called.">
            <input id="preferred_name" name="preferred_name" className="input" value={v.preferred_name ?? ""} onChange={(e) => set("preferred_name", e.target.value || null)} autoComplete="off" />
          </Field>
          <Field
            label="Date of birth"
            htmlFor="date_of_birth"
            hint={
              age ? (
                <span data-age>Age: {age}</span>
              ) : hadOnlyAge ? (
                <span data-dob-missing>Date of birth not recorded — only an age was entered. Add it from the birth certificate or enrolment form; it's never guessed.</span>
              ) : (
                <span>Age is worked out from this.</span>
              )
            }
          >
            <input id="date_of_birth" name="date_of_birth" type="date" max={today} className="input" value={v.date_of_birth ?? ""} onChange={(e) => set("date_of_birth", e.target.value || null)} />
          </Field>
          <Field label="Gender" htmlFor="gender">
            <select id="gender" name="gender" className="input" value={v.gender ?? ""} onChange={(e) => set("gender", e.target.value || null)}>
              <option value="">Not recorded</option>
              {Array.from(new Set([...(v.gender && !GENDER_OPTIONS.includes(v.gender as any) ? [v.gender] : []), ...GENDER_OPTIONS])).map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </Field>
          {nsn && (
            <Field
              label="National Student Number (NSN) — optional"
              htmlFor="nsn"
              hint="Exactly as on the enrolment record. Leave blank if it isn't known — Earlydesk never makes one up. Only staff who manage enrolments can see it."
            >
              <input
                id="nsn"
                name="nsn"
                className="input font-mono"
                inputMode="numeric"
                autoComplete="off"
                maxLength={20}
                value={nsnText}
                onChange={(e) => {
                  setSaved(false);
                  setNsnText(e.target.value);
                }}
              />
            </Field>
          )}
          <Field label="Residential address" htmlFor="residential_address" className="sm:col-span-2">
            <textarea id="residential_address" name="residential_address" rows={2} className="input" value={v.residential_address ?? ""} onChange={(e) => set("residential_address", e.target.value || null)} />
          </Field>
        </div>

        {mode === "create" && !v.date_of_birth && (
          <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
            <Field label="Age if no date of birth yet — years" htmlFor="age_years">
              <input id="age_years" type="number" min={0} max={8} className="input" value={extra.age_years} onChange={(e) => setExtra({ ...extra, age_years: e.target.value })} />
            </Field>
            <Field label="Months" htmlFor="age_months">
              <input id="age_months" type="number" min={0} max={11} className="input" value={extra.age_months} onChange={(e) => setExtra({ ...extra, age_months: e.target.value })} />
            </Field>
          </div>
        )}

        <TagPicker id="ethnicities" label="Ethnic origin(s)" options={ETHNICITY_OPTIONS} value={v.ethnicities} onChange={(x) => set("ethnicities", x)} writeInLabel="Another ethnicity — type it in" />
        <TagPicker id="home_languages" label="Language(s) spoken at home" options={LANGUAGE_OPTIONS} value={v.home_languages} onChange={(x) => set("home_languages", x)} writeInLabel="Another language — type it in" />

        {mode === "create" && (
          <div className="grid grid-cols-1 gap-4 border-t border-charcoal/10 pt-4 sm:grid-cols-2">
            <Field label="Room" htmlFor="room_id">
              <select id="room_id" className="input" value={extra.room_id} onChange={(e) => setExtra({ ...extra, room_id: e.target.value })}>
                <option value="">Not set</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Start date" htmlFor="start_date">
              <input id="start_date" type="date" className="input" value={extra.start_date} onChange={(e) => setExtra({ ...extra, start_date: e.target.value })} />
              <p className="mt-1 text-xs text-charcoal/70" data-start-date-hint>With a future date, they stay off the roll, ratios and fees until that day. Left empty, they count as started today.</p>
            </Field>
            <Field label="Bill payer" htmlFor="bill_payer_name" hint="An existing bill payer's exact name links to them (siblings). Bill payers are separate from contacts.">
              <input id="bill_payer_name" list="bill-payer-options" className="input" value={extra.bill_payer_name} onChange={(e) => setExtra({ ...extra, bill_payer_name: e.target.value })} autoComplete="off" />
              <datalist id="bill-payer-options">
                {billPayerOptions.map((b) => (
                  <option key={b.id} value={b.full_name} />
                ))}
              </datalist>
            </Field>
            <Field label="Special weekly rate ($) — optional" htmlFor="special_weekly_override" hint="Leave blank unless there's an agreed special rate.">
              <input id="special_weekly_override" type="number" min={0} step="0.01" className="input" value={extra.special} onChange={(e) => setExtra({ ...extra, special: e.target.value })} />
            </Field>
          </div>
        )}

        {mode === "create" && (
          <section className="flex flex-col gap-3 border-t border-charcoal/10 pt-4" aria-labelledby="new-permissions-title" data-new-child-permissions>
            <div>
              <h3 id="new-permissions-title" className="text-sm font-semibold text-charcoal">
                Permissions
              </h3>
              <p className="mt-0.5 text-sm text-charcoal/70">Tick Yes or No from the enrolment form. Leave a row blank if it wasn&apos;t answered — it stays Not recorded.</p>
            </div>
            <PermissionChecklist rows={permRows} answers={permAnswers} onAnswer={(k, a) => setPermAnswers((cur) => ({ ...cur, [k]: a }))} idPrefix="new-perm" />
            {permCount > 0 && (
              <AnswerSourceFields
                value={permSource}
                onChange={setPermSource}
                contacts={extra.bill_payer_name.trim() ? [{ id: null, full_name: extra.bill_payer_name.trim() }] : []}
                today={today}
                idPrefix="new-perm"
              />
            )}
          </section>
        )}

        {feeChange && (
          <Notice tone="attention">
            <p className="font-medium">This changes the child&apos;s fees.</p>
            <p className="mt-0.5">{feeChange}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="btn-primary" disabled={pending} onClick={() => submit(true)} data-confirm-fee-change>
                Save and update fees
              </button>
              <button type="button" className="btn-ghost" onClick={() => setFeeChange(null)}>
                Cancel
              </button>
            </div>
          </Notice>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        {saved && <Notice tone="ok">Saved.</Notice>}

        <div className="flex justify-end">
          <button type="submit" className="btn-primary" disabled={pending || !v.full_name.trim()} data-save="details">
            {pending ? "Saving…" : mode === "create" ? "Save and continue" : "Save details"}
          </button>
        </div>
      </form>
    </RecordSection>
  );
}
