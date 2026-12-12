"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { linkFamilyContact, removeContact, saveContact, type ContactInput } from "@/lib/actions/child-records";
import type { ContactRow, PickupEntry } from "@/lib/children/records";
import type { LinkableContact } from "@/lib/data/child-records";
import { Field, Notice, RecordSection, Toggle } from "./shared";
import { ExistingContactSearch } from "./existing-contact-search";
import { cn } from "@/lib/utils";

const EMPTY: ContactInput = { full_name: "", relationship: "", phone: "", alt_phone: "", email: "", postal_address: "", call_priority: null, is_parent_guardian: false, is_primary_caregiver: false, is_emergency_contact: false, can_pick_up: false, notes: "" };

function inputFrom(c: ContactRow): ContactInput {
  return {
    full_name: c.full_name,
    relationship: c.relationship ?? "",
    phone: c.phone ?? "",
    alt_phone: c.alt_phone ?? "",
    email: c.email ?? "",
    postal_address: c.postal_address ?? "",
    call_priority: c.call_priority,
    is_parent_guardian: c.is_parent_guardian,
    is_primary_caregiver: c.is_primary_caregiver,
    is_emergency_contact: c.is_emergency_contact,
    can_pick_up: c.can_pick_up,
    notes: c.notes ?? "",
  };
}

