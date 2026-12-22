"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { ContributionForm } from "./contribution-form";
import type { IeMine, IePerson, IeRoom } from "@/lib/evaluation/types";
import { ieDate, ieDateTime, sourceLabel } from "@/lib/evaluation/constants";
import { ieCorrectContribution, ieWithdrawContribution } from "@/lib/actions/evaluation";

export type FormContext = {
  evaluationId: string;
  question: string;
  rooms: IeRoom[];
  today: string;
  viewerId: string;
  defaultRoomId: string | null;
  audience: IePerson[];
  colleagues: Array<{ staffId: string; name: string }>;
};

/** A button that opens the contribution form, and returns to the same place. */
export function ContributeButton({
  ctx,
  label,
  variant = "primary",
  draft,
  followUpOf,
  source,
  autoOpen,
  className,
  testId,
}: {
  ctx: FormContext;
  label: string;
  variant?: "primary" | "secondary" | "link";
  draft?: IeMine | null;
  followUpOf?: string | null;
  source?: string | null;
  autoOpen?: boolean;
  className?: string;
  testId?: string;
}) {
  const [open, setOpen] = React.useState(!!autoOpen);
  const btn = React.useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    setTimeout(() => btn.current?.focus(), 0);
  };
  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => setOpen(true)}
        className={cn(variant === "primary" ? "btn-primary min-h-[44px]" : variant === "secondary" ? "btn-secondary min-h-[44px]" : "inline-flex min-h-[40px] items-center text-sm font-medium text-lilac-700 underline-offset-4 hover:underline", className)}
        data-ie-open={testId ?? (draft ? "draft" : followUpOf ? "follow-up" : source ?? "add")}
      >
        {label}
      </button>
      {open && <ContributionForm {...ctx} draft={draft} followUpOf={followUpOf} source={source} onClose={close} />}
    </>
  );
}

/** The author's own examples: drafts to continue, shared ones to correct,
 * follow up or withdraw. Only the author ever sees this list. */
