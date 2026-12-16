"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Panel } from "@/components/ui/panel";
import { StatusPill } from "@/components/ui/status-pill";
import { fmtDate, fmtDateTime } from "@/lib/finance-format";
import { cn } from "@/lib/utils";
import { VERIFIED_HOW, needsRecordChange, problemLabel, verifiedLabel } from "@/lib/family/links";
import { archiveChildProfile, inviteFamily, linkFamilyContact, setFamilyAccount, setFamilyApp, setFamilyLinkState } from "@/lib/actions/families";
import type { FamiliesData, FamilyChildView, FamilyLinkView } from "@/lib/data/families";

type Ready = Extract<FamiliesData, { state: "ready" }>;
type Run = (fn: () => Promise<{ ok: boolean; error?: string; message?: string; link?: string }>, after?: (r: any) => void) => void;

const EVENT_LABEL: Record<string, string> = {
  linked: "Linked",
  invited: "Invited",
  invitation_revoked: "Invitation withdrawn",
  accepted: "Invitation accepted",
  paused: "Link paused",
  resumed: "Link resumed",
  ended: "Link ended",
  child_archived: "Child's profile archived",
  account_paused: "Login paused",
  account_resumed: "Login resumed",
  app_on: "Family app switched on",
  app_off: "Family app switched off",
  notice_seen: "Privacy notice read",
};

function LinkTone({ l }: { l: FamilyLinkView }) {
  if (!l.problem) return <StatusPill tone="ready">Working</StatusPill>;
  if (l.problem === "invited") return <StatusPill tone="neutral">{l.invitation?.open ? "Invited" : "Not invited yet"}</StatusPill>;
  return <StatusPill tone={needsRecordChange(l.problem) ? "action" : "attention"}>{problemLabel(l.problem)}</StatusPill>;
}

function ReasonAction({ label, confirm, run, act, danger }: { label: string; confirm: string; run: Run; act: (reason: string) => Promise<any>; danger?: boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) {
    return (
      <button type="button" className={cn("btn-ghost px-2 py-1 text-xs", danger && "text-status-action")} onClick={() => setOpen(true)} data-action={label}>
        {label}
      </button>
    );
  }
  return (
    <span className="flex w-full flex-wrap items-end gap-2">
      <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-xs">
        <span className="label">Why (kept in the history)</span>
        <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} data-reason-input />
      </label>
      <button type="button" className={danger ? "btn-primary" : "btn-secondary"} disabled={!reason.trim()} onClick={() => run(() => act(reason), () => setOpen(false))} data-confirm-action>
        {confirm}
      </button>
      <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(false)}>
        Cancel
      </button>
    </span>
  );
}

