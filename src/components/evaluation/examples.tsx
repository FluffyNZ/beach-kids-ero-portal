"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { IE_CHANNELS, IE_SOURCES, WHANAU_PROMPT, channelLabel, ieDate, ieDateTime, sourceLabel } from "@/lib/evaluation/constants";
import type { IeContribution, IeExcerpt, IeInvite, IeResponse, IeRoom } from "@/lib/evaluation/types";
import { ieSaveExcerpt, ieSaveInvite } from "@/lib/actions/evaluation";
import { Messages, Sel, TA, TI, panel, useRun } from "./ui";

type Props = {
  evaluationId: string;
  rooms: IeRoom[];
  today: string;
  isLead: boolean;
  canInvite: boolean;
  contributions: IeContribution[];
  excerpts: IeExcerpt[];
  invites: IeInvite[];
  responses: IeResponse[];
  focusId?: string | null;
};

/** Leads see the originals shared with them, and turn them into reviewed,
 * de-identified excerpts. Management sees only the excerpts. */
export function ExamplesTab(p: Props) {
  const [room, setRoom] = React.useState("");
  const [source, setSource] = React.useState("");
  const [phase, setPhase] = React.useState("");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const roomName = (id: string | null) => p.rooms.find((r) => r.id === id)?.name ?? "No room";
  const keep = (x: { roomId: string | null; source: string; phase: string; date: string }) =>
    (!room || (room === "none" ? !x.roomId : x.roomId === room)) && (!source || x.source === source) && (!phase || x.phase === phase) && (!from || x.date >= from) && (!to || x.date <= to);
  const originals = p.contributions.filter((c) => keep({ roomId: c.roomId, source: c.source, phase: c.phase, date: c.eventDate }));
  const excerpts = p.excerpts.filter((x) => keep({ roomId: x.roomId, source: x.source, phase: x.phase, date: x.reviewedAt.slice(0, 10) }));
  const interpretations = p.responses.filter((r) => r.about === "interpretation");

  return (
    <div className="flex flex-col gap-5">
      <fieldset className={cn(panel, "grid grid-cols-2 gap-3 md:grid-cols-5")} data-ie-filters>
        <legend className="sr-only">Filter examples</legend>
        <Sel id="f-room" label="Room" value={room} onChange={setRoom} placeholder="All rooms" options={[...p.rooms.map((r) => ({ value: r.id, label: r.name })), { value: "none", label: "No room" }]} />
        <Sel id="f-source" label="Source" value={source} onChange={setSource} placeholder="All sources" options={IE_SOURCES.map((s) => ({ value: s.key, label: s.label }))} />
        <Sel id="f-phase" label="Before or after" value={phase} onChange={setPhase} placeholder="Both" options={[{ value: "before", label: "Before the change" }, { value: "follow_up", label: "Follow-up" }]} />
        <TI id="f-from" label="From" type="date" value={from} onChange={setFrom} />
        <TI id="f-to" label="To" type="date" value={to} onChange={setTo} />
      </fieldset>

      {p.isLead && (
        <section aria-labelledby="ie-orig-title" className="flex flex-col gap-3">
          <h2 id="ie-orig-title" className="text-lg font-semibold text-charcoal">Shared with you <span className="text-sm font-normal text-charcoal/70">({originals.filter((c) => c.status === "shared").length})</span></h2>
          <p className="text-sm text-charcoal/70">Originals are only ever seen by their author and the evaluation leads they were shared with. Prepare a short, de-identified excerpt for anything the team or management should see.</p>
          {originals.length === 0 ? (
            <p className="rounded-xl border border-dashed border-charcoal/15 px-4 py-5 text-sm text-charcoal/70">Nothing matches. Examples appear here once kaiako share them.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {originals.map((c) => (
                <li key={c.id} id={`ex-${c.id}`} className={cn(panel, p.focusId === c.id && "ring-2 ring-lilac-400")} data-ie-original={c.id}>
                  <div className="flex flex-wrap gap-x-2 text-xs text-charcoal/70">
                    <span className="font-semibold text-charcoal">{roomName(c.roomId)}</span>
                    <span>· {sourceLabel(c.source)}</span>
                    <span>· {ieDate(c.eventDate)}</span>
                    {c.phase === "follow_up" && <span>· Follow-up</span>}
                    <span>· {c.creditedName ? `${c.creditedName} (entered by ${c.authorName})` : c.authorName}</span>
                    {c.corrected && <span>· Corrected</span>}
                  </div>
                  {c.status === "withdrawn" ? (
                    <p className="mt-2 text-sm text-charcoal/70">Withdrawn by its author. It&apos;s no longer used.</p>
                  ) : (
                    <>
                      <p className="mt-2 whitespace-pre-line text-sm text-charcoal">{c.noticed}</p>
                      {c.nextText && <p className="mt-1 whitespace-pre-line text-sm text-charcoal/80"><span className="font-medium">Next:</span> {c.nextText}</p>}
                      {c.referenceLabel && <p className="mt-1 text-xs text-charcoal/70">Reference: {c.referenceLabel}</p>}
                      {c.whanau && (
                        <p className="mt-1 text-xs text-charcoal/70">
                          {[c.whanau.channel && channelLabel(c.whanau.channel), c.whanau.checked === true ? "Understanding checked" : c.whanau.checked === false ? "Not yet checked" : null, c.whanau.language && `Home language: ${c.whanau.language}`, c.whanau.followUpOn && `Follow up ${ieDate(c.whanau.followUpOn)}`].filter(Boolean).join(" · ")}
                        </p>
                      )}
                      <ExcerptMaker evaluationId={p.evaluationId} c={c} done={p.excerpts.some((x) => x.contributionId === c.id)} />
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section aria-labelledby="ie-ex-title" className="flex flex-col gap-3">
        <h2 id="ie-ex-title" className="text-lg font-semibold text-charcoal">Reviewed excerpts <span className="text-sm font-normal text-charcoal/70">({excerpts.length})</span></h2>
        <p className="text-sm text-charcoal/70">Short, de-identified excerpts a lead has checked. These are what discussion guides, findings and reports use.</p>
        {excerpts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-charcoal/15 px-4 py-5 text-sm text-charcoal/70">No reviewed excerpts yet.</p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {excerpts.map((x) => (
              <li key={x.id} className={panel} data-ie-excerpt={x.id}>
                <p className="text-xs text-charcoal/70">{roomName(x.roomId)} · {sourceLabel(x.source)}{x.phase === "follow_up" ? " · Follow-up" : ""}</p>
                <p className="mt-1 text-sm text-charcoal">{x.excerpt}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {p.isLead && interpretations.length > 0 && (
        <section aria-labelledby="ie-int-title" className="flex flex-col gap-3">
          <h2 id="ie-int-title" className="text-lg font-semibold text-charcoal">Different interpretations</h2>
          <ul className="flex flex-col gap-2">
            {interpretations.map((r) => (
              <li key={r.id} className={panel}>
                <p className="text-xs text-charcoal/70">{r.authorName} · {ieDateTime(r.createdAt)}</p>
                <p className="mt-1 whitespace-pre-line text-sm">{r.body}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {p.canInvite && <WhanauInvites evaluationId={p.evaluationId} invites={p.invites} today={p.today} />}
    </div>
  );
}

function ExcerptMaker({ evaluationId, c, done }: { evaluationId: string; c: IeContribution; done: boolean }) {
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState((c.noticed ?? "").slice(0, 400));
  const { busy, error, done: ok, run } = useRun();
  if (!open)
    return (
      <button type="button" className="mt-2 inline-flex min-h-[40px] items-center text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setOpen(true)} data-ie-make-excerpt>
        {done ? "Prepare another excerpt" : "Prepare an excerpt"}
      </button>
    );
  return (
    <div className="mt-3 flex flex-col gap-2 rounded-xl bg-[#FAF8F5] p-3" data-ie-excerpt-form>
      <TA id={`x-${c.id}`} label="Excerpt the team can see" hint="Remove names, ages that identify, family details and anything else that could identify a child, whānau or colleague." value={text} onChange={setText} rows={3} maxLength={1200} />
      <Messages error={error} done={ok} />
      <div className="flex gap-2">
        <button type="button" className="btn-primary" disabled={!!busy} onClick={() => run("x", () => ieSaveExcerpt({ evaluationId, contributionId: c.id, excerpt: text }), "Excerpt saved as reviewed.").then((r) => r?.ok && setOpen(false))} data-ie-excerpt-save>
          {busy ? "Saving…" : "Save reviewed excerpt"}
        </button>
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

function WhanauInvites({ evaluationId, invites, today }: { evaluationId: string; invites: IeInvite[]; today: string }) {
  const [prompt, setPrompt] = React.useState(WHANAU_PROMPT);
  const [date, setDate] = React.useState(today);
  const [channel, setChannel] = React.useState("in_person");
  const [audience, setAudience] = React.useState("");
  const [maori, setMaori] = React.useState(false);
  const { busy, error, done, run } = useRun();
  return (
    <section aria-labelledby="ie-inv-title" className={cn(panel, "flex flex-col gap-3")} data-ie-invites>
      <h2 id="ie-inv-title" className="text-lg font-semibold text-charcoal">Whānau voice: invitations</h2>
      <p className="text-sm text-charcoal/70">Recorded separately from what whānau tell us. Each conversation is added as an example with the source Whānau kōrero. Nothing is sent from here.</p>
      {invites.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm" data-ie-invite-list>
          {invites.map((i) => (
            <li key={i.id}>
              {ieDate(i.invited_on)} · {channelLabel(i.channel)}{i.audience ? ` · ${i.audience}` : ""}{i.maori_invite ? " · included an invitation to whānau Māori" : ""}
            </li>
          ))}
        </ul>
      )}
      <TA id="inv-prompt" label="What we asked" value={prompt} onChange={setPrompt} rows={2} maxLength={600} />
      <div className="grid gap-3 sm:grid-cols-3">
        <TI id="inv-date" label="Asked on" type="date" value={date} onChange={setDate} />
        <Sel id="inv-channel" label="How" value={channel} onChange={setChannel} options={IE_CHANNELS.map((c) => ({ value: c.key, label: c.label }))} />
        <TI id="inv-aud" label="Who we asked (no names)" value={audience} onChange={setAudience} placeholder="e.g. Ohinemuri whānau" maxLength={300} />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={maori} onChange={(e) => setMaori(e.target.checked)} /> Included a specific invitation to whānau Māori
      </label>
      <Messages error={error} done={done} />
      <button type="button" className="btn-secondary self-start" disabled={!!busy} onClick={() => run("i", () => ieSaveInvite({ evaluationId, prompt, invitedOn: date, channel, audience, maoriInvite: maori }), "Invitation recorded.")} data-ie-invite-save>
        Record invitation
      </button>
    </section>
  );
}