function ContactForm({ idPrefix, initial, forbidden, onSave, onCancel, pending, submitLabel }: { idPrefix: string; initial: ContactInput; forbidden: boolean; onSave: (c: ContactInput) => void; onCancel: () => void; pending: boolean; submitLabel: string }) {
  const [f, setF] = useState<ContactInput>(initial);
  const set = <K extends keyof ContactInput>(k: K, val: ContactInput[K]) => setF((c) => ({ ...c, [k]: val }));
  return (
    <form
      className="flex flex-col gap-3 rounded-xl border border-lilac-200 bg-lilac-50/40 p-3 sm:p-4"
      data-contact-form={idPrefix}
      onSubmit={(e) => {
        e.preventDefault();
        onSave(f);
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Name" htmlFor={`${idPrefix}-name`}>
          <input id={`${idPrefix}-name`} name="contact_name" className="input" required value={f.full_name} onChange={(e) => set("full_name", e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Relationship to the child" htmlFor={`${idPrefix}-rel`}>
          <input id={`${idPrefix}-rel`} name="relationship" className="input" list="relationship-options" value={f.relationship ?? ""} onChange={(e) => set("relationship", e.target.value)} placeholder="e.g. Mum, Nana, Uncle" />
        </Field>
        <Field label="Mobile" htmlFor={`${idPrefix}-phone`}>
          <input id={`${idPrefix}-phone`} name="phone" type="tel" className="input" value={f.phone ?? ""} onChange={(e) => set("phone", e.target.value)} />
        </Field>
        <Field label="Email (optional)" htmlFor={`${idPrefix}-email`}>
          <input id={`${idPrefix}-email`} name="email" type="email" className="input" value={f.email ?? ""} onChange={(e) => set("email", e.target.value)} />
        </Field>
        <Field label="Call priority" htmlFor={`${idPrefix}-priority`} hint="1 = call first. Leave blank if it doesn't matter.">
          <input id={`${idPrefix}-priority`} name="call_priority" type="number" min={1} max={20} className="input" value={f.call_priority ?? ""} onChange={(e) => set("call_priority", e.target.value === "" ? null : Number(e.target.value))} />
        </Field>
        <Field label="Daytime phone (optional)" htmlFor={`${idPrefix}-alt`}>
          <input id={`${idPrefix}-alt`} name="alt_phone" type="tel" className="input" value={f.alt_phone ?? ""} onChange={(e) => set("alt_phone", e.target.value)} />
        </Field>
        <Field label="Postal address (optional)" htmlFor={`${idPrefix}-address`} className="sm:col-span-2">
          <input id={`${idPrefix}-address`} name="postal_address" className="input" value={f.postal_address ?? ""} onChange={(e) => set("postal_address", e.target.value)} autoComplete="off" />
        </Field>
      </div>
      <p className="-mt-1 text-xs text-charcoal/60">Recording an email here doesn&apos;t add this person to invoices, newsletters or any other emails.</p>
      <fieldset className="flex flex-col gap-2">
        <legend className="label">For this child only</legend>
        <Toggle id={`${idPrefix}-guardian`} label="Parent or legal guardian" checked={Boolean(f.is_parent_guardian)} onChange={(x) => set("is_parent_guardian", x)} />
        <Toggle id={`${idPrefix}-primary`} label="Primary caregiver" checked={Boolean(f.is_primary_caregiver)} onChange={(x) => set("is_primary_caregiver", x)} />
        <Toggle id={`${idPrefix}-emergency`} label="Emergency contact" disabled={forbidden} checked={Boolean(f.is_emergency_contact)} onChange={(x) => set("is_emergency_contact", x)} />
        <Toggle
          id={`${idPrefix}-collect`}
          label="Authorised to collect"
          hint={forbidden ? "Marked “no access” for this child — can't be authorised." : "Only for this child. Siblings are set on their own records."}
          disabled={forbidden}
          checked={Boolean(f.can_pick_up)}
          onChange={(x) => set("can_pick_up", x)}
        />
      </fieldset>
      <Field label="Notes (optional)" htmlFor={`${idPrefix}-notes`}>
        <input id={`${idPrefix}-notes`} name="contact_notes" className="input" value={f.notes ?? ""} onChange={(e) => set("notes", e.target.value)} />
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onCancel} disabled={pending}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={pending || !f.full_name.trim()} data-save="contact">
          {pending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}

function Roles({ c, p }: { c: ContactRow; p: PickupEntry | undefined }) {
  const chips: Array<{ text: string; tone: string }> = [];
  if (c.is_parent_guardian) chips.push({ text: "Parent / guardian", tone: "bg-lilac-100" });
  if (c.is_primary_caregiver) chips.push({ text: "Primary caregiver", tone: "bg-lilac-100" });
  if (c.is_emergency_contact) chips.push({ text: "Emergency contact", tone: "bg-lilac-100" });
  if (p?.cleared) chips.push({ text: "Cleared to collect", tone: "bg-status-readyBg" });
  if (p?.conflict) chips.push({ text: "Restricted — not cleared to collect", tone: "bg-status-actionBg" });
  if (c.forbidden_access) chips.push({ text: "No access", tone: "bg-status-actionBg" });
  if (!c.can_pick_up && !c.forbidden_access) chips.push({ text: "Not authorised to collect", tone: "bg-charcoal/[0.06]" });
  return (
    <span className="mt-1 flex flex-wrap gap-1.5">
      {chips.map((x) => (
        <span key={x.text} className={cn("rounded-full px-2 py-0.5 text-xs font-medium text-charcoal", x.tone)}>
          {x.text}
        </span>
      ))}
    </span>
  );
}

/** Section 2 — whānau and contacts. */
export function ContactsSection({
  childId,
  childName,
  contacts,
  pickup,
  linkable,
  billPayer,
}: {
  childId: string;
  childName: string;
  contacts: ContactRow[];
  pickup: PickupEntry[];
  linkable: LinkableContact[];
  billPayer: { full_name: string; phone: string | null; email: string | null } | null;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | "new" | null>(contacts.length === 0 ? "new" : null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const firstName = childName.trim().split(/\s+/)[0];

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
  const offer = linkable.filter((l) => !l.alreadyLinkedHere);

  return (
    <RecordSection id="contacts" title="2. Whānau and contacts" description={`Parent/guardian, emergency contacts and who is authorised to collect ${firstName}. Each is set for this child only.`}>
      <datalist id="relationship-options">
        {["Mum", "Dad", "Parent", "Guardian", "Nana", "Koro", "Grandmother", "Grandfather", "Aunt", "Uncle", "Step-parent", "Whānau", "Friend"].map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
      <div className="flex flex-col gap-3">
        {contacts.length === 0 && editing !== "new" && <p className="text-sm text-charcoal/70">No contacts yet.</p>}
        <ul className="flex flex-col gap-2" aria-label="Contacts">
          {contacts.map((c) => {
            const p = pickup.find((x) => x.contact.id === c.id);
            return (
              <li key={c.id} className="rounded-xl border border-charcoal/10 px-3 py-2.5 sm:px-4" data-contact={c.full_name}>
                {editing === c.id ? (
                  <ContactForm
                    idPrefix={`c-${c.id.slice(0, 6)}`}
                    initial={inputFrom(c)}
                    forbidden={c.forbidden_access}
                    pending={pending}
                    submitLabel="Save contact"
                    onCancel={() => setEditing(null)}
                    onSave={(f) => run(() => saveContact(childId, c.id, f), `Saved ${f.full_name}.`, () => setEditing(null))}
                  />
                ) : (
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-charcoal">
                        {c.call_priority && <span className="mr-1.5 rounded-full bg-charcoal px-1.5 py-0.5 text-[11px] text-white" title="Call priority">{c.call_priority}</span>}
                        {c.full_name}
                        {c.relationship && <span className="font-normal text-charcoal/70"> · {c.relationship}</span>}
                        {c.person_id && <span className="ml-1.5 text-xs font-normal text-charcoal/60">(shared with a sibling)</span>}
                      </p>
                      <dl className="mt-0.5 grid grid-cols-[5.5rem_1fr] gap-x-2 gap-y-0.5 text-sm text-charcoal/80" data-contact-details>
                        <dt className="text-charcoal/60">Mobile</dt>
                        <dd data-field="mobile">{c.phone ? <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="underline-offset-4 hover:underline">{c.phone}</a> : <span className="text-charcoal/60">Not recorded</span>}</dd>
                        {c.alt_phone && (
                          <>
                            <dt className="text-charcoal/60">Daytime</dt>
                            <dd data-field="daytime"><a href={`tel:${c.alt_phone.replace(/[^\d+]/g, "")}`} className="underline-offset-4 hover:underline">{c.alt_phone}</a></dd>
                          </>
                        )}
                        <dt className="text-charcoal/60">Email</dt>
                        <dd data-field="email" className="break-all">{c.email ? <a href={`mailto:${c.email}`} className="underline-offset-4 hover:underline">{c.email}</a> : <span className="text-charcoal/60">Not recorded</span>}</dd>
                        {c.postal_address && (
                          <>
                            <dt className="text-charcoal/60">Address</dt>
                            <dd data-field="address">{c.postal_address}</dd>
                          </>
                        )}
                      </dl>
                      {c.notes && <p className="mt-1 text-xs text-charcoal/70" data-field="notes">{c.notes}</p>}
                      <Roles c={c} p={p} />
                      {p?.conflict && p.restriction && <p className="mt-1 text-xs font-medium text-status-action">Restriction: {p.restriction.staff_instructions}</p>}
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setEditing(c.id)} disabled={pending}>
                        Edit
                      </button>
                      {confirmRemove === c.id ? (
                        <>
                          <button type="button" className="btn-secondary border-status-action/40 px-3 py-1.5 text-status-action" disabled={pending} onClick={() => run(() => removeContact(childId, c.id), `Removed ${c.full_name}.`, () => setConfirmRemove(null))}>
                            Remove from {firstName}
                          </button>
                          <button type="button" className="btn-ghost px-2 py-1.5" onClick={() => setConfirmRemove(null)}>
                            Keep
                          </button>
                        </>
                      ) : (
                        <button type="button" className="btn-ghost px-2 py-1.5" onClick={() => setConfirmRemove(c.id)} disabled={pending}>
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {editing === "new" ? (
          <>
            <ExistingContactSearch
              childId={childId}
              firstName={firstName}
              pending={pending}
              onAdd={(hit) => run(() => linkFamilyContact(childId, hit.contactId), `Added ${hit.full_name}. Nothing is authorised for ${firstName} yet — edit to set it.`, () => setEditing(null))}
            />
            <p className="text-sm font-medium text-charcoal">Or enter a new contact</p>
            <ContactForm idPrefix="new" initial={EMPTY} forbidden={false} pending={pending} submitLabel="Add contact" onCancel={() => setEditing(null)} onSave={(f) => run(() => saveContact(childId, null, f), `Added ${f.full_name}.`, () => setEditing(null))} />
          </>
        ) : (
          <button type="button" className="btn-secondary self-start" onClick={() => setEditing("new")} disabled={pending} data-add-contact>
            + Add another contact
          </button>
        )}

        {offer.length > 0 && (
          <div className="rounded-xl bg-canvas px-3 py-3 sm:px-4" data-linkable>
            <p className="text-sm font-medium text-charcoal">Contacts already recorded for a sibling</p>
            <p className="text-xs text-charcoal/70">Linking shares their name, phone and email. Their permissions don&apos;t carry over — set what they&apos;re allowed for {firstName} after linking.</p>
            <ul className="mt-2 flex flex-col gap-1.5">
              {offer.map((l) => (
                <li key={l.contactId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    <span className="font-medium">{l.full_name}</span>
                    {l.relationship && <span className="text-charcoal/70"> · {l.relationship}</span>}
                    <span className="text-charcoal/70"> — on {l.childName}&apos;s record</span>
                  </span>
                  <button type="button" className="btn-secondary px-3 py-1.5" disabled={pending} onClick={() => run(() => linkFamilyContact(childId, l.contactId), `Linked ${l.full_name}. Nothing is authorised for ${firstName} yet — edit to set it.`)} data-link-contact={l.full_name}>
                    Link to {firstName}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="rounded-xl border border-charcoal/10 px-3 py-2.5 text-sm sm:px-4" data-bill-payer>
          <p className="text-xs font-medium uppercase tracking-wide text-charcoal/60">Bill payer (kept separate)</p>
          {billPayer ? (
            <p className="mt-0.5 text-charcoal">
              <span className="font-medium">{billPayer.full_name}</span>
              {billPayer.phone && <> · {billPayer.phone}</>}
              {billPayer.email && <> · {billPayer.email}</>}
            </p>
          ) : (
            <p className="mt-0.5 text-charcoal/70">No bill payer set.</p>
          )}
          <p className="mt-0.5 text-xs text-charcoal/60">Paying fees doesn&apos;t make someone a contact or authorise them to collect. Change the bill payer with Edit profile.</p>
        </div>

        {error && <Notice tone="error">{error}</Notice>}
        {notice && <Notice tone="ok">{notice}</Notice>}
      </div>
    </RecordSection>
  );
}
