"use client";

import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { HUI_NOTE_FIELDS, KORERO_GUIDE, ieDate, ieDateTime, ieTime, sourceLabel } from "@/lib/evaluation/constants";
import type { IeExcerpt, IeFinding, IeKorero, IeResponse, IeRoom } from "@/lib/evaluation/types";
import { ieRespond, ieSaveFinding, ieSaveKorero } from "@/lib/actions/evaluation";
import { Messages, TA, TI, newKey, panel, useRun } from "./ui";

type Props = {
  evaluationId: string;
  isLead: boolean;
  isMgmt: boolean;
  canRespond: boolean;
  korero: IeKorero[];
  excerpts: IeExcerpt[];
  rooms: IeRoom[];
  responses: IeResponse[];
  findings: IeFinding[];
  openNew?: boolean;
  printHref?: string | null;
};

export function KoreroTab(p: Props) {
  const plan = p.isLead || p.isMgmt;
  const [editing, setEditing] = React.useState<string | "new" | null>(p.openNew && plan ? "new" : null);
  const upcoming = p.korero.filter((k) => k.status !== "cancelled");
  return (
    <div className="flex flex-col gap-5">
      {plan && editing === null && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary min-h-[44px]" onClick={() => setEditing("new")} data-ie-korero-new>Prepare kōrero</button>
          {p.printHref && <Link className="btn-secondary min-h-[44px]" href={p.printHref} data-ie-sheet-link>Print discussion sheet</Link>}
        </div>
      )}
      {plan && editing !== null && <Builder {...p} k={editing === "new" ? null : p.korero.find((k) => k.id === editing) ?? null} onDone={() => setEditing(null)} />}

      {upcoming.length === 0 && editing === null && (
        <p className="rounded-xl border border-dashed border-charcoal/15 px-4 py-5 text-sm text-charcoal/70">{plan ? "No team kōrero planned yet." : "No discussion guide has been shared yet."}</p>
      )}
      {upcoming.map((k) => (
        <Guide key={k.id} {...p} k={k} onEdit={plan ? () => setEditing(k.id) : undefined} />
      ))}

      <Findings {...p} />
    </div>
  );
}

