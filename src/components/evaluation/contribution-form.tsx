"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CloseIcon, LockIcon, ChevronDownIcon, CheckCircleIcon, PeopleIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { IE_CHANNELS, IE_SOURCES, WHANAU_PROMPT } from "@/lib/evaluation/constants";
import type { IeMine, IePerson, IeRoom } from "@/lib/evaluation/types";
import { ieCopyToGrowth, ieSaveContribution, ieShareContribution } from "@/lib/actions/evaluation";
import { newKey } from "./ui";

// The contribution form: a drawer on wider screens, the whole screen on a
// phone. A private draft until the author shares it with the people shown.

type Props = {
  evaluationId: string;
  question: string;
  rooms: IeRoom[];
  today: string;
  viewerId: string;
  defaultRoomId: string | null;
  audience: IePerson[];
  colleagues: Array<{ staffId: string; name: string }>;
  draft?: IeMine | null;
  followUpOf?: string | null;
  source?: string | null;
  onClose: () => void;
};

type Form = {
  noticed: string;
  nextText: string;
  eventDate: string;
  roomId: string;
  source: string;
  referenceLabel: string;
  referenceUrl: string;
  creditOn: boolean;
  creditedStaffId: string;
  creditConfirmed: boolean;
  channel: string;
  checked: string;
  shaped: string;
  followUpOn: string;
  language: string;
  childChoice: string;
};

const LOCAL = "ie-unsaved:";

function audienceLabel(a: IePerson[]): string {
  if (a.length === 1) return `Share with ${a[0].name.split(" ")[0]}`;
  if (a.length === 2) return `Share with ${a[0].name.split(" ")[0]} and ${a[1].name.split(" ")[0]}`;
  return `Share with ${a.length} evaluation leads`;
}

