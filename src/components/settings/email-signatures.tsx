"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { StatusPill } from "@/components/ui/status-pill";
import { archiveSignatureDesign, saveSignatureDesign } from "@/lib/actions/email-signatures";
import type { SignaturesPageData, SignatureStaff } from "@/lib/data/email-signatures";
import {
  FIELD_LABEL,
  defaultFields,
  fromOldSignOff,
  isEmptySignature,
  profileValues,
  resolveSignature,
  signatureHtml,
  signatureText,
  versionFor,
  type FieldKey,
  type FieldSetting,
  type SignatureDesign,
  type SignatureFields,
  type SignatureScope,
  type SignatureUse,
  type SocialLink,
} from "@/lib/signatures/design";
import { FONT_STACK } from "@/lib/email/brand";
import { cn } from "@/lib/utils";

type Ready = Extract<SignaturesPageData, { state: "ready" }>;
type Target = { scope: SignatureScope; staffId: string | null; mailbox: string | null; useFor: SignatureUse; design: SignatureDesign | null };

const USE_LABEL: Record<SignatureUse, string> = { all: "All emails", new: "New emails", replies: "Replies and forwards" };
const TEXT_FIELDS: Array<Exclude<FieldKey, "social" | "logo" | "earlydesk">> = ["signOff", "name", "position", "centreName", "mobile", "phone", "email", "website", "address"];
const SWITCH_FIELDS: Array<"logo" | "earlydesk"> = ["logo", "earlydesk"];

const sameOwner = (d: SignatureDesign, t: Pick<Target, "scope" | "staffId" | "mailbox">) => d.scope === t.scope && (d.staffId ?? null) === (t.staffId ?? null) && (d.mailbox ?? null) === (t.mailbox ?? null);

