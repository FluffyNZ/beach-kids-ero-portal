"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { recordPermission, savePurposeWording, type PermissionInput } from "@/lib/actions/child-records";
import { PERMISSION_STATE_LABEL, nextDecisions, type ContactRow, type PermissionDecision, type PermissionState } from "@/lib/children/records";
import type { PermissionView } from "@/lib/data/child-records";
import { Field, Notice, RecordSection, fmtDate } from "./shared";
import { cn } from "@/lib/utils";

const TONE: Record<PermissionState, string> = {
  not_recorded: "bg-charcoal/[0.06] text-charcoal",
  granted: "bg-status-readyBg text-charcoal",
  declined: "bg-status-actionBg text-charcoal",
  withdrawn: "bg-status-attentionBg text-charcoal",
};

export function PermissionPill({ state }: { state: PermissionState }) {
  return <span className={cn("inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold", TONE[state])}>{PERMISSION_STATE_LABEL[state]}</span>;
}

function DecisionForm({
  childId,
  view,
  contacts,
  today,
  onDone,
}: {
  childId: string;
  view: PermissionView;
  contacts: ContactRow[];
  today: string;
  onDone: (msg: string) => void;
}) {
  const options = nextDecisions(view.state);
  const guardians = contacts.filter((c) => c.is_parent_guardian && !c.forbidden_access);
  const [f, setF] = useState<PermissionInput>({ purpose: view.purpose.key, decision: options[0], given_by: guardians[0]?.full_name ?? "", given_by_contact_id: guardians[0]?.id ?? null, decided_on: today, evidence_reference: "", notes: "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const id = `perm-${view.purpose.key}`;
  return (
    <form
      className="mt-2 flex flex-col gap-3 rounded-xl border border-lilac-200 bg-lilac-50/40 p-3"
      data-permission-form={view.purpose.key}
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const res = await recordPermission(childId, f);
          if (!res.ok) return setError(res.error);
          onDone(`${view.purpose.label}: ${PERMISSION_STATE_LABEL[f.decision]}.`);
        });
      }}
    >
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <legend className="label">Decision</legend>
        {options.map((d) => (
          <label key={d} className="flex items-center gap-1.5">
            <input type="radio" name={`${id}-decision`} value={d} checked={f.decision === d} onChange={() => setF({ ...f, decision: d as PermissionDecision })} />
            {PERMISSION_STATE_LABEL[d]}
          </label>
        ))}
      </fieldset>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Decision given by" htmlFor={`${id}-by`} hint="The parent or guardian who decided.">
          <input
            id={`${id}-by`}
            name="given_by"
            className="input"
            list={`${id}-people`}
            value={f.given_by}
            onChange={(e) => {
              const c = contacts.find((x) => x.full_name === e.target.value);
              setF({ ...f, given_by: e.target.value, given_by_contact_id: c?.id ?? null });
            }}
          />
          <datalist id={`${id}-people`}>
            {contacts.filter((c) => !c.forbidden_access).map((c) => (
              <option key={c.id} value={c.full_name} />
            ))}
          </datalist>
        </Field>
        <Field label="Date of the decision" htmlFor={`${id}-date`}>
          <input id={`${id}-date`} name="decided_on" type="date" max={today} className="input" value={f.decided_on} onChange={(e) => setF({ ...f, decided_on: e.target.value })} />
        </Field>
        <Field label="Evidence" htmlFor={`${id}-evidence`} hint="e.g. “Signed enrolment form, p.3 — office file” or “Email from Mum, 9 Dec”." className="sm:col-span-2">
          <input id={`${id}-evidence`} name="evidence_reference" className="input" required value={f.evidence_reference} onChange={(e) => setF({ ...f, evidence_reference: e.target.value })} />
        </Field>
        <Field label="Notes (optional)" htmlFor={`${id}-notes`} className="sm:col-span-2">
          <input id={`${id}-notes`} name="notes" className="input" value={f.notes ?? ""} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={pending || !f.given_by.trim() || !f.evidence_reference.trim()} data-save="permission">
          {pending ? "Saving…" : `Record ${PERMISSION_STATE_LABEL[f.decision].toLowerCase()}`}
        </button>
      </div>
    </form>
  );
}

