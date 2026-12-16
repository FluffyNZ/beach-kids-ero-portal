"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { archiveRestriction, restrictionDocumentLink, saveRestriction, uploadRestrictionDocument, type RestrictionInput } from "@/lib/actions/child-records";
import { RESTRICTION_KINDS, RESTRICTION_KIND_LABEL, informationAnswer, limitsCollection, restrictionActive, type ContactRow, type PickupEntry, type RestrictionRow } from "@/lib/children/records";
import type { RestrictionPrivate } from "@/lib/data/child-records";
import { Field, Notice, RecordSection, fmtDate } from "./shared";

function RestrictionForm({
  idPrefix,
  initial,
  contacts,
  isAdmin,
  pending,
  onSave,
  onCancel,
}: {
  idPrefix: string;
  initial: RestrictionInput;
  contacts: ContactRow[];
  isAdmin: boolean;
  pending: boolean;
  onSave: (r: RestrictionInput) => void;
  onCancel: () => void;
}) {
  const [r, setR] = useState<RestrictionInput>(initial);
  const set = <K extends keyof RestrictionInput>(k: K, v: RestrictionInput[K]) => setR((x) => ({ ...x, [k]: v }));
  return (
    <form
      className="flex flex-col gap-3 rounded-xl border-2 border-status-action/40 bg-white p-3 sm:p-4"
      data-restriction-form={idPrefix}
      onSubmit={(e) => {
        e.preventDefault();
        onSave(r);
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Person's name" htmlFor={`${idPrefix}-name`}>
          <input id={`${idPrefix}-name`} name="person_name" className="input" required value={r.person_name} onChange={(e) => set("person_name", e.target.value)} />
        </Field>
        <Field label="Is this person on the contact list?" htmlFor={`${idPrefix}-contact`} hint="Linking makes sure they're never shown as cleared to collect.">
          <select
            id={`${idPrefix}-contact`}
            className="input"
            value={r.contact_id ?? ""}
            onChange={(e) => {
              const c = contacts.find((x) => x.id === e.target.value);
              setR((x) => ({ ...x, contact_id: e.target.value || null, person_name: c && !x.person_name.trim() ? c.full_name : x.person_name }));
            }}
          >
            <option value="">No / not sure — match by name</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.full_name}
                {c.relationship ? ` (${c.relationship})` : ""}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <fieldset className="flex flex-col gap-1.5 text-sm">
        <legend className="label">Restriction</legend>
        {RESTRICTION_KINDS.map((k) => (
          <label key={k} className="flex items-center gap-2">
            <input type="radio" name={`${idPrefix}-kind`} value={k} checked={r.kind === k} onChange={() => set("kind", k)} />
            {RESTRICTION_KIND_LABEL[k]}
          </label>
        ))}
      </fieldset>
      {r.kind === "information_only" ? (
        <p className="rounded-lg bg-canvas px-3 py-2 text-xs text-charcoal/80" data-information-note>
          This person may still collect if the contact list allows it. Staff must not share information or photos about the child with them.
        </p>
      ) : (
        <fieldset className="flex flex-col gap-1.5 text-sm" data-information-question>
          <legend className="label">Does this also cover information and photos about the child?</legend>
          <p className="-mt-1 text-xs text-charcoal/70">Check the order or agreement. A yes means staff don&apos;t share updates or photos with this person, and keeps them out of the family app when it comes.</p>
          {([
            [true, "Yes — no information or photos"],
            [false, "No — collection only"],
          ] as const).map(([v, label]) => (
            <label key={String(v)} className="flex items-center gap-2">
              <input type="radio" name={`${idPrefix}-info`} value={String(v)} checked={r.covers_information === v} onChange={() => set("covers_information", v)} />
              {label}
            </label>
          ))}
        </fieldset>
      )}
      <Field label="The restriction, exactly" htmlFor={`${idPrefix}-text`} hint="e.g. “Must not collect. Supervised contact only at the family centre.” Use the wording of the order or agreement.">
        <textarea id={`${idPrefix}-text`} name="restriction_text" rows={2} className="input" required value={r.restriction_text} onChange={(e) => set("restriction_text", e.target.value)} />
      </Field>
      <Field
        label={r.kind === "information_only" ? "What staff must do" : "What staff must do at pickup"}
        htmlFor={`${idPrefix}-instructions`}
        hint={r.kind === "information_only" ? "Shown to staff with this person's name, e.g. “Don't give updates or photos. Refer questions to the office.”" : "Shown to staff at pickup. Keep it practical — background goes in private notes."}
      >
        <textarea id={`${idPrefix}-instructions`} name="staff_instructions" rows={2} className="input" required value={r.staff_instructions} onChange={(e) => set("staff_instructions", e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3 sm:max-w-md">
        <Field label="From (optional)" htmlFor={`${idPrefix}-from`}>
          <input id={`${idPrefix}-from`} type="date" className="input" value={r.starts_on ?? ""} onChange={(e) => set("starts_on", e.target.value || null)} />
        </Field>
        <Field label="Until (optional)" htmlFor={`${idPrefix}-until`}>
          <input id={`${idPrefix}-until`} type="date" className="input" value={r.ends_on ?? ""} onChange={(e) => set("ends_on", e.target.value || null)} />
        </Field>
      </div>
      {isAdmin ? (
        <Field label="Private background notes (admins only)" htmlFor={`${idPrefix}-private`} hint="Never shown on lists, the pickup view or printouts.">
          <textarea id={`${idPrefix}-private`} name="background_notes" rows={3} className="input" value={r.background_notes ?? ""} onChange={(e) => set("background_notes", e.target.value)} />
        </Field>
      ) : (
        <p className="text-xs text-charcoal/60">Background notes and documents can only be added by an admin.</p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onCancel} disabled={pending}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={pending || !r.person_name.trim() || !r.restriction_text.trim() || !r.staff_instructions.trim() || (r.kind !== "information_only" && r.covers_information == null)} data-save="restriction">
          {pending ? "Saving…" : "Save restriction"}
        </button>
      </div>
    </form>
  );
}

/** Section 4 — access and collection restrictions. */
export function RestrictionsSection({
  childId,
  restrictions,
  privateParts,
  contacts,
  pickup,
  isAdmin,
  today,
}: {
  childId: string;
  restrictions: RestrictionRow[];
  privateParts: Record<string, RestrictionPrivate> | null;
  contacts: ContactRow[];
  pickup: PickupEntry[];
  isAdmin: boolean;
  today: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [showEnded, setShowEnded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadFor, setUploadFor] = useState<string | null>(null);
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
  const current = restrictions.filter((r) => !r.archived_at);
  const ended = restrictions.filter((r) => r.archived_at);
  const conflicts = pickup.filter((p) => p.conflict);
  const legacy = contacts.filter((c) => c.forbidden_access && !current.some((r) => limitsCollection(r.kind) && (r.contact_id === c.id || (r.person_id && r.person_id === c.person_id) || r.person_name.toLowerCase().trim() === c.full_name.toLowerCase().trim())));

  return (
    <RecordSection
      id="restrictions"
      title="4. Access and collection restrictions"
      description="Anyone who must not collect, may only have contact under stated conditions, or must not be given information or photos. Staff see the instruction; private notes and documents stay with admins."
    >
      <div className="flex flex-col gap-3">
        {conflicts.map((p) => (
          <Notice key={p.contact.id} tone="error">
            <span className="font-semibold">Conflict:</span> {p.contact.full_name} is marked “authorised to collect” in contacts, but has a current restriction. They are <span className="font-semibold">not</span> shown as cleared to collect. Untick “Authorised to collect” on their contact, or end the restriction if it no longer applies.
          </Notice>
        ))}
        {legacy.map((c) => (
          <Notice key={c.id} tone="attention">
            {c.full_name} is marked “no access” on the contact list but has no instructions for staff yet.{" "}
            <button
              type="button"
              className="font-medium text-lilac-700 underline-offset-4 hover:underline"
              onClick={() => setEditing(`legacy-${c.id}`)}
            >
              Add the restriction details
            </button>
          </Notice>
        ))}

        {current.length === 0 && !editing && <p className="text-sm text-charcoal/70" data-no-restrictions>No restrictions recorded.</p>}
        <ul className="flex flex-col gap-2" aria-label="Current restrictions">
          {current.map((r) => {
            const priv = privateParts?.[r.id];
            const live = restrictionActive(r, today);
            return (
              <li key={r.id} className="rounded-xl border-2 border-status-action/50 bg-status-actionBg/30 px-3 py-3 sm:px-4" data-restriction={r.person_name}>
                {editing === r.id ? (
                  <RestrictionForm
                    idPrefix={`r-${r.id.slice(0, 6)}`}
                    initial={{ ...r, background_notes: priv?.background_notes ?? "" }}
                    contacts={contacts}
                    isAdmin={isAdmin}
                    pending={pending}
                    onCancel={() => setEditing(null)}
                    onSave={(x) => run(() => saveRestriction(childId, r.id, x), "Restriction saved.", () => setEditing(null))}
                  />
                ) : (
                  <div className="flex flex-col gap-1.5 text-sm">
                    <p className="font-semibold text-charcoal">
                      {r.person_name} — {RESTRICTION_KIND_LABEL[r.kind]}
                      {!live && <span className="ml-2 rounded-full bg-charcoal/[0.06] px-2 py-0.5 text-xs font-medium">{r.starts_on && r.starts_on > today ? `Starts ${fmtDate(r.starts_on)}` : "Not in force"}</span>}
                    </p>
                    <p className="text-charcoal">{r.restriction_text}</p>
                    <p className="text-charcoal">
                      <span className="font-medium">Staff instruction:</span> {r.staff_instructions}
                    </p>
                    {r.covers_information !== undefined && (
                      <p className="text-charcoal" data-information={informationAnswer(r)}>
                        <span className="font-medium">Information and photos:</span>{" "}
                        {informationAnswer(r) === "yes" ? (
                          "not to be shared with this person"
                        ) : informationAnswer(r) === "no" ? (
                          "not covered"
                        ) : (
                          <span className="rounded-full bg-status-action px-2 py-0.5 text-xs font-semibold text-white">Not answered yet — use Edit</span>
                        )}
                      </p>
                    )}
                    {(r.starts_on || r.ends_on) && (
                      <p className="text-xs text-charcoal/70">
                        {r.starts_on ? `From ${fmtDate(r.starts_on)}` : ""}
                        {r.starts_on && r.ends_on ? " " : ""}
                        {r.ends_on ? `until ${fmtDate(r.ends_on)}` : ""}
                      </p>
                    )}
                    {isAdmin && (
                      <div className="mt-1 rounded-lg bg-white/70 px-3 py-2 text-xs text-charcoal" data-private-notes>
                        <p className="font-medium">Private (admins only)</p>
                        <p className="whitespace-pre-wrap text-charcoal/80">{priv?.background_notes || "No background notes."}</p>
                        <p className="mt-1">
                          {priv?.has_document ? (
                            <button
                              type="button"
                              className="font-medium text-lilac-700 underline-offset-4 hover:underline"
                              onClick={() =>
                                start(async () => {
                                  const res = await restrictionDocumentLink(childId, r.id);
                                  if (res.ok) window.open(res.url, "_blank", "noopener,noreferrer");
                                  else setError(res.error);
                                })
                              }
                            >
                              Open {priv.document_name ?? "document"}
                            </button>
                          ) : (
                            <span className="text-charcoal/70">No supporting document.</span>
                          )}{" "}
                          <button
                            type="button"
                            className="font-medium text-lilac-700 underline-offset-4 hover:underline"
                            onClick={() => {
                              setUploadFor(r.id);
                              fileRef.current?.click();
                            }}
                          >
                            {priv?.has_document ? "Replace" : "Add a document"}
                          </button>
                        </p>
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap gap-2">
                      <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setEditing(r.id)} disabled={pending}>
                        Edit
                      </button>
                      <button type="button" className="btn-ghost px-2 py-1.5" onClick={() => run(() => archiveRestriction(childId, r.id), `Restriction for ${r.person_name} ended. It's kept on record.`)} disabled={pending}>
                        End restriction
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {editing === "new" || (editing ?? "").startsWith("legacy-") ? (
          (() => {
            const legacyContact = (editing ?? "").startsWith("legacy-") ? contacts.find((c) => `legacy-${c.id}` === editing) : null;
            return (
              <RestrictionForm
                idPrefix="new-restriction"
                initial={{ person_name: legacyContact?.full_name ?? "", contact_id: legacyContact?.id ?? null, kind: "must_not_collect", covers_information: null, restriction_text: "", staff_instructions: "", starts_on: null, ends_on: null, background_notes: "" }}
                contacts={contacts}
                isAdmin={isAdmin}
                pending={pending}
                onCancel={() => setEditing(null)}
                onSave={(x) => run(() => saveRestriction(childId, null, x), `Restriction for ${x.person_name} saved.`, () => setEditing(null))}
              />
            );
          })()
        ) : (
          <button type="button" className="btn-secondary self-start" onClick={() => setEditing("new")} disabled={pending} data-add-restriction>
            + Add a restriction
          </button>
        )}

        {ended.length > 0 && (
          <div>
            <button type="button" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setShowEnded((x) => !x)}>
              {showEnded ? "Hide" : "Show"} ended restrictions ({ended.length})
            </button>
            {showEnded && (
              <ul className="mt-2 flex flex-col gap-1 text-sm text-charcoal/70">
                {ended.map((r) => (
                  <li key={r.id}>
                    {r.person_name} — {RESTRICTION_KIND_LABEL[r.kind]} (ended {fmtDate(r.archived_at)})
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <input
          ref={fileRef}
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f || !uploadFor) return;
            const fd = new FormData();
            fd.append("file", f);
            const id = uploadFor;
            run(() => uploadRestrictionDocument(childId, id, fd), "Document saved (admins only).");
            e.target.value = "";
          }}
        />
        {error && <Notice tone="error">{error}</Notice>}
        {notice && <Notice tone="ok">{notice}</Notice>}
      </div>
    </RecordSection>
  );
}