/** Settings → Email signatures: the list, and the designer with its live preview. */
export function EmailSignatures({ data }: { data: Ready }) {
  const router = useRouter();
  const [designs, setDesigns] = useState<SignatureDesign[]>(data.designs);
  const [target, setTarget] = useState<Target | null>(null);
  // Bumped each time a signature is opened from the list, so saving doesn't reset the designer.
  const [opened, setOpened] = useState(0);
  const openTarget = (t: Target) => {
    setTarget(t);
    setOpened((n) => n + 1);
  };
  const mine = data.staff.find((s) => s.id === data.me.staffId) ?? null;
  const staffList = data.me.isAdmin ? data.staff : mine ? [mine] : [];
  const versionsOf = (t: Pick<Target, "scope" | "staffId" | "mailbox">) => designs.filter((d) => sameOwner(d, t)).sort((a, b) => ["all", "new", "replies"].indexOf(a.useFor) - ["all", "new", "replies"].indexOf(b.useFor));

  const onSaved = (d: SignatureDesign) => {
    setDesigns((list) => [...list.filter((x) => x.id !== d.id), d]);
    setTarget((t) => (t ? { ...t, design: d, useFor: d.useFor } : t));
    router.refresh();
  };
  const onRemoved = (id: string) => {
    setDesigns((list) => list.filter((x) => x.id !== id));
    setTarget(null);
    router.refresh();
  };

  const group = ({ title, owner, canEdit, empty, name }: { title: string; owner: Pick<Target, "scope" | "staffId" | "mailbox">; canEdit: boolean; empty: string; name: string }) => {
    const versions = versionsOf(owner);
    const free = (["all", "new", "replies"] as SignatureUse[]).filter((u) => !versions.some((v) => v.useFor === u));
    return (
      <li key={`${owner.scope}:${owner.staffId ?? owner.mailbox ?? "centre"}`} className="flex flex-col gap-2 py-3" data-signature-owner={`${owner.scope}:${owner.staffId ?? owner.mailbox ?? "centre"}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold text-charcoal">{title}</span>
          {versions.length === 0 && <span className="text-xs text-charcoal/70">{empty}</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          {versions.map((v) => (
            <button
              key={v.id}
              type="button"
              className={cn("btn-secondary min-h-[40px] text-sm", target?.design?.id === v.id && "border-charcoal")}
              onClick={() => openTarget({ ...owner, useFor: v.useFor, design: v })}
              aria-label={`${canEdit ? "Edit" : "View"} ${name}, ${USE_LABEL[v.useFor].toLowerCase()}`}
              data-signature-open={v.id}
            >
              {USE_LABEL[v.useFor]}
              {v.othersMayUse && <span className="ml-1 text-xs text-charcoal/70">· shared</span>}
            </button>
          ))}
          {canEdit && free.length > 0 && (
            <button
              type="button"
              className="btn-ghost min-h-[40px] text-sm"
              onClick={() => openTarget({ ...owner, useFor: versions.length ? (free.includes("replies") ? "replies" : free[0]) : "all", design: null })}
              aria-label={`${versions.length ? "Add a version of" : "Set up"} ${name}`}
              data-signature-new={`${owner.scope}:${owner.staffId ?? owner.mailbox ?? "centre"}`}
            >
              {versions.length ? "+ Add a version" : "Set up"}
            </button>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[20rem_1fr]" data-email-signatures>
      <div className="flex flex-col gap-4">
        <section className="card px-4 py-2" aria-label="Centre signature">
          <h2 className="pt-2 text-xs font-semibold uppercase tracking-wide text-charcoal/60">Centre</h2>
          <ul className="divide-y divide-charcoal/10">
            {group({ title: "Centre signature", owner: { scope: "centre", staffId: null, mailbox: null }, canEdit: data.me.isAdmin, empty: "Not set up", name: "the centre signature" })}
          </ul>
        </section>
        {data.me.isAdmin && (
          <section className="card px-4 py-2" aria-label="Mailbox defaults">
            <h2 className="pt-2 text-xs font-semibold uppercase tracking-wide text-charcoal/60">Mailbox defaults</h2>
            {data.mailboxes.length === 0 ? (
              <p className="py-3 text-sm text-charcoal/75">{data.mailboxNote ?? "No mailbox addresses yet."}</p>
            ) : (
              <ul className="divide-y divide-charcoal/10">
                {data.mailboxes.map((m) => group({ title: m, owner: { scope: "mailbox", staffId: null, mailbox: m }, canEdit: true, empty: "Uses the centre signature", name: `the ${m} default` }))}
              </ul>
            )}
            {data.mailboxNote && data.mailboxes.length > 0 && <p className="pb-2 text-xs text-charcoal/70">{data.mailboxNote}</p>}
          </section>
        )}
        <section className="card px-4 py-2" aria-label="Staff signatures">
          <h2 className="pt-2 text-xs font-semibold uppercase tracking-wide text-charcoal/60">{data.me.isAdmin ? "Staff" : "Your signature"}</h2>
          {staffList.length === 0 ? (
            <p className="py-3 text-sm text-charcoal/75">Your login isn&apos;t linked to a staff record, so there&apos;s no personal signature to set up.</p>
          ) : (
            <ul className="divide-y divide-charcoal/10">
              {staffList.map((s) => group({ title: s.id === data.me.staffId ? `${s.name} (you)` : s.name, owner: { scope: "staff", staffId: s.id, mailbox: null }, canEdit: true, empty: "Not set up", name: `${s.name}'s signature` }))}
            </ul>
          )}
        </section>
        <p className="text-xs text-charcoal/70">
          Signatures are added to emails sent from the Business Inbox. Invoices, statements, birthday emails, newsletters and other designed emails keep their own layout.
        </p>
      </div>

      <div>
        {target ? (
          <Designer
            key={opened}
            data={data}
            target={target}
            taken={versionsOf(target).filter((v) => v.id !== target.design?.id).map((v) => v.useFor)}
            centreDesigns={versionsOf({ scope: "centre", staffId: null, mailbox: null })}
            canEdit={data.me.isAdmin || (target.scope === "staff" && target.staffId === data.me.staffId)}
            onSaved={onSaved}
            onRemoved={onRemoved}
            onClose={() => setTarget(null)}
          />
        ) : (
          <div className="card flex min-h-[16rem] flex-col items-start justify-center gap-2 px-6 py-8 text-sm text-charcoal" data-signature-empty>
            <p className="text-base font-semibold">Choose a signature to edit</p>
            <p className="text-charcoal/75">
              Each signature fills in from the staff profile and the centre&apos;s details. Switch any line off, or type over it. Replies and forwards can have their own shorter version.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function Designer({
  data,
  target,
  taken,
  centreDesigns,
  canEdit,
  onSaved,
  onRemoved,
  onClose,
}: {
  data: Ready;
  target: Target;
  taken: SignatureUse[];
  centreDesigns: SignatureDesign[];
  canEdit: boolean;
  onSaved: (d: SignatureDesign) => void;
  onRemoved: (id: string) => void;
  onClose: () => void;
}) {
  const d = target.design;
  const [fields, setFields] = useState<SignatureFields>(() => d?.fields ?? defaultFields(target.scope));
  const [useFor, setUseFor] = useState<SignatureUse>(d?.useFor ?? target.useFor);
  const [othersMayUse, setOthersMayUse] = useState(d?.othersMayUse ?? false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [pending, start] = useTransition();
  const staff: SignatureStaff | null = target.scope === "staff" ? data.staff.find((s) => s.id === target.staffId) ?? null : null;
  const fromChoices = target.scope === "mailbox" ? [target.mailbox as string] : data.mailboxes;
  const [from, setFrom] = useState<string>(fromChoices[0] ?? "");
  const [view, setView] = useState<"html" | "text">("html");
  const [narrow, setNarrow] = useState(false);
  const [origin, setOrigin] = useState<string | null>(null);
  useEffect(() => setOrigin(window.location.origin), []);

  const centreDesign = target.scope === "centre" ? null : versionFor(centreDesigns, useFor === "replies" ? "replies" : "new");
  const profile = useMemo(
    () => profileValues({ scope: target.scope, staff, centre: data.centre, centreDesign, otherCentreDesigns: centreDesigns.filter((x) => x !== centreDesign), from: from || null, aiSignOff: data.aiSignOff }),
    [target.scope, staff, data.centre, centreDesign, centreDesigns, from, data.aiSignOff]
  );
  const resolved = resolveSignature(fields, profile);
  const title = target.scope === "centre" ? "Centre signature" : target.scope === "mailbox" ? `${target.mailbox} default` : `${staff?.name ?? "Staff"}'s signature`;

  const change = (next: SignatureFields) => {
    setFields(next);
    setDirty(true);
    setSaved(false);
  };
  const setField = (k: Exclude<FieldKey, "social">, patch: Partial<FieldSetting>) => change({ ...fields, [k]: { ...(fields[k] ?? { on: false }), ...patch } });
  const links = fields.social?.links ?? null;
  const setLinks = (next: SocialLink[] | null) => change({ ...fields, social: { on: fields.social?.on ?? true, links: next } });

  const save = () => {
    setError(null);
    start(async () => {
      const res = await saveSignatureDesign({ id: d?.id ?? null, scope: target.scope, staffId: target.staffId, mailbox: target.mailbox, useFor, fields, othersMayUse, expectedVersion: d?.version ?? null });
      if (!res.ok) return setError(res.error);
      setDirty(false);
      setSaved(true);
      onSaved(res.design);
    });
  };
  const remove = () => {
    if (!d) return;
    setError(null);
    start(async () => {
      const res = await archiveSignatureDesign({ id: d.id, expectedVersion: d.version });
      if (!res.ok) return setError(res.error);
      onRemoved(d.id);
    });
  };

  const html = signatureHtml(resolved, { assetBase: origin ? `${origin}/email` : null });
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;padding:18px;background:#fff;font-family:${FONT_STACK};color:#292735;font-size:15px;line-height:22px;"><p style="margin:0 0 4px;">Kia ora,</p><p style="margin:0;color:#625F6D;">Your message goes here.</p>${html}</body></html>`;
  const usesOptions = (["all", "new", "replies"] as SignatureUse[]).filter((u) => u === useFor || !taken.includes(u));

  return (
    <section className="card flex flex-col gap-5 px-4 py-5 sm:px-6" aria-label={`Edit ${title}`} data-signature-designer={target.scope}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-charcoal">{title}</h2>
          <p className="text-sm text-charcoal/70">{d ? `Last changed ${d.updatedAt ? new Date(d.updatedAt).toLocaleDateString("en-NZ", { day: "numeric", month: "short", year: "numeric" }) : ""}` : "Not saved yet"}</p>
        </div>
        <button type="button" className="btn-ghost text-sm" onClick={onClose} disabled={pending}>
          Close
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <fieldset className="flex min-w-0 flex-col gap-3" disabled={!canEdit || pending}>
          <legend className="sr-only">Signature fields</legend>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-charcoal">Used for</span>
            <select className="input" value={useFor} onChange={(e) => { setUseFor(e.target.value as SignatureUse); setDirty(true); }} data-signature-use>
              {usesOptions.map((u) => (
                <option key={u} value={u}>
                  {USE_LABEL[u]}
                </option>
              ))}
            </select>
          </label>
          {staff?.oldSignOff && canEdit && (
            <button
              type="button"
              className="btn-ghost self-start text-sm"
              onClick={() => {
                const o = fromOldSignOff(staff.oldSignOff ?? "");
                const next = { ...fields };
                (Object.keys(o) as Array<"signOff" | "name" | "position">).forEach((k) => (next[k] = { on: true, value: o[k] ?? null }));
                change(next);
              }}
              data-signature-import
            >
              Import my old sign-off
            </button>
          )}
          {TEXT_FIELDS.map((k) => {
            const f = fields[k] ?? { on: false };
            const auto = profile[k] ?? null;
            const typed = typeof f.value === "string";
            return (
              <div key={k} className="flex flex-col gap-1 rounded-xl border border-charcoal/10 px-3 py-2.5" data-signature-field={k}>
                <label className="flex items-center justify-between gap-3 text-sm font-medium text-charcoal">
                  {FIELD_LABEL[k]}
                  <input type="checkbox" role="switch" className="h-5 w-5 accent-lilac-600" checked={f.on} onChange={(e) => setField(k, { on: e.target.checked })} aria-label={`Show ${FIELD_LABEL[k].toLowerCase()}`} />
                </label>
                {f.on && (
                  <>
                    <input
                      className={k === "address" ? "input" : "input"}
                      value={typed ? (f.value as string) : ""}
                      placeholder={auto ?? (k === "website" ? "e.g. beachkids.co.nz" : "Not on the profile: type it here")}
                      onChange={(e) => setField(k, { value: e.target.value === "" ? null : e.target.value })}
                      aria-label={FIELD_LABEL[k]}
                      maxLength={k === "address" ? 240 : 160}
                    />
                    <span className="text-xs text-charcoal/65">
                      {typed ? (
                        <>
                          Typed here.{" "}
                          {auto && (
                            <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setField(k, { value: null })}>
                              Use {k === "email" ? "the sending address" : "the profile value"}
                            </button>
                          )}
                        </>
                      ) : auto ? (
                        k === "email"
                          ? "The address the email is sent from."
                          : target.scope === "staff" && (k === "name" || k === "position" || k === "mobile")
                            ? "From the staff profile: follows it if it changes."
                            : k === "signOff" || k === "name"
                              ? target.scope === "centre" ? "The usual wording: type over it to change it." : "From the centre signature: follows it if it changes."
                              : "From the centre's details: follows it if it changes."
                      ) : (
                        "Nothing on file: left out unless you type it."
                      )}
                    </span>
                  </>
                )}
              </div>
            );
          })}
          {SWITCH_FIELDS.map((k) => (
            <label key={k} className="flex items-center justify-between gap-3 rounded-xl border border-charcoal/10 px-3 py-2.5 text-sm font-medium text-charcoal" data-signature-field={k}>
              {FIELD_LABEL[k]}
              <input type="checkbox" role="switch" className="h-5 w-5 accent-lilac-600" checked={Boolean(fields[k]?.on)} onChange={(e) => setField(k, { on: e.target.checked })} aria-label={`Show ${FIELD_LABEL[k].toLowerCase()}`} />
            </label>
          ))}
          <div className="flex flex-col gap-2 rounded-xl border border-charcoal/10 px-3 py-2.5" data-signature-field="social">
            <label className="flex items-center justify-between gap-3 text-sm font-medium text-charcoal">
              {FIELD_LABEL.social}
              <input type="checkbox" role="switch" className="h-5 w-5 accent-lilac-600" checked={Boolean(fields.social?.on)} onChange={(e) => change({ ...fields, social: { on: e.target.checked, links } })} aria-label="Show social media links" />
            </label>
            {fields.social?.on &&
              (links === null && target.scope !== "centre" ? (
                <p className="text-xs text-charcoal/70">
                  Uses the centre&apos;s links{profile.social?.length ? `: ${profile.social.map((l) => l.label).join(", ")}` : " (none added yet)"}.{" "}
                  <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setLinks([...(profile.social ?? [])])}>
                    Use different links
                  </button>
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {(links ?? []).map((l, i) => (
                    <div key={i} className="grid grid-cols-[7rem_1fr_auto] gap-2" data-signature-link={i}>
                      <input className="input" value={l.label} placeholder="Facebook" aria-label={`Link ${i + 1} name`} maxLength={40} onChange={(e) => setLinks((links ?? []).map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                      <input className="input" value={l.url} placeholder="facebook.com/…" aria-label={`Link ${i + 1} address`} maxLength={300} onChange={(e) => setLinks((links ?? []).map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
                      <button type="button" className="btn-ghost px-2 text-sm" aria-label={`Remove link ${i + 1}`} onClick={() => setLinks((links ?? []).filter((_, j) => j !== i))}>
                        Remove
                      </button>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-3">
                    {(links ?? []).length < 6 && (
                      <button type="button" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setLinks([...(links ?? []), { label: "", url: "" }])} data-signature-add-link>
                        + Add a link
                      </button>
                    )}
                    {target.scope !== "centre" && (
                      <button type="button" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setLinks(null)}>
                        Use the centre&apos;s links
                      </button>
                    )}
                  </div>
                </div>
              ))}
          </div>
          {target.scope === "staff" && (
            <label className="flex items-start gap-3 rounded-xl border border-charcoal/10 px-3 py-2.5 text-sm text-charcoal">
              <input type="checkbox" className="mt-0.5 h-5 w-5 accent-lilac-600" checked={othersMayUse} onChange={(e) => { setOthersMayUse(e.target.checked); setDirty(true); }} data-signature-shared />
              <span>
                <span className="font-medium">Others may send with this</span>
                <span className="block text-xs text-charcoal/70">For example, someone replying on {staff?.name ?? "this person"}&apos;s behalf. Off: only {staff?.name ?? "they"} can choose it.</span>
              </span>
            </label>
          )}
        </fieldset>

        <div className="flex min-w-0 flex-col gap-3" data-signature-preview-panel>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-charcoal">Preview</h3>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Preview options">
              <button type="button" aria-pressed={view === "html"} className={cn("rounded-lg px-2.5 py-1.5 text-sm", view === "html" ? "bg-charcoal text-white" : "text-charcoal hover:bg-charcoal/5")} onClick={() => setView("html")}>
                Formatted
              </button>
              <button type="button" aria-pressed={view === "text"} className={cn("rounded-lg px-2.5 py-1.5 text-sm", view === "text" ? "bg-charcoal text-white" : "text-charcoal hover:bg-charcoal/5")} onClick={() => setView("text")} data-signature-view-text>
                Plain text
              </button>
              <button type="button" aria-pressed={narrow} className={cn("rounded-lg px-2.5 py-1.5 text-sm", narrow ? "bg-charcoal text-white" : "text-charcoal hover:bg-charcoal/5")} onClick={() => setNarrow((v) => !v)}>
                Phone width
              </button>
            </div>
          </div>
          {fromChoices.length > 1 && (
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-charcoal/75">Sent from</span>
              <select className="input" value={from} onChange={(e) => setFrom(e.target.value)} data-signature-from>
                {fromChoices.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className={cn("overflow-hidden rounded-xl border border-charcoal/15 bg-white", narrow && "mx-auto w-[360px] max-w-full")}>
            {isEmptySignature(resolved) ? (
              <p className="px-4 py-6 text-sm text-charcoal/70" data-signature-preview-empty>
                Every line is switched off, so no signature would be added.
              </p>
            ) : view === "html" ? (
              origin && <iframe title="Signature preview" srcDoc={doc} sandbox="" className="block h-[320px] w-full" data-signature-preview />
            ) : (
              <pre className="whitespace-pre-wrap px-4 py-4 font-sans text-sm text-charcoal" data-signature-preview-text>
                {`Kia ora,\nYour message goes here.\n\n${signatureText(resolved)}`}
              </pre>
            )}
          </div>
          <p className="text-xs text-charcoal/70">This is how it arrives in Gmail, Outlook and Apple Mail. Outlook may hide the logo until the reader allows pictures; the centre name shows in its place.</p>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-status-actionBg px-3 py-2 text-sm font-medium text-status-action" data-signature-error>
          {error}
        </p>
      )}
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-charcoal/10 pt-4">
          <button type="button" className="btn-primary min-h-[44px]" onClick={save} disabled={pending || (!dirty && Boolean(d))} data-signature-save>
            {pending ? "Saving…" : d ? "Save changes" : "Save signature"}
          </button>
          {saved && !dirty && (
            <span role="status" className="text-sm text-charcoal" data-signature-saved>
              <StatusPill tone="ready">Saved</StatusPill>
            </span>
          )}
          {d &&
            (confirmRemove ? (
              <span className="flex flex-wrap items-center gap-2 text-sm text-charcoal" data-signature-confirm-remove>
                Remove this signature? It&apos;s kept in the history.
                <button type="button" className="btn-secondary min-h-[40px]" onClick={remove} disabled={pending} data-signature-remove-yes>
                  Remove
                </button>
                <button type="button" className="btn-ghost min-h-[40px]" onClick={() => setConfirmRemove(false)}>
                  Keep
                </button>
              </span>
            ) : (
              <button type="button" className="btn-ghost ml-auto min-h-[44px] text-sm" onClick={() => setConfirmRemove(true)} data-signature-remove>
                Remove
              </button>
            ))}
        </div>
      ) : (
        <p className="border-t border-charcoal/10 pt-4 text-sm text-charcoal/75">Only an admin can change this signature.</p>
      )}
    </section>
  );
}