function LinkRow({ l, appEnabled, run }: { l: FamilyLinkView; appEnabled: boolean; run: Run }) {
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-charcoal/10 px-3 py-2.5 text-sm" data-link={l.contactName} data-problem={l.problem ?? "ok"}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-charcoal">{l.contactName}</span>
        <span className="text-xs text-charcoal/60">{l.relationship === "guardian" ? "Parent/guardian" : `Caregiver, asked for by ${l.requestedByName ?? "a guardian"}`}</span>
        <LinkTone l={l} />
      </div>
      <p className="text-xs text-charcoal/70">
        {l.email} · checked by {verifiedLabel(l.verifiedHow).toLowerCase()}
        {l.verifiedNote ? ` (${l.verifiedNote})` : ""}, {l.verifiedByName ?? "an admin"}, {fmtDate(l.verifiedAt.slice(0, 10))}
        {l.invitation ? ` · invitation ${l.invitation.sentHow === "email" ? "emailed" : "link made"} ${fmtDate(l.invitation.createdAt.slice(0, 10))}${l.invitation.open ? `, open until ${fmtDate(l.invitation.expiresAt.slice(0, 10))}` : ""}` : ""}
        {l.stateReason ? ` · ${l.stateReason}` : ""}
      </p>
      {copied && (
        <p className="break-all rounded-lg bg-charcoal/[0.04] px-2 py-1.5 text-xs" data-invite-link>
          {copied}
        </p>
      )}
      <div className="flex flex-wrap gap-1">
        {l.problem === "invited" && l.state === "invited" && (
          appEnabled ? (
            <>
              <button type="button" className="btn-secondary px-3 py-1 text-xs" onClick={() => run(() => inviteFamily({ linkId: l.id, how: "email" }), (r) => r.link && setCopied(r.link))} data-invite-email>
                {l.invitation ? "Email a new invitation" : "Email the invitation"}
              </button>
              <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => run(() => inviteFamily({ linkId: l.id, how: "copy" }), (r) => setCopied(r.link ?? null))} data-invite-copy>
                Make a link to send yourself
              </button>
            </>
          ) : (
            <span className="text-xs text-charcoal/60">Invitations can be sent once the family app is switched on.</span>
          )
        )}
        {l.state !== "paused" ? (
          <ReasonAction label="Pause" confirm="Pause the link" run={run} act={(reason) => setFamilyLinkState({ linkId: l.id, state: "paused", reason })} />
        ) : (
          <ReasonAction label="Resume" confirm="Resume the link" run={run} act={(reason) => setFamilyLinkState({ linkId: l.id, state: "active", reason })} />
        )}
        <ReasonAction label="End link" confirm="End the link" danger run={run} act={(reason) => setFamilyLinkState({ linkId: l.id, state: "ended", reason })} />
      </div>
    </li>
  );
}