function WordingEditor({ view, onDone }: { view: PermissionView; onDone: (msg: string) => void }) {
  const [w, setW] = useState(view.purpose.enrolment_wording);
  const [who, setWho] = useState(view.purpose.who_sees ?? "");
  const [confirmed, setConfirmed] = useState(view.purpose.wording_confirmed);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="mt-2 flex flex-col gap-2 rounded-xl bg-canvas p-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await savePurposeWording(view.purpose.key, { enrolment_wording: w, who_sees: who || null, confirmed });
          if (!res.ok) return setError(res.error);
          onDone(`Wording for “${view.purpose.label}” saved for every child.`);
        });
      }}
    >
      <Field label="Wording on Beach Kids' enrolment form" htmlFor={`w-${view.purpose.key}`}>
        <textarea id={`w-${view.purpose.key}`} rows={3} className="input" value={w} onChange={(e) => setW(e.target.value)} />
      </Field>
      {view.purpose.is_image_use && (
        <Field label="Who will see the images" htmlFor={`who-${view.purpose.key}`}>
          <input id={`who-${view.purpose.key}`} className="input" value={who} onChange={(e) => setWho(e.target.value)} />
        </Field>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        This matches the enrolment form exactly
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <button type="submit" className="btn-secondary self-end" disabled={pending}>
        Save wording
      </button>
    </form>
  );
}

/** Section 5 — permissions, one decision per purpose, with history. */
export function PermissionsSection({ childId, permissions, contacts, isAdmin, today }: { childId: string; permissions: PermissionView[]; contacts: ContactRow[]; isAdmin: boolean; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [wording, setWording] = useState<string | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const unconfirmed = permissions.filter((p) => !p.purpose.wording_confirmed).length;
  const done = (msg: string) => {
    setOpen(null);
    setWording(null);
    setNotice(msg);
    router.refresh();
  };

  return (
    <RecordSection
      id="permissions"
      title="5. Permissions"
      description="Each permission is its own decision. Only a current “Granted” for that exact purpose counts — one never covers another."
    >
      <div className="flex flex-col gap-3">
        {unconfirmed > 0 && (
          <Notice tone="attention">
            {unconfirmed === permissions.length ? "The wording below is a placeholder" : `${unconfirmed} wordings are placeholders`} — it needs replacing with the exact wording on Beach Kids&apos; enrolment form.{isAdmin ? " Use “Edit wording” on each one." : " An admin can update it."}
          </Notice>
        )}
        <ul className="flex flex-col divide-y divide-charcoal/10 rounded-xl border border-charcoal/10" aria-label="Permissions">
          {permissions.map((p) => (
            <li key={p.purpose.key} className="px-3 py-3 sm:px-4" data-permission={p.purpose.key} data-state={p.state}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-charcoal">{p.purpose.label}</p>
                  <p className="mt-0.5 text-sm text-charcoal/80">“{p.purpose.enrolment_wording}”</p>
                  {p.purpose.who_sees && (
                    <p className="mt-1 text-xs text-charcoal/70">
                      <span className="font-medium">Who will see these images:</span> {p.purpose.who_sees}
                    </p>
                  )}
                  {p.purpose.staff_guidance && <p className="mt-1 text-xs font-medium text-charcoal">{p.purpose.staff_guidance}</p>}
                  {p.current && (
                    <p className="mt-1 text-xs text-charcoal/70">
                      {PERMISSION_STATE_LABEL[p.state]} by {p.current.given_by} on {fmtDate(p.current.decided_on)} · Evidence: {p.current.evidence_reference}
                    </p>
                  )}
                </div>
                <PermissionPill state={p.state} />
              </div>
              <div className="mt-2 flex flex-wrap gap-3 text-sm">
                <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setOpen(open === p.purpose.key ? null : p.purpose.key)} data-record={p.purpose.key}>
                  {p.state === "granted" ? "Record a change (e.g. withdrawn)" : "Record a decision"}
                </button>
                {p.history.length > 0 && (
                  <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setHistory(history === p.purpose.key ? null : p.purpose.key)}>
                    History ({p.history.length})
                  </button>
                )}
                {isAdmin && (
                  <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setWording(wording === p.purpose.key ? null : p.purpose.key)}>
                    Edit wording
                  </button>
                )}
              </div>
              {open === p.purpose.key && <DecisionForm childId={childId} view={p} contacts={contacts} today={today} onDone={done} />}
              {wording === p.purpose.key && <WordingEditor view={p} onDone={done} />}
              {history === p.purpose.key && (
                <ol className="mt-2 flex flex-col gap-1 rounded-xl bg-canvas p-3 text-xs text-charcoal" data-history={p.purpose.key}>
                  {p.history.map((e) => (
                    <li key={e.id}>
                      <span className="font-semibold">{PERMISSION_STATE_LABEL[e.decision]}</span> — by {e.given_by} on {fmtDate(e.decided_on)} · Evidence: {e.evidence_reference}
                      {e.notes && <> · {e.notes}</>}
                      <span className="text-charcoal/60"> · entered by {e.entered_by_name ?? "unknown"} {new Date(e.entered_at).toLocaleString("en-NZ", { timeZone: "Pacific/Auckland", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
                    </li>
                  ))}
                </ol>
              )}
            </li>
          ))}
        </ul>
        {notice && <Notice tone="ok">{notice}</Notice>}
      </div>
    </RecordSection>
  );
}
