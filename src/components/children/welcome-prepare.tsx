"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelWelcome, saveWelcomeDraft } from "@/lib/actions/onboarding";
import type { WelcomePrepareData } from "@/lib/data/onboarding";
import { fillDesign, renderDesignEmail } from "@/lib/email-design/render";
import {
  childNote,
  listNames,
  preselected,
  recipientOptions,
  sectionsOf,
  shortDate,
  welcomeDesignFor,
  welcomeProblems,
  welcomeValues,
  firstName,
} from "@/lib/onboarding/welcome";
import { cn } from "@/lib/utils";

type Ready = Extract<WelcomePrepareData, { state: "ready" }>;
const box = "rounded-2xl border border-charcoal/10 bg-white px-5 py-4";

export function WelcomePrepare({ data }: { data: Ready }) {
  const router = useRouter();
  const editing = data.editing;
  const [childIds, setChildIds] = useState<string[]>(() =>
    editing ? editing.childIds : data.children.filter((c) => preselected(c, data.today) || (c.id === data.fromChildId && !c.welcome)).map((c) => c.id)
  );
  const options = useMemo(() => recipientOptions({ selected: childIds, contacts: data.contacts, billPayer: { name: data.family.name, email: data.family.email } }), [childIds, data]);
  const [picked, setPicked] = useState<Record<string, boolean>>(() => (editing ? Object.fromEntries(editing.recipients.map((r) => [r.key, true])) : {}));
  const recipientOn = (key: string, suggested: boolean) => picked[key] ?? (editing ? false : suggested);
  const recipients = options.filter((o) => !o.blocked && recipientOn(o.key, o.suggested));
  const [includeFees, setIncludeFees] = useState(editing ? editing.includeFees : true);
  const sections = useMemo(() => sectionsOf(data.template), [data.template]);
  const [off, setOff] = useState<string[]>(editing?.sectionsOff ?? []);
  const [settling, setSettling] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(editing?.settling ?? {}).map(([k, v]) => [k, v.join("\n")])));
  const [view, setView] = useState<"desktop" | "phone">("desktop");
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");

  const chosen = childIds.map((id) => data.details[id]).filter(Boolean);
  const feesSectionOff = sections.some((s) => s.hasFees && off.includes(s.id));
  const problems = welcomeProblems({ children: chosen, recipients, includeFees: includeFees && !feesSectionOff });
  const settlingLines = Object.fromEntries(Object.entries(settling).map(([k, v]) => [k, v.split("\n").map((l) => l.trim()).filter(Boolean)]));
  const recipient = recipients.find((r) => r.key === previewKey) ?? recipients[0] ?? null;

  const html = useMemo(() => {
    if (!recipient) return null;
    const mine = chosen.filter((c) => recipient.childIds.includes(c.id));
    const design = welcomeDesignFor(data.template, { children: chosen, recipient, settling: settlingLines, sectionsOff: off, includeFees, teachers: data.teachers, family: { reference: data.family.reference, arrangement: data.family.arrangement } });
    const starts = mine.map((c) => c.startDate).filter((d): d is string => Boolean(d)).sort();
    const values = welcomeValues(mine.map((c) => c.name), [firstName(recipient.name)], starts[0] ?? null, data.centreName);
    const f = fillDesign(design, data.subject, data.previewText, values);
    return { html: renderDesignEmail(f.design, { subject: f.subject, previewText: f.previewText, logoUrl: data.logoUrl }), subject: f.subject };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipient?.key, recipient?.childIds.join(), childIds.join(), JSON.stringify(settlingLines), off.join(), includeFees, data]);

  const toggleChild = (id: string, on: boolean) => setChildIds((ids) => (on ? [...ids, id] : ids.filter((x) => x !== id)));
  const save = () =>
    start(async () => {
      setError(null);
      const res = await saveWelcomeDraft({ familyId: data.family.id, id: editing?.id ?? null, childIds, recipientKeys: recipients.map((r) => r.key), sectionsOff: off, settling: settlingLines, includeFees, version: editing?.version ?? null });
      if (!res.ok) { setError(res.error); return; }
      setSaved("Saved as a draft. Nothing has been sent.");
      router.replace(`/children/welcome?email=${res.id}`);
      router.refresh();
    });

  const others = data.emails.filter((e) => e.step === "enrolment_confirmed" && e.id !== editing?.id);

  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]" data-welcome-prepare>
      <div className="flex flex-col gap-4">
        {others.length > 0 && (
          <div className={cn(box, "text-sm")} data-welcome-others>
            <p className="font-medium text-charcoal">Welcome emails already started for this family</p>
            <ul className="mt-1 flex flex-col gap-1">
              {others.map((e) => (
                <li key={e.id}>
                  <Link href={`/children/welcome?email=${e.id}`} className="text-lilac-700 hover:underline">{listNames(e.childIds.map((id) => data.details[id]?.name ?? "A child"))}</Link>
                  <span className="text-charcoal/70"> · {e.status === "draft" ? "Draft" : e.status[0].toUpperCase() + e.status.slice(1)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <section className={box} data-welcome-children>
          <h2 className="text-sm font-semibold text-charcoal">Children</h2>
          <p className="text-xs text-charcoal/70">{data.family.name}&apos;s family account. One email covers every child ticked.</p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {data.children.map((c) => {
              const note = childNote(c, data.today);
              const disabled = Boolean(c.welcome && c.welcome.id !== editing?.id);
              return (
                <li key={c.id}>
                  <label className={cn("flex items-start gap-2 text-sm", disabled && "opacity-60")}>
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-600" checked={childIds.includes(c.id)} disabled={disabled} onChange={(e) => toggleChild(c.id, e.target.checked)} data-welcome-child={c.id} />
                    <span>
                      <span className="font-medium text-charcoal">{firstName(c.fullName, c.preferredName)}</span>
                      <span className="text-charcoal/70"> · {c.startDate ? `starts ${shortDate(c.startDate)}` : "no start date"}</span>
                      {note && <span className="block text-xs text-charcoal/60">{note}</span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>

        <section className={box} data-welcome-recipients>
          <h2 className="text-sm font-semibold text-charcoal">Who it goes to</h2>
          <p className="text-xs text-charcoal/70">Each person gets their own copy with only their children. Fees go to the bill payer only.</p>
          {options.length === 0 && <p className="mt-2 text-sm text-charcoal/70">No parent, guardian or bill payer with an email address.</p>}
          <ul className="mt-2 flex flex-col gap-1.5">
            {options.map((o) => (
              <li key={o.key}>
                <label className={cn("flex items-start gap-2 text-sm", o.blocked && "opacity-60")}>
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-600" checked={!o.blocked && recipientOn(o.key, o.suggested)} disabled={Boolean(o.blocked)} onChange={(e) => setPicked({ ...picked, [o.key]: e.target.checked })} data-welcome-recipient={o.key} />
                  <span>
                    <span className="font-medium text-charcoal">{o.name}</span>
                    <span className="text-charcoal/70"> · {o.email}</span>
                    <span className="block text-xs text-charcoal/60">
                      {o.blocked ? o.blocked : `${o.billing ? "Bill payer · " : ""}About ${listNames(o.childIds.map((id) => data.details[id]?.name ?? ""))}`}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </section>

        <section className={box} data-welcome-sections>
          <h2 className="text-sm font-semibold text-charcoal">What&apos;s included</h2>
          <label className="mt-2 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-600" checked={includeFees} onChange={(e) => setIncludeFees(e.target.checked)} data-welcome-fees-toggle />
            <span>Fee figures for the bill payer<span className="block text-xs text-charcoal/60">Off: nobody gets fee figures in this email.</span></span>
          </label>
          <ul className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2 xl:grid-cols-1">
            {sections.map((s) => (
              <li key={s.id}>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="h-4 w-4 accent-lilac-600" checked={!off.includes(s.id)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== s.id) : [...off, s.id])} data-welcome-section={s.id} />
                  {s.label}
                </label>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-charcoal/60">Wording and layout are edited in the &quot;Welcome to Beach Kids (design)&quot; template.</p>
        </section>

        {chosen.length > 0 && (
          <section className={box} data-welcome-settling>
            <h2 className="text-sm font-semibold text-charcoal">Settling visits</h2>
            <p className="text-xs text-charcoal/70">One visit per line, for example &quot;Tuesday 27 January, 9:30am to 11am&quot;. Leave empty if none are booked.</p>
            {chosen.map((c) => (
              <label key={c.id} className="mt-2 flex flex-col gap-1">
                <span className="text-xs font-medium text-charcoal/80">{c.name}</span>
                <textarea className="w-full rounded-xl border border-charcoal/15 px-3 py-2 text-sm" rows={2} value={settling[c.id] ?? ""} onChange={(e) => setSettling({ ...settling, [c.id]: e.target.value })} data-welcome-settling-child={c.id} />
              </label>
            ))}
          </section>
        )}

        <section className={box} data-welcome-check>
          {problems.length ? (
            <div className="text-sm" data-welcome-problems>
              <p className="font-medium text-charcoal">To fix before it can be approved:</p>
              <ul className="mt-1 list-disc pl-5 text-charcoal/85">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
            </div>
          ) : (
            <p className="text-sm text-charcoal" data-welcome-ready>Everything needed is filled in. Approving and sending come next (not built yet).</p>
          )}
          {error && <p role="alert" className="mt-2 text-sm text-charcoal" data-welcome-error>{error}</p>}
          {saved && <p role="status" className="mt-2 text-sm text-charcoal" data-welcome-saved>{saved}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn-primary min-h-[44px]" disabled={pending || !childIds.length || !recipients.length} onClick={save} data-welcome-save>{pending ? "Saving…" : editing ? "Save draft" : "Save as draft"}</button>
            {editing && !cancelling && <button type="button" className="btn-ghost min-h-[44px]" onClick={() => setCancelling(true)} data-welcome-cancel>Cancel this email</button>}
          </div>
          {editing && cancelling && (
            <div className="mt-3 flex flex-col gap-2 text-sm" data-welcome-cancel-form>
              <p>It&apos;s kept with your reason, and the children can go in a new welcome email.</p>
              <input className="rounded-xl border border-charcoal/15 px-3 py-2" placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} data-welcome-cancel-reason />
              <div className="flex gap-2">
                <button type="button" className="btn-primary min-h-[40px]" disabled={pending} data-welcome-cancel-go
                  onClick={() => start(async () => { const r = await cancelWelcome({ id: editing.id, reason }); if (r.ok) { router.replace(`/children/welcome?family=${data.family.id}`); router.refresh(); } else setError(r.error); })}>Cancel email</button>
                <button type="button" className="btn-ghost min-h-[40px]" onClick={() => setCancelling(false)}>Keep it</button>
              </div>
            </div>
          )}
        </section>
      </div>

      <section className={cn(box, "flex flex-col gap-3")} data-welcome-preview>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-charcoal">Preview{html ? `: ${html.subject}` : ""}</h2>
          <div className="flex flex-wrap items-center gap-2">
            {recipients.length > 1 && (
              <select className="rounded-xl border border-charcoal/15 px-2 py-1.5 text-sm" value={recipient?.key ?? ""} onChange={(e) => setPreviewKey(e.target.value)} data-welcome-preview-as>
                {recipients.map((r) => <option key={r.key} value={r.key}>As {r.name}</option>)}
              </select>
            )}
            <div className="flex rounded-xl border border-charcoal/15 p-0.5 text-sm">
              {(["desktop", "phone"] as const).map((v) => (
                <button key={v} type="button" className={cn("rounded-lg px-3 py-1", view === v ? "bg-charcoal text-white" : "text-charcoal")} onClick={() => setView(v)} data-welcome-view={v}>{v === "desktop" ? "Desktop" : "Phone"}</button>
              ))}
            </div>
          </div>
        </div>
        {html ? (
          <iframe title="Welcome email preview" srcDoc={html.html} className={cn("mx-auto h-[72rem] rounded-xl border border-charcoal/10 bg-white", view === "phone" ? "w-[390px]" : "w-full")} data-welcome-iframe />
        ) : (
          <p className="text-sm text-charcoal/70">Choose a child and a recipient to see the email.</p>
        )}
        <p className="text-xs text-charcoal/60">Photos in this preview are short-lived links. Nothing is sent from this page.</p>
      </section>
    </div>
  );
}