function LinkForm({ child, run }: { child: FamilyChildView; run: Run }) {
  const linked = new Set(child.links.map((l) => l.contactId));
  const options = child.contacts.filter((c) => !linked.has(c.id));
  const guardians = child.contacts.filter((c) => c.guardian);
  const [contactId, setContactId] = useState("");
  const [relationship, setRelationship] = useState<"guardian" | "caregiver">("guardian");
  const [requestedBy, setRequestedBy] = useState("");
  const [how, setHow] = useState("enrolment_form");
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const c = options.find((x) => x.id === contactId);
  if (child.status !== "active") return <p className="text-xs text-charcoal/60">This child has left, so no new links can be made.</p>;
  if (options.length === 0) return <p className="text-xs text-charcoal/60">Every contact on this child&apos;s record is already linked.</p>;
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-dashed border-charcoal/15 p-3 text-sm" data-link-form>
      <p className="font-medium text-charcoal">Link a contact</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="label">Contact on the child&apos;s record</span>
          <select
            className="input"
            value={contactId}
            onChange={(e) => {
              setContactId(e.target.value);
              const picked = options.find((x) => x.id === e.target.value);
              setRelationship(picked?.guardian ? "guardian" : "caregiver");
            }}
            data-link-contact
          >
            <option value="">Choose a contact</option>
            {options.map((o) => (
              <option key={o.id} value={o.id} disabled={!o.email || o.noAccess}>
                {o.name}
                {o.guardian ? " (parent/guardian)" : o.relationship ? ` (${o.relationship})` : ""}
                {!o.email ? " — no email" : o.noAccess ? " — no access" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Linked as</span>
          <select className="input" value={relationship} onChange={(e) => setRelationship(e.target.value as any)} data-link-relationship>
            <option value="guardian" disabled={!!c && !c.guardian}>
              Parent/guardian
            </option>
            <option value="caregiver">Caregiver (not a guardian)</option>
          </select>
        </label>
        {relationship === "caregiver" && (
          <label className="flex flex-col gap-1">
            <span className="label">Which parent/guardian asked for this?</span>
            <select className="input" value={requestedBy} onChange={(e) => setRequestedBy(e.target.value)} data-link-requested-by>
              <option value="">Choose</option>
              {guardians
                .filter((g) => g.id !== contactId)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className="label">How the relationship was checked</span>
          <select className="input" value={how} onChange={(e) => setHow(e.target.value)} data-link-how>
            {VERIFIED_HOW.map((v) => (
              <option key={v.key} value={v.key}>
                {v.label}
              </option>
            ))}
          </select>
          <span className="text-xs text-charcoal/60">{VERIFIED_HOW.find((v) => v.key === how)?.hint}</span>
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2">
          <span className="label">Note {how === "other" ? "" : "(optional)"}</span>
          <input className="input" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Enrolment form signed 3 Feb 2026" data-link-note />
        </label>
      </div>
      {c && <p className="text-xs text-charcoal/70">The invitation will only ever go to {c.email}, the email on the child&apos;s record.</p>}
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} data-link-confirm />
        <span>I&apos;ve checked this person&apos;s relationship to the child, and that no court order or restriction stops them seeing information about the child.</span>
      </label>
      <button
        type="button"
        className="btn-primary self-start"
        disabled={!contactId || !confirmed || (relationship === "caregiver" && !requestedBy) || (how === "other" && !note.trim())}
        onClick={() =>
          run(
            () => linkFamilyContact({ childId: child.id, contactId, relationship, verifiedHow: how, note, requestedBy: requestedBy || null, confirmed }),
            () => {
              setContactId("");
              setNote("");
              setConfirmed(false);
            }
          )
        }
        data-link-save
      >
        Link (nothing is sent)
      </button>
    </div>
  );
}

export function Families({ data }: { data: Ready }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [switchNote, setSwitchNote] = useState("");
  const run: Run = (fn, after) =>
    start(async () => {
      setError(null);
      setNotice(null);
      const r = await fn();
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setNotice(r.message ?? "Done.");
      after?.(r);
      router.refresh();
    });
  const shown = useMemo(() => data.children.filter((c) => !q.trim() || c.name.toLowerCase().includes(q.trim().toLowerCase()) || c.contacts.some((x) => x.name.toLowerCase().includes(q.trim().toLowerCase()))), [data.children, q]);

  return (
    <div className="flex flex-col gap-5" data-families aria-busy={pending}>
      {notice && (
        <p role="status" className="rounded-xl border border-status-ready/40 bg-status-readyBg px-3 py-2 text-sm text-charcoal">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal">
          {error}
        </p>
      )}

      <Panel title="Family app switch" description="While it's off, no family can sign in to anything and nobody can be invited. Links can still be prepared and checked. It's also the emergency stop." bodyClassName="px-5 pb-5">
        <div className="flex flex-wrap items-end gap-3" data-app-switch={data.appEnabled ? "on" : "off"}>
          <StatusPill tone={data.appEnabled ? "ready" : "neutral"}>{data.appEnabled ? "On" : "Off"}</StatusPill>
          <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-sm">
            <span className="label">Why (kept in the history)</span>
            <input className="input" value={switchNote} onChange={(e) => setSwitchNote(e.target.value)} placeholder={data.appEnabled ? "e.g. Pausing while we check something" : "e.g. Pilot with two staff families"} data-switch-note />
          </label>
          <button type="button" className={data.appEnabled ? "btn-secondary" : "btn-primary"} disabled={pending || !switchNote.trim()} onClick={() => run(() => setFamilyApp({ on: !data.appEnabled, note: switchNote }), () => setSwitchNote(""))} data-switch>
            {data.appEnabled ? "Switch off now" : "Switch on"}
          </button>
        </div>
      </Panel>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-family-counts>
        {[
          ["Links", data.counts.links],
          [data.appEnabled ? "Working" : "Ready (app is off)", data.counts.working],
          ["Waiting to be accepted", data.counts.waiting],
          ["Stopped, needing a look", data.counts.stopped],
        ].map(([label, n]) => (
          <div key={label as string} className="rounded-2xl border border-charcoal/10 bg-white px-4 py-3">
            <dt className="text-xs text-charcoal/70">{label}</dt>
            <dd className="text-xl font-semibold text-charcoal">{n}</dd>
          </div>
        ))}
      </dl>

      <Panel title="Children and their linked whānau" description="Links are made from the contacts on each child's record, by an admin. A name match, a fee payment or a parent's own request never links anyone." bodyClassName="px-5 pb-5">
        <label className="mb-3 flex flex-col gap-1 text-sm sm:max-w-xs">
          <span className="label">Find a child or contact</span>
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} data-family-search />
        </label>
        <ul className="flex flex-col gap-2">
          {shown.map((c) => (
            <li key={c.id}>
              <details className="rounded-xl border border-charcoal/10 bg-white" data-child={c.name}>
                <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-sm">
                  <span className="font-medium text-charcoal">{c.name}</span>
                  <span className="text-xs text-charcoal/60">{c.status === "active" ? c.roomName ?? "No room" : "Has left"}</span>
                  <span className="ml-auto text-xs text-charcoal/70">
                    {c.links.length ? `${c.links.length} linked` : "None linked"}
                    {c.links.some((l) => l.problem && l.problem !== "invited") ? " · needs a look" : ""}
                  </span>
                </summary>
                <div className="flex flex-col gap-3 border-t border-charcoal/10 px-4 py-3">
                  {c.links.length > 0 && (
                    <ul className="flex flex-col gap-2">
                      {c.links.map((l) => (
                        <LinkRow key={l.id} l={l} appEnabled={data.appEnabled} run={run} />
                      ))}
                    </ul>
                  )}
                  <LinkForm child={c} run={run} />
                  {c.status !== "active" && (
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="text-charcoal/70">Archiving this profile ends every family link to {c.name}. Their records are kept.</span>
                      <ReasonAction label="Archive profile" confirm="Archive and end links" danger run={run} act={(reason) => archiveChildProfile({ childId: c.id, reason })} />
                    </div>
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="Family logins" description="Made when a family accepts an invitation. Never listed in Users & access, and they can't open any staff page." bodyClassName="px-5 pb-5">
        {data.accounts.length === 0 ? (
          <p className="text-sm text-charcoal/70" data-no-family-logins>
            No family logins yet.
          </p>
        ) : (
          <ul className="flex flex-col gap-2" data-family-logins>
            {data.accounts.map((a) => (
              <li key={a.id} className="flex flex-col gap-1.5 rounded-xl border border-charcoal/10 px-3 py-2.5 text-sm" data-family-login={a.email}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-charcoal">{a.email}</span>
                  <StatusPill tone={a.active ? "ready" : "action"}>{a.active ? "Signed-in allowed" : "Paused"}</StatusPill>
                  <span className="text-xs text-charcoal/70">
                    {a.children.length ? `Linked to ${a.children.join(", ")}` : "No current links"}
                    {data.hasServiceKey ? ` · last signed in ${a.lastSignIn ? fmtDateTime(a.lastSignIn) : "never"}` : ""}
                  </span>
                </div>
                <div>
                  {a.active ? (
                    <ReasonAction label="Pause login" confirm="Pause the login" danger run={run} act={(reason) => setFamilyAccount({ profileId: a.id, paused: true, reason })} />
                  ) : (
                    <ReasonAction label="Resume login" confirm="Resume the login" run={run} act={(reason) => setFamilyAccount({ profileId: a.id, paused: false, reason })} />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="History" description="Every family access change, newest first." bodyClassName="px-5 pb-5">
        {data.events.length === 0 ? (
          <p className="text-sm text-charcoal/70">Nothing yet.</p>
        ) : (
          <ol className="flex flex-col gap-1 text-sm" data-family-history>
            {data.events.map((e, n) => (
              <li key={n}>
                <span className="font-medium text-charcoal">{EVENT_LABEL[e.action] ?? e.action}</span>
                {e.childName ? ` · ${e.childName}` : ""}
                {e.note ? ` — ${e.note}` : ""}
                <span className="text-charcoal/60">
                  {" "}
                  · {e.actorName ?? "the family"}, {fmtDateTime(e.at)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
}