export function MyEntries({ ctx, mine }: { ctx: FormContext; mine: IeMine[] }) {
  const roomName = (id: string | null) => ctx.rooms.find((r) => r.id === id)?.name ?? "No room";
  if (!mine.length) return <p className="rounded-xl border border-dashed border-charcoal/15 px-4 py-5 text-sm text-charcoal/70">You haven&apos;t added any examples yet. A brief note is enough.</p>;
  return (
    <ul className="flex flex-col gap-3" data-ie-mine>
      {mine.map((m) => (
        <li key={m.id} className="rounded-2xl border border-charcoal/10 bg-white p-4" data-ie-mine-item={m.id} data-status={m.status}>
          <div className="flex flex-wrap items-center gap-2 text-xs text-charcoal/70">
            <span className={cn("rounded-full px-2.5 py-0.5 font-semibold", m.status === "draft" ? "bg-charcoal/[0.06] text-charcoal" : m.status === "shared" ? "bg-status-readyBg text-[#2F6B4A]" : "bg-status-actionBg text-charcoal")}>
              {m.status === "draft" ? "Private draft" : m.status === "shared" ? "Shared" : "Withdrawn"}
            </span>
            <span>{ieDate(m.event_date)}</span>
            <span>· {roomName(m.room_id)}</span>
            <span>· {sourceLabel(m.source)}</span>
            {m.phase === "follow_up" && <span>· Follow-up</span>}
          </div>
          <p className="mt-2 whitespace-pre-line text-sm text-charcoal">{m.noticed || <span className="text-charcoal/60">Nothing written yet.</span>}</p>
          {m.next_text && <p className="mt-1 whitespace-pre-line text-sm text-charcoal/80"><span className="font-medium">Next:</span> {m.next_text}</p>}
          {m.creditedName && <p className="mt-1 text-xs text-charcoal/70">From {m.creditedName}, entered by you{m.credit_confirmed ? ", read back and agreed" : ""}.</p>}
          {m.status === "shared" && (
            <p className="mt-1 text-xs text-charcoal/70">
              Shared {ieDateTime(m.submitted_at)} with {m.sharedWith.join(", ")}.
              {m.versions.filter((v) => v.correctionNote).map((v) => ` Corrected ${ieDateTime(v.savedAt)}: ${v.correctionNote}.`).join("")}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-x-4">
            {m.status === "draft" && <ContributeButton ctx={ctx} label="Continue draft" variant="link" draft={m} />}
            {m.status === "shared" && <ContributeButton ctx={ctx} label="Add a follow-up" variant="link" followUpOf={m.id} />}
            {m.status === "shared" && <Correct m={m} ctx={ctx} />}
            {m.status !== "withdrawn" && <Withdraw id={m.id} shared={m.status === "shared"} />}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Correct({ m }: { m: IeMine; ctx: FormContext }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [noticed, setNoticed] = React.useState(m.noticed);
  const [next, setNext] = React.useState(m.next_text ?? "");
  const [note, setNote] = React.useState("");
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  if (!open)
    return (
      <button type="button" className="inline-flex min-h-[40px] items-center text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setOpen(true)} data-ie-correct>
        Correct it
      </button>
    );
  return (
    <div className="mt-2 flex w-full flex-col gap-2 rounded-xl bg-[#FAF8F5] p-3" data-ie-correct-form>
      <label className="text-sm font-medium" htmlFor={`c-n-${m.id}`}>What did you notice?</label>
      <textarea id={`c-n-${m.id}`} className="input min-h-[80px]" value={noticed} onChange={(e) => setNoticed(e.target.value)} />
      <label className="text-sm font-medium" htmlFor={`c-x-${m.id}`}>What happened next?</label>
      <textarea id={`c-x-${m.id}`} className="input min-h-[60px]" value={next} onChange={(e) => setNext(e.target.value)} />
      <label className="text-sm font-medium" htmlFor={`c-r-${m.id}`}>What you corrected</label>
      <input id={`c-r-${m.id}`} className="input" value={note} onChange={(e) => setNote(e.target.value)} data-ie-correct-note />
      <p className="text-xs text-charcoal/70">The earlier version is kept, dated. The leads see the corrected one.</p>
      {err && <p role="alert" className="text-sm font-medium text-status-action">{err}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={busy}
          data-ie-correct-save
          onClick={async () => {
            setBusy(true);
            const r = await ieCorrectContribution(m.id, m.version, { noticed, nextText: next, correctionNote: note, roomId: m.room_id, eventDate: m.event_date, source: m.source });
            setBusy(false);
            if (!r.ok) return setErr(r.error);
            setOpen(false);
            router.refresh();
          }}
        >
          Save correction
        </button>
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

function Withdraw({ id, shared }: { id: string; shared: boolean }) {
  const router = useRouter();
  const [ask, setAsk] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  if (!ask)
    return (
      <button type="button" className="inline-flex min-h-[40px] items-center text-sm font-medium text-charcoal/75 underline-offset-4 hover:underline" onClick={() => setAsk(true)} data-ie-withdraw>
        {shared ? "Withdraw" : "Discard draft"}
      </button>
    );
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm" data-ie-withdraw-confirm>
      {shared ? "The leads will no longer see it, and any excerpt drawn from it stops being used." : "Discard this draft?"}
      <button
        type="button"
        className="btn-secondary"
        onClick={async () => {
          const r = await ieWithdrawContribution(id);
          if (!r.ok) return setErr(r.error);
          router.refresh();
        }}
        data-ie-withdraw-go
      >
        {shared ? "Withdraw it" : "Discard"}
      </button>
      <button type="button" className="btn-ghost" onClick={() => setAsk(false)}>Keep it</button>
      {err && <span role="alert" className="text-status-action">{err}</span>}
    </span>
  );
}