function Builder(p: Props & { k: IeKorero | null; onDone: () => void }) {
  const k = p.k;
  const [picked, setPicked] = React.useState<string[]>(k?.excerptIds ?? []);
  const [question, setQuestion] = React.useState(k?.question ?? "");
  const [date, setDate] = React.useState(k?.meetDate ?? "");
  const [time, setTime] = React.useState(k?.meetTime?.slice(0, 5) ?? "");
  const [mins, setMins] = React.useState(String(k?.durationMin ?? 15));
  const [publish, setPublish] = React.useState(k?.guidePublished ?? false);
  const [key] = React.useState(newKey);
  const { busy, error, done, run } = useRun();
  const toggle = (id: string) => setPicked((x) => (x.includes(id) ? x.filter((y) => y !== id) : x.length >= 2 ? [x[1], id] : [...x, id]));
  const roomName = (id: string | null) => p.rooms.find((r) => r.id === id)?.name ?? "No room";
  return (
    <section className={cn(panel, "flex flex-col gap-4")} aria-labelledby="ie-builder-title" data-ie-builder>
      <h2 id="ie-builder-title" className="text-lg font-semibold">{k ? "Edit kōrero" : "Prepare kōrero"}</h2>
      <div>
        <p className="text-sm font-medium">Choose two contrasting examples <span className="font-normal text-charcoal/60">(fewer is fine)</span></p>
        <p className="text-xs text-charcoal/70">Only reviewed, de-identified excerpts can be used.</p>
        {p.excerpts.length === 0 ? (
          <p className="mt-2 text-sm text-charcoal/70">There are no reviewed excerpts yet. Prepare one from the Examples tab first, or plan the hui without examples.</p>
        ) : (
          <ul className="mt-2 grid gap-2 md:grid-cols-2">
            {p.excerpts.map((x) => (
              <li key={x.id}>
                <label className={cn("flex h-full cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm", picked.includes(x.id) ? "border-lilac-400 bg-lilac-100" : "border-charcoal/10 bg-white")}>
                  <input type="checkbox" className="mt-1 h-4 w-4" checked={picked.includes(x.id)} onChange={() => toggle(x.id)} data-ie-pick={x.id} />
                  <span>
                    <span className="block text-xs text-charcoal/70">{roomName(x.roomId)} · {sourceLabel(x.source)}</span>
                    {x.excerpt}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
      <TA id="k-q" label="One question we haven't answered yet" value={question} onChange={setQuestion} rows={2} maxLength={500} />
      <div className="grid gap-3 sm:grid-cols-3">
        <TI id="k-date" label="Date" type="date" value={date} onChange={setDate} optional />
        <TI id="k-time" label="Time" type="time" value={time} onChange={setTime} optional />
        <TI id="k-mins" label="Minutes" type="number" min={5} max={180} value={mins} onChange={setMins} />
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 h-4 w-4" checked={publish} onChange={(e) => setPublish(e.target.checked)} data-ie-publish-guide />
        <span>Share the discussion guide with the team <span className="block text-xs text-charcoal/70">They see the question, the prompts and these excerpts only, so absent kaiako can read ahead and respond privately.</span></span>
      </label>
      <Messages error={error} done={done} />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={!!busy}
          data-ie-korero-save
          onClick={() =>
            run("k", () => ieSaveKorero({ evaluationId: p.evaluationId, ...(k ? { id: k.id, expectedVersion: k.version, notes: k.notes ?? {}, status: k.status } : { clientKey: key }), excerptIds: picked, question, meetDate: date || null, meetTime: time || null, durationMin: Number(mins) || 15, guidePublished: publish })).then((r) => r?.ok && p.onDone())
          }
        >
          {busy ? "Saving…" : "Save discussion guide"}
        </button>
        <button type="button" className="btn-ghost" onClick={p.onDone}>Cancel</button>
      </div>
    </section>
  );
}

function Guide(p: Props & { k: IeKorero; onEdit?: () => void }) {
  const k = p.k;
  const ex = k.excerptIds.map((id) => p.excerpts.find((x) => x.id === id)).filter(Boolean) as IeExcerpt[];
  const mine = p.responses.filter((r) => r.about === "korero" && r.aboutId === k.id);
  const roomName = (id: string | null) => p.rooms.find((r) => r.id === id)?.name ?? "No room";
  return (
    <section className={cn(panel, "flex flex-col gap-4")} aria-label="Discussion guide" data-ie-guide={k.id}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-charcoal/60">Team kōrero{k.status === "held" ? " · held" : ""}{!k.guidePublished ? " · guide not shared yet" : ""}</p>
          <p className="mt-1 text-base font-semibold">{k.meetDate ? `${ieDate(k.meetDate, { weekday: true })}${k.meetTime ? `, ${ieTime(k.meetTime)}` : ""}` : "Date to be set"} · {k.durationMin} minutes</p>
          {k.question && <p className="mt-1 text-sm text-charcoal">{k.question}</p>}
        </div>
        {p.onEdit && <button type="button" className="btn-secondary" onClick={p.onEdit} data-ie-korero-edit>Edit</button>}
      </div>
      {ex.length > 0 && (
        <div className="grid gap-2 md:grid-cols-2">
          {ex.map((x, i) => (
            <figure key={x.id} className="rounded-xl bg-[#FAF8F5] p-3 text-sm">
              <figcaption className="text-xs text-charcoal/70">Example {i + 1} · {roomName(x.roomId)}</figcaption>
              <blockquote className="mt-1">{x.excerpt}</blockquote>
            </figure>
          ))}
        </div>
      )}
      <ol className="flex flex-col gap-1 text-sm">
        {KORERO_GUIDE.map((g) => (
          <li key={g.mins}><span className="font-semibold tabular-nums">Minutes {g.mins}:</span> {g.label}</li>
        ))}
      </ol>
      {(p.isLead || p.isMgmt) && <HuiNotes {...p} k={k} />}
      {p.canRespond && k.guidePublished && <Respond evaluationId={p.evaluationId} about="korero" aboutId={k.id} label="Can't make it, or see it differently? Respond privately" mine={mine.filter((r) => r.mine)} />}
      {p.isLead && mine.filter((r) => !r.mine).length > 0 && (
        <div>
          <p className="text-sm font-semibold">Private responses</p>
          <ul className="mt-1 flex flex-col gap-1 text-sm" data-ie-responses>
            {mine.filter((r) => !r.mine).map((r) => (
              <li key={r.id} className="rounded-xl bg-[#FAF8F5] p-3"><span className="text-xs text-charcoal/70">{r.authorName} · {ieDateTime(r.createdAt)}</span><br />{r.body}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function HuiNotes(p: Props & { k: IeKorero }) {
  const k = p.k;
  const [open, setOpen] = React.useState(false);
  const [n, setN] = React.useState<Record<string, string>>(k.notes ?? {});
  const { busy, error, done, run } = useRun();
  if (!open)
    return (
      <button type="button" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setOpen(true)} data-ie-hui-notes>
        {Object.values(k.notes ?? {}).some(Boolean) ? "Hui notes" : "Add hui notes"}
      </button>
    );
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-[#FAF8F5] p-3" data-ie-hui-form>
      <p className="text-sm font-semibold">Hui notes {k.meetDate ? `· ${ieDate(k.meetDate)}` : ""}</p>
      <p className="text-xs text-charcoal/70">Seen by the leads and management. Link to excerpts rather than repeating anyone&apos;s words.</p>
      <div className="grid gap-3 md:grid-cols-2">
        {HUI_NOTE_FIELDS.map((f) => (
          <TA key={f.key} id={`h-${k.id}-${f.key}`} label={f.label} value={n[f.key] ?? ""} onChange={(v) => setN((x) => ({ ...x, [f.key]: v }))} rows={2} />
        ))}
      </div>
      <Messages error={error} done={done} />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={!!busy}
          data-ie-hui-save
          onClick={() => run("h", () => ieSaveKorero({ evaluationId: p.evaluationId, id: k.id, expectedVersion: k.version, excerptIds: k.excerptIds, question: k.question, meetDate: k.meetDate, meetTime: k.meetTime, durationMin: k.durationMin, guidePublished: k.guidePublished, status: "held", notes: n }), "Notes saved. The hui is marked as held.")}
        >
          Save notes
        </button>
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Close</button>
      </div>
    </div>
  );
}

export function Respond({ evaluationId, about, aboutId, label, mine }: { evaluationId: string; about: "korero" | "finding" | "interpretation"; aboutId: string | null; label: string; mine: IeResponse[] }) {
  const [open, setOpen] = React.useState(false);
  const [body, setBody] = React.useState("");
  const [key, setKey] = React.useState(newKey);
  const { busy, error, done, run } = useRun();
  return (
    <div className="flex flex-col gap-2">
      {mine.map((r) => (
        <p key={r.id} className="rounded-xl bg-lilac-50 px-3 py-2 text-sm" data-ie-my-response>
          <span className="text-xs text-charcoal/70">Your response · {ieDateTime(r.createdAt)} · only you and the leads see it</span>
          <br />
          {r.body}
        </p>
      ))}
      {!open ? (
        <button type="button" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setOpen(true)} data-ie-respond={about}>
          {label}
        </button>
      ) : (
        <div className="flex flex-col gap-2">
          <TA id={`r-${about}-${aboutId ?? "x"}`} label="Your response" hint="Only you and the evaluation leads see this." value={body} onChange={setBody} rows={3} maxLength={3000} />
          <Messages error={error} done={done} />
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-primary"
              disabled={!!busy}
              data-ie-respond-send
              onClick={() =>
                run("r", () => ieRespond({ evaluationId, about, aboutId, body, clientKey: key }), "Sent privately to the leads.").then((r) => {
                  if (r?.ok) {
                    setBody("");
                    setOpen(false);
                    setKey(newKey());
                  }
                })
              }
            >
              Send privately
            </button>
            <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Findings(p: Props) {
  const [adding, setAdding] = React.useState(false);
  const visible = p.findings;
  if (!visible.length && !p.isLead && !p.isMgmt) return null;
  return (
    <section aria-labelledby="ie-find-title" className="flex flex-col gap-3" data-ie-findings>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="ie-find-title" className="text-lg font-semibold">What we&apos;re finding</h2>
        {(p.isLead || p.isMgmt) && !adding && <button type="button" className="btn-secondary" onClick={() => setAdding(true)} data-ie-finding-new>Draft a finding</button>}
      </div>
      {adding && <FindingForm {...p} f={null} onDone={() => setAdding(false)} />}
      {visible.length === 0 && !adding && <p className="rounded-xl border border-dashed border-charcoal/15 px-4 py-5 text-sm text-charcoal/70">No findings drafted yet.</p>}
      {visible.map((f) => (
        <FindingCard key={f.id} {...p} f={f} />
      ))}
    </section>
  );
}

function FindingCard(p: Props & { f: IeFinding }) {
  const f = p.f;
  const [edit, setEdit] = React.useState(false);
  const { busy, error, done, run } = useRun();
  const staffOnly = !p.isLead && !p.isMgmt;
  if (edit) return <FindingForm {...p} f={f} onDone={() => setEdit(false)} />;
  return (
    <article className={cn(panel, "flex flex-col gap-2")} data-ie-finding={f.id} data-status={f.status}>
      <p className="text-xs font-semibold uppercase tracking-wide text-charcoal/60">{f.status === "published" ? "Team decision" : f.status === "confirmed" ? "Confirmed by management, not yet shared" : "Draft finding"}</p>
      {staffOnly ? (
        <>
          <p className="whitespace-pre-line text-sm">{f.team_summary}</p>
          <p className="text-xs text-charcoal/70">Shared {ieDateTime(f.published_at)}</p>
          {p.canRespond && <Respond evaluationId={p.evaluationId} about="finding" aboutId={f.id} label="Suggest a different interpretation" mine={p.responses.filter((r) => r.about === "finding" && r.aboutId === f.id && r.mine)} />}
        </>
      ) : (
        <>
          <p className="whitespace-pre-line text-sm">{f.draft_text}</p>
          {f.disagreements && <p className="whitespace-pre-line text-sm text-charcoal/80"><span className="font-medium">Where we disagree:</span> {f.disagreements}</p>}
          {f.voice_impact && <p className="whitespace-pre-line text-sm text-charcoal/80"><span className="font-medium">Tamariki and whānau input:</span> {f.voice_impact}</p>}
          {f.team_summary && <p className="whitespace-pre-line rounded-xl bg-lilac-50 p-3 text-sm"><span className="font-medium">Team summary:</span> {f.team_summary}</p>}
          <Messages error={error} done={done} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={() => setEdit(true)} data-ie-finding-edit>Edit</button>
            {p.isMgmt && f.status === "draft" && (
              <button type="button" className="btn-primary" disabled={!!busy} onClick={() => run("c", () => ieSaveFinding({ evaluationId: p.evaluationId, id: f.id, expectedVersion: f.version, step: "confirm" }), "Analysis confirmed.")} data-ie-finding-confirm>
                Confirm the analysis
              </button>
            )}
            {p.isMgmt && f.status === "confirmed" && (
              <button type="button" className="btn-primary" disabled={!!busy || !f.team_summary} onClick={() => run("p", () => ieSaveFinding({ evaluationId: p.evaluationId, id: f.id, expectedVersion: f.version, step: "publish" }), "The team summary is now shared with staff.")} data-ie-finding-publish>
                Share the team summary
              </button>
            )}
          </div>
          {p.isLead && p.responses.filter((r) => r.about === "finding" && r.aboutId === f.id && !r.mine).map((r) => (
            <p key={r.id} className="rounded-xl bg-[#FAF8F5] p-3 text-sm"><span className="text-xs text-charcoal/70">{r.authorName} suggests · {ieDateTime(r.createdAt)}</span><br />{r.body}</p>
          ))}
        </>
      )}
    </article>
  );
}

function FindingForm(p: Props & { f: IeFinding | null; onDone: () => void }) {
  const f = p.f;
  const [draft, setDraft] = React.useState(f?.draft_text ?? "");
  const [dis, setDis] = React.useState(f?.disagreements ?? "");
  const [voice, setVoice] = React.useState(f?.voice_impact ?? "");
  const [summary, setSummary] = React.useState(f?.team_summary ?? "");
  const { busy, error, run } = useRun();
  return (
    <div className={cn(panel, "flex flex-col gap-3")} data-ie-finding-form>
      <TA id="fd-draft" label="What we're finding" hint="The analysis. Seen by the leads and management." value={draft} onChange={setDraft} rows={4} />
      <TA id="fd-dis" label="Where we see it differently" optional value={dis} onChange={setDis} rows={2} />
      <TA id="fd-voice" label="How tamariki and whānau input shaped this" optional value={voice} onChange={setVoice} rows={2} />
      <TA id="fd-sum" label="Team summary" hint="A separate, short summary for all staff. Shared only when management publishes it." optional value={summary} onChange={setSummary} rows={3} />
      {f && f.status !== "draft" && <p className="text-xs text-charcoal/70">Saving changes takes this back to a draft, so management confirms it again.</p>}
      <Messages error={error} />
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={!!busy}
          data-ie-finding-save
          onClick={() => run("f", () => ieSaveFinding({ evaluationId: p.evaluationId, ...(f ? { id: f.id, expectedVersion: f.version } : {}), draftText: draft, disagreements: dis, voiceImpact: voice, teamSummary: summary })).then((r) => r?.ok && p.onDone())}
        >
          Save finding
        </button>
        <button type="button" className="btn-ghost" onClick={p.onDone}>Cancel</button>
      </div>
    </div>
  );
}