export function ContributionForm(p: Props) {
  const router = useRouter();
  const d = p.draft ?? null;
  const initial: Form = {
    noticed: d?.noticed ?? "",
    nextText: d?.next_text ?? "",
    eventDate: d?.event_date ?? p.today,
    roomId: d ? d.room_id ?? "" : p.defaultRoomId ?? "",
    source: d?.source ?? p.source ?? "observation",
    referenceLabel: d?.reference_label ?? "",
    referenceUrl: d?.reference_url ?? "",
    creditOn: !!d?.credited_staff_id,
    creditedStaffId: d?.credited_staff_id ?? "",
    creditConfirmed: !!d?.credit_confirmed,
    channel: d?.whanau?.channel ?? "",
    checked: d?.whanau?.checked === true ? "yes" : d?.whanau?.checked === false ? "no" : "",
    shaped: d?.whanau?.shaped ?? "",
    followUpOn: d?.whanau?.followUpOn ?? "",
    language: d?.whanau?.language ?? "",
    childChoice: d?.whanau?.childChoice ?? "",
  };
  const [f, setF] = React.useState<Form>(initial);
  const [id, setId] = React.useState<string | null>(d?.id ?? null);
  const [version, setVersion] = React.useState<number>(d?.version ?? 0);
  const [key] = React.useState(() => newKey());
  const [dirty, setDirty] = React.useState(false);
  const [busy, setBusy] = React.useState<"" | "save" | "share" | "growth">("");
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [showWho, setShowWho] = React.useState(false);
  const [moreOpen, setMoreOpen] = React.useState(!!(initial.referenceLabel || initial.referenceUrl));
  const [shared, setShared] = React.useState(false);
  const [alsoGrowth, setAlsoGrowth] = React.useState(false);
  const [growthText, setGrowthText] = React.useState("");
  const [growthDone, setGrowthDone] = React.useState<string | null>(null);
  const [audience] = React.useState(p.audience);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const localKey = `${LOCAL}${p.viewerId}:${p.evaluationId}:${d?.id ?? p.followUpOf ?? p.source ?? "new"}`;

  // A shared iPad: unsaved words never carry over to someone else's login.
  React.useEffect(() => {
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(LOCAL) && !k.startsWith(`${LOCAL}${p.viewerId}:`)) sessionStorage.removeItem(k);
      }
      const saved = sessionStorage.getItem(localKey);
      if (saved && !d) {
        setF({ ...initial, ...JSON.parse(saved) });
        setDirty(true);
        setNotice("We kept what you'd typed before. It isn't saved yet.");
      }
    } catch {
      /* storage unavailable: nothing to restore */
    }
    closeRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setF((x) => {
      const n = { ...x, [k]: v };
      try {
        sessionStorage.setItem(localKey, JSON.stringify(n));
      } catch {}
      return n;
    });
    setDirty(true);
    setError(null);
  };

  function payload() {
    const whanau =
      f.source === "whanau"
        ? { channel: f.channel || null, checked: f.checked === "yes" ? true : f.checked === "no" ? false : null, shaped: f.shaped || null, followUpOn: f.followUpOn || null, language: f.language || null, childChoice: f.childChoice || null }
        : null;
    return {
      evaluationId: p.evaluationId,
      noticed: f.noticed,
      nextText: f.nextText,
      eventDate: f.eventDate,
      roomId: f.roomId || null,
      source: f.source,
      referenceLabel: f.referenceLabel,
      referenceUrl: f.referenceUrl,
      creditedStaffId: f.creditOn ? f.creditedStaffId || null : null,
      creditConfirmed: f.creditOn && f.creditConfirmed,
      followUpOf: p.followUpOf ?? null,
      phase: p.followUpOf ? "follow_up" : undefined,
      whanau,
    };
  }

  async function save(): Promise<{ id: string; version: number } | null> {
    if (f.referenceUrl && !/^https:\/\//.test(f.referenceUrl)) {
      setError("Links must start with https://.");
      return null;
    }
    const r = await ieSaveContribution(id ? { ...payload(), id, expectedVersion: version } : { ...payload(), clientKey: key });
    if (!r.ok) {
      setError(r.error);
      return null;
    }
    setId(r.id);
    setVersion(r.version);
    setDirty(false);
    try {
      sessionStorage.removeItem(localKey);
    } catch {}
    return { id: r.id, version: r.version };
  }

  async function onSave() {
    setBusy("save");
    const r = await save();
    setBusy("");
    if (r) setNotice("Saved as your private draft. Only you can see it.");
  }

  async function onShare() {
    if (!f.noticed.trim()) {
      setError("Add what you noticed before sharing.");
      document.getElementById("ie-noticed")?.focus();
      return;
    }
    if (!audience.length) {
      setError("There's no evaluation lead yet, so this stays a private draft. Ask management to choose a lead, then share.");
      return;
    }
    setBusy("share");
    const s = await save();
    if (!s) return setBusy("");
    const r = await ieShareContribution(s.id, s.version, audience.map((a) => a.profileId));
    setBusy("");
    if (!r.ok) {
      setError(r.conflict ? `${r.error} Close this and open it again to see who it will go to now. Your draft is saved.` : r.error);
      return;
    }
    setShared(true);
    setGrowthText(f.noticed.trim());
  }

  async function onGrowth() {
    if (!id) return;
    setBusy("growth");
    const r = await ieCopyToGrowth(id, "Internal evaluation example", growthText);
    setBusy("");
    if (!r.ok) setError(r.error);
    else setGrowthDone("A private draft was started in My growth. Nothing is shared there until you share it.");
  }

  const warned = React.useRef(false);
  // The page is refreshed once the form closes, so the confirmation stays on screen until then.
  const finish = () => {
    p.onClose();
    if (id || shared) router.refresh();
  };
  function requestClose() {
    if (dirty && !shared && !warned.current) {
      warned.current = true;
      setNotice("You have changes that aren't saved. Save a draft, or close again to leave without saving.");
      return;
    }
    finish();
  }

  const sourceName = (k: string) => IE_SOURCES.find((s) => s.key === k)?.label ?? "";
  const title = p.followUpOf ? "Add a follow-up" : f.source === "whanau" ? "Record a conversation" : d ? "Continue draft" : "Add an example";

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-charcoal/40 ie-font" data-ie-form-overlay>
      <div className="absolute inset-0" aria-hidden="true" onClick={requestClose} />
      <div role="dialog" aria-modal="true" aria-labelledby="ie-form-title" className="relative flex h-full w-full flex-col bg-[#FAF8F5] sm:max-w-[520px] sm:rounded-l-[1.25rem] sm:shadow-xl" data-ie-form>
        <div className="flex items-center justify-between gap-2 border-b border-charcoal/10 bg-white px-3 py-2 sm:rounded-tl-[1.25rem]">
          <button ref={closeRef} type="button" onClick={requestClose} className="inline-flex h-11 w-11 items-center justify-center rounded-xl hover:bg-charcoal/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40" aria-label="Close">
            <CloseIcon className="h-5 w-5" />
          </button>
          <h2 id="ie-form-title" className="flex-1 truncate text-base font-semibold text-charcoal">{title}</h2>
          {!shared && (
            <button type="button" className="btn-secondary min-h-[44px]" onClick={onSave} disabled={!!busy} data-ie-save-draft>
              {busy === "save" ? "Saving…" : "Save draft"}
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          <div className="rounded-2xl bg-lilac-100 px-4 py-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-lilac-700">Our evaluation</p>
            <p className="mt-1 text-[15px] font-medium text-charcoal">{p.question}</p>
            {f.source === "whanau" && <p className="mt-2 text-sm text-charcoal/80">Ask: &ldquo;{WHANAU_PROMPT}&rdquo;</p>}
          </div>

          {shared ? (
            <div className="mt-4 flex flex-col gap-4" data-ie-shared>
              <p role="status" className="flex items-start gap-2 rounded-xl bg-status-readyBg px-4 py-3 text-sm text-charcoal">
                <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#2F6B4A]" aria-hidden="true" />
                <span>Shared with {audience.map((a) => a.name).join(" and ")}. You&apos;ll find it under Your examples, where you can correct it, add a follow-up or withdraw it.</span>
              </p>
              <label className="flex items-start gap-3 rounded-xl border border-charcoal/10 bg-white p-3 text-sm">
                <input type="checkbox" className="mt-1 h-4 w-4" checked={alsoGrowth} onChange={(e) => setAlsoGrowth(e.target.checked)} data-ie-also-growth />
                <span>
                  <span className="font-medium text-charcoal">Also use this example in my Professional Growth Cycle</span>
                  <span className="block text-charcoal/70">Starts a private draft in My growth, in your own words. It&apos;s shared there separately, only if you choose.</span>
                </span>
              </label>
              {alsoGrowth && !growthDone && (
                <div className="flex flex-col gap-2">
                  <label htmlFor="ie-growth-text" className="text-sm font-medium text-charcoal">Your note for My growth</label>
                  <p className="text-xs text-charcoal/70">Leave out names and anything that identifies a child or whānau.</p>
                  <textarea id="ie-growth-text" className="input min-h-[110px]" value={growthText} onChange={(e) => setGrowthText(e.target.value)} />
                  <button type="button" className="btn-secondary self-start" onClick={onGrowth} disabled={!!busy} data-ie-growth-go>
                    {busy === "growth" ? "Starting…" : "Start growth draft"}
                  </button>
                </div>
              )}
              {growthDone && <p role="status" className="text-sm text-charcoal">{growthDone}</p>}
              {error && <p role="alert" className="text-sm font-medium text-status-action">{error}</p>}
              <button type="button" className="btn-primary min-h-[48px]" onClick={finish} data-ie-done>
                Done
              </button>
            </div>
          ) : (
            <div className="mt-4 flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <label htmlFor="ie-noticed" className="text-sm font-semibold text-charcoal">What did you notice?</label>
                <p id="ie-noticed-hint" className="text-xs text-charcoal/70">What the child did, said or chose — their words, movements and pauses. A brief note is enough.</p>
                <textarea id="ie-noticed" aria-describedby="ie-noticed-hint" className="input min-h-[120px] text-base" value={f.noticed} onChange={(e) => set("noticed", e.target.value)} maxLength={4000} data-ie-noticed />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="ie-next" className="text-sm font-semibold text-charcoal">What happened next? <span className="font-normal text-charcoal/60">(Optional)</span></label>
                <p className="text-xs text-charcoal/70">What you did, and what you think it meant — kept apart from what you saw.</p>
                <textarea id="ie-next" className="input min-h-[90px] text-base" value={f.nextText} onChange={(e) => set("nextText", e.target.value)} maxLength={4000} data-ie-next />
              </div>

              <div className="divide-y divide-charcoal/10 rounded-2xl border border-charcoal/10 bg-white">
                <Row label="Date" htmlFor="ie-date">
                  <input id="ie-date" type="date" className="input max-w-[11rem]" value={f.eventDate} max={p.today} onChange={(e) => set("eventDate", e.target.value)} data-ie-date />
                </Row>
                <Row label="Room" htmlFor="ie-room">
                  <select id="ie-room" className="input max-w-[11rem]" value={f.roomId} onChange={(e) => set("roomId", e.target.value)} data-ie-room>
                    <option value="">No room</option>
                    {p.rooms.map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                </Row>
                <Row label="Source" htmlFor="ie-source">
                  <select id="ie-source" className="input max-w-[13rem]" value={f.source} onChange={(e) => set("source", e.target.value)} data-ie-source>
                    {IE_SOURCES.map((s) => (
                      <option key={s.key} value={s.key}>{s.label}</option>
                    ))}
                  </select>
                </Row>
              </div>

              {f.source === "whanau" && (
                <fieldset className="flex flex-col gap-3 rounded-2xl border border-charcoal/10 bg-white p-4" data-ie-whanau-fields>
                  <legend className="px-1 text-sm font-semibold text-charcoal">The conversation</legend>
                  <Row label="How" htmlFor="ie-channel" plain>
                    <select id="ie-channel" className="input" value={f.channel} onChange={(e) => set("channel", e.target.value)}>
                      <option value="">Choose…</option>
                      {IE_CHANNELS.map((c) => (
                        <option key={c.key} value={c.key}>{c.label}</option>
                      ))}
                    </select>
                  </Row>
                  <div className="flex flex-col gap-1 text-sm">
                    <span className="font-medium text-charcoal">Did you check your understanding with them?</span>
                    <div className="flex gap-4">
                      {[["yes", "Yes"], ["no", "Not yet"]].map(([v, l]) => (
                        <label key={v} className="flex min-h-[40px] items-center gap-2">
                          <input type="radio" name="ie-checked" value={v} checked={f.checked === v} onChange={() => set("checked", v)} /> {l}
                        </label>
                      ))}
                    </div>
                  </div>
                  <Row label="Home language, if they'd like it noted" htmlFor="ie-lang" plain>
                    <input id="ie-lang" className="input" value={f.language} onChange={(e) => set("language", e.target.value)} maxLength={80} />
                  </Row>
                  <Row label="What the child chose (to watch, say no or come back later)" htmlFor="ie-choice" plain>
                    <input id="ie-choice" className="input" value={f.childChoice} onChange={(e) => set("childChoice", e.target.value)} maxLength={300} />
                  </Row>
                  <Row label="Follow up by" htmlFor="ie-follow" plain>
                    <input id="ie-follow" type="date" className="input max-w-[11rem]" value={f.followUpOn} onChange={(e) => set("followUpOn", e.target.value)} />
                  </Row>
                  <p className="text-xs text-charcoal/70">How it shaped our decision is recorded later, by the lead. Whānau can always choose not to take part.</p>
                </fieldset>
              )}

              <div className="rounded-2xl border border-charcoal/10 bg-white">
                <button type="button" className="flex min-h-[48px] w-full items-center justify-between px-4 text-left text-sm font-medium text-charcoal" aria-expanded={moreOpen} onClick={() => setMoreOpen((x) => !x)} data-ie-more>
                  Add a link or reference <span className="text-charcoal/60">(Optional)</span>
                  <ChevronDownIcon className={cn("h-4 w-4 transition-transform", moreOpen && "rotate-180")} />
                </button>
                {moreOpen && (
                  <div className="flex flex-col gap-3 border-t border-charcoal/10 p-4">
                    <Row label="What it is" htmlFor="ie-ref-label" plain>
                      <input id="ie-ref-label" className="input" placeholder="e.g. Storypark story, room plan" value={f.referenceLabel} onChange={(e) => set("referenceLabel", e.target.value)} maxLength={200} />
                    </Row>
                    <Row label="Secure link (https)" htmlFor="ie-ref-url" plain>
                      <input id="ie-ref-url" type="url" inputMode="url" className="input" placeholder="https://" value={f.referenceUrl} onChange={(e) => set("referenceUrl", e.target.value)} />
                    </Row>
                    <p className="text-xs text-charcoal/70">A link points to where the record already lives, under its own privacy settings. Photos aren&apos;t copied here.</p>
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-charcoal/10 bg-white p-4">
                <label className="flex items-start gap-3 text-sm">
                  <input type="checkbox" className="mt-1 h-4 w-4" checked={f.creditOn} onChange={(e) => set("creditOn", e.target.checked)} data-ie-credit-on />
                  <span>
                    <span className="font-medium text-charcoal">I&apos;m writing this down for a colleague</span>
                    <span className="block text-charcoal/70">For something they told you. You stay recorded as the person who entered it.</span>
                  </span>
                </label>
                {f.creditOn && (
                  <div className="mt-3 flex flex-col gap-3 pl-7">
                    <select className="input" aria-label="Colleague" value={f.creditedStaffId} onChange={(e) => set("creditedStaffId", e.target.value)} data-ie-credit>
                      <option value="">Choose a colleague…</option>
                      {p.colleagues.map((c) => (
                        <option key={c.staffId} value={c.staffId}>{c.name}</option>
                      ))}
                    </select>
                    <label className="flex items-start gap-3 text-sm">
                      <input type="checkbox" className="mt-1 h-4 w-4" checked={f.creditConfirmed} onChange={(e) => set("creditConfirmed", e.target.checked)} data-ie-credit-ok />
                      <span>I read it back to them and they agreed</span>
                    </label>
                  </div>
                )}
              </div>

              <p className="flex items-start gap-2 text-sm text-charcoal/80" data-ie-lock>
                <LockIcon className="mt-0.5 h-4 w-4 shrink-0 text-lilac-700" aria-hidden="true" />
                Leave out identifying details. Once shared, only you and the evaluation leads see this note.
              </p>
              {notice && <p role="status" className="rounded-xl bg-lilac-50 px-4 py-2 text-sm text-charcoal">{notice}</p>}
              {dirty && !notice && <p className="text-xs text-charcoal/70" data-ie-unsaved>Not saved yet.</p>}
              {error && <p role="alert" className="rounded-xl bg-status-actionBg px-4 py-2 text-sm font-medium text-charcoal" data-ie-error>{error}</p>}
            </div>
          )}
        </div>

        {!shared && (
          <div className="border-t border-charcoal/10 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:rounded-bl-[1.25rem]">
            {audience.length ? (
              <>
                <button type="button" className="btn-primary min-h-[48px] w-full text-base" onClick={onShare} disabled={!!busy} data-ie-share>
                  {busy === "share" ? "Sharing…" : audienceLabel(audience)}
                </button>
                <button type="button" className="mt-2 inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-lilac-700" aria-expanded={showWho} onClick={() => setShowWho((x) => !x)} data-ie-who>
                  <PeopleIcon className="h-4 w-4" /> Who will see this?
                </button>
                {showWho && (
                  <p className="text-sm text-charcoal/80" data-ie-who-list>
                    You, and the evaluation lead{audience.length > 1 ? "s" : ""}: {audience.map((a) => a.name).join(", ")}. Management sees only reviewed, de-identified excerpts. {sourceName(f.source) && `Shared as: ${sourceName(f.source)}.`}
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-charcoal/80" data-ie-no-lead>There&apos;s no evaluation lead yet, so this can only be saved as your private draft. Management chooses the lead.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ label, htmlFor, children, plain }: { label: string; htmlFor: string; children: React.ReactNode; plain?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between gap-3", plain ? "flex-col items-stretch gap-1" : "min-h-[56px] px-4 py-2")}>
      <label htmlFor={htmlFor} className="text-sm font-medium text-charcoal">{label}</label>
      {children}
    </div>
  );
}
