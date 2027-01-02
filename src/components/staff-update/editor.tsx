"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal } from "./dialog";
import { CheckCircleIcon, ChevronDownIcon } from "@/components/icons";
import { approveUpdate, attachReview, cancelUpdate, loadUpdate, refreshUpdate, saveUpdate, sendUpdateTest } from "@/lib/actions/staff-update";
import { STARTERS, rotatingStarter, type Starter } from "@/lib/staff-update/ideas";
import { readingMinutes, renderStaffUpdate, sectionOrder } from "@/lib/staff-update/render";
import { copyFor } from "@/lib/staff-update/copy";
import { clock, dayMonth, range, ROLE_TAGS, SECTION_HINT, SECTION_LABEL, stamp, weekday, weekdayLong } from "@/lib/staff-update/words";
import { addDays } from "@/lib/utils";
import { nzParts } from "@/lib/nz-time";
import type { PolicyChoice } from "@/lib/staff-update/data";
import type { Audience, CopyItem, EditItem, EditionData, Manager, RoundRow, Section, Snapshot } from "@/lib/staff-update/types";
import { Back, Note, Pill, suCard, suField, suLabel, suLink, suPlain, suPrimary, suSoft } from "./parts";
import { PreviewPanel } from "./preview";
import { ReviewForm } from "./review-form";
import { cn } from "@/lib/utils";

type Doc = { subject: string; preheader: string; greeting: string; intro: string; signoff: string; signoffNames: string; replyLead: string | null; sendDate: string | null; sendTime: string; audience: Audience; remindDays: number | null; items: EditItem[] };
type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict";
const docOf = (d: EditionData): Doc => ({ subject: d.row.subject, preheader: d.preheader, greeting: d.greeting, intro: d.intro, signoff: d.signoff, signoffNames: d.signoffNames, replyLead: d.replyLead, sendDate: d.row.sendDate, sendTime: d.row.sendTime, audience: d.audience, remindDays: d.remindDays, items: d.items });
const SECTIONS: Section[] = ["need", "date", "outcome", "thanks", "extra"];
/** A new section lands in its usual place, or wherever that section has been moved to. */
function place(items: EditItem[], it: EditItem): EditItem[] {
  const rest = items.filter((x) => x.id !== it.id), shown = rest.filter((x) => x.state === "included"), same = shown.filter((x) => x.section === it.section);
  const at = same.length ? rest.indexOf(same[same.length - 1]) + 1 : rest.findIndex((x) => x.state === "included" && SECTIONS.indexOf(x.section) > SECTIONS.indexOf(it.section));
  return at < 0 ? [...rest, it] : [...rest.slice(0, at), it, ...rest.slice(at)];
}
const check = "h-5 w-5 shrink-0 accent-[#4C3A91]";

/** What would be sent, from what's on screen now. */
function snapshotOf(d: EditionData, doc: Doc, managers: Manager[]): Snapshot {
  const lead = managers.find((m) => m.id === doc.replyLead);
  const items: CopyItem[] = doc.items.filter((i) => i.state === "included");
  return { ...d.snapshot, items, edition: { ...d.snapshot.edition, subject: doc.subject, preheader: doc.preheader, greeting: doc.greeting, intro: doc.intro, signoff: doc.signoff, signoffNames: doc.signoffNames, replyLead: lead ? { id: lead.id, name: lead.name } : null, remindDays: doc.remindDays } };
}

export function EditionEditor({ data: first, choices, managers, me, canApprove, today, testAddresses }: { data: EditionData; choices: PolicyChoice[] | null; managers: Manager[]; me: string; canApprove: boolean; today: string; testAddresses: string[] }) {
  const router = useRouter();
  const [data, setData] = useState(first);
  const [doc, setDoc] = useState<Doc>(() => docOf(first));
  const [state, setState] = useState<SaveState>("saved");
  const [savedAt, setSavedAt] = useState(first.row.updatedAt);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | "preview" | "test" | "approve" | "cancel" | "review">(null);
  const [editing, setEditing] = useState<RoundRow | null>(null);
  const [busy, setBusy] = useState(false);
  const id = first.row.id, month = first.row.month;
  const latest = useRef(doc), version = useRef(first.row.version), dirty = useRef(false), running = useRef<Promise<boolean> | null>(null), timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  latest.current = doc;

  const reload = useCallback(async () => {
    const d = await loadUpdate(id).catch(() => null);
    if (!d) return null;
    setData(d);
    version.current = d.row.version;
    if (!dirty.current) setDoc(docOf(d));
    return d;
  }, [id]);

  /** Saves what's on screen. Never two at once; anything typed meanwhile goes in the next one. */
  const save = useCallback(async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    if (running.current) await running.current;
    if (!dirty.current) return true;
    const go = (async () => {
      dirty.current = false;
      setState("saving");
      const sent = latest.current;
      const r = await saveUpdate(id, version.current, { ...sent, replyLead: sent.replyLead ?? "", remindDays: sent.remindDays ?? "" }).catch(() => ({ ok: false as const, error: "That didn't save. Check your connection and try again.", conflict: false }));
      if (!r.ok) {
        dirty.current = true;
        setState(r.conflict ? "conflict" : "error");
        setError(r.error);
        return false;
      }
      version.current = r.version;
      setSavedAt(r.savedAt);
      setError(null);
      setDoc((d) => ({ ...d, items: d.items.map(({ accept, ...i }) => i) }));
      setState(dirty.current ? "dirty" : "saved");
      await reload();
      return true;
    })();
    running.current = go;
    const okay = await go;
    running.current = null;
    return okay;
  }, [id, reload]);

  const change = (p: Partial<Doc>) => {
    dirty.current = true;
    setState("dirty");
    setNotice(null);
    setDoc((d) => ({ ...d, ...p }));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 1200);
  };
  const setItem = (key: string, p: Partial<EditItem>) => change({ items: latest.current.items.map((i) => (i.id === key ? { ...i, ...p } : i)) });
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current || running.current) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); if (timer.current) { clearTimeout(timer.current); if (dirty.current) void save(); } };
  }, [save]);

  const snap = useMemo(() => snapshotOf(data, doc, managers), [data, doc, managers]);
  const minutes = useMemo(() => readingMinutes(renderStaffUpdate(copyFor(snap, { name: "", hasLogin: true, rooms: snap.items.flatMap((i) => i.rooms ?? []), roles: snap.items.flatMap((i) => i.roles ?? []), assigned: Object.fromEntries(snap.rounds.map((r) => [r.id, "x"])) })).text), [snap]);

  if (data.row.status !== "draft") return <ApprovedView data={data} onCancelled={() => void reload().then(() => router.refresh())} canCancel={data.row.status === "scheduled"} />;

  const after = async (fn: () => Promise<{ ok: boolean; error?: string }>, done?: string) => {
    setBusy(true);
    if (!(await save())) return setBusy(false);
    const r = await fn();
    if (!r.ok) setError(r.error ?? "That didn't work. Try again."); else { setError(null); if (done) setNotice(done); await reload(); }
    setBusy(false);
  };
  const refresh = async () => {
    setBusy(true);
    if (await save()) {
      const r = await refreshUpdate(id, month, latest.current.sendDate).catch(() => ({ ok: false as const, error: "Suggestions couldn't be checked. Your draft hasn't changed." }));
      if (!r.ok) setError(r.error);
      else {
        await reload();
        const bits = [r.added && `${r.added} new`, r.changed && `${r.changed} changed`, r.gone && `${r.gone} no longer there`].filter(Boolean);
        setNotice(r.missed.length ? "The calendar couldn't be read just now, so only public holidays were checked. Your draft is as you left it. Try again in a minute." : bits.length ? `Suggestions checked: ${bits.join(", ")}. Your own words haven't changed.` : "Suggestions checked. Nothing has changed.");
      }
    }
    setBusy(false);
  };
  const open = async (d: "test" | "approve") => {
    const from = document.activeElement as HTMLElement | null;
    setBusy(true);
    const ok = await save();
    if (ok) await reload();
    setBusy(false);
    // Busy buttons lose focus, so hand it back before the dialog takes over.
    if (ok) setTimeout(() => { from?.focus(); setDialog(d); });
  };
  const order = sectionOrder(doc.items.filter((i) => i.state === "included"));
  const shownSections = [...order, ...SECTIONS.filter((s) => !order.includes(s))];
  const moveSection = (s: Section, by: -1 | 1) => {
    const o = [...order], k = o.indexOf(s);
    [o[k], o[k + by]] = [o[k + by], o[k]];
    change({ items: [...doc.items].sort((a, b) => (o.indexOf(a.section) + 99) % 99 - (o.indexOf(b.section) + 99) % 99) });
  };
  const moveItem = (i: EditItem, by: -1 | 1) => {
    const list = [...doc.items], same = list.filter((x) => x.section === i.section && x.state === "included"), other = same[same.indexOf(i) + by];
    if (!other) return;
    const a = list.indexOf(i), b = list.indexOf(other);
    [list[a], list[b]] = [list[b], list[a]];
    change({ items: list });
  };
  const addStarter = (s: Starter) => {
    const key = crypto.randomUUID();
    change({ items: place(doc.items, { id: key, section: s.section, kind: s.key, title: s.title, body: s.body, startsOn: s.section === "date" ? month : null, endsOn: null, observedOn: null, prep: null, lead: null, deadline: null, rooms: [], roles: [], sourceType: "starter", sourceId: null, sourceLabel: null, sourceHref: null, why: null, state: "included", needsOk: s.section === "thanks", ok: false, sourceNew: null, sourceOld: null, gone: false }) });
  };
  const row = (key: string) => ({ open: openRow === key, onToggle: () => setOpenRow(openRow === key ? null : key) });
  const problem = (k: (key: string) => boolean) => data.problems.find((p) => k(p.key))?.text ?? null;
  const blocked = snap.people.filter((p) => p.issue);
  const noLogin = snap.people.filter((p) => !p.hasLogin);

  return (
    <div className="flex flex-col gap-4" data-su-editor>
      <Back href={`/email/staff-update?month=${month.slice(0, 7)}`}>Staff Update</Back>
      {data.row.holdReason && <Note tone="bad" data-su-hold="">{data.row.holdReason}</Note>}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <section aria-labelledby="su-ed-title" className={cn(suCard, "min-w-0")}>
          <header className="flex flex-wrap items-start justify-between gap-3 p-5 sm:px-7 sm:pt-6">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-charcoal/70">{data.row.kind === "correction" ? "Correction" : "Staff update"}</p>
              <h2 id="su-ed-title" className="mt-1 break-words text-2xl font-bold tracking-tight text-charcoal">{data.row.title}</h2>
              <p className="mt-1 text-[15px] text-charcoal/75">{doc.sendDate ? `Proposed send: ${weekday(doc.sendDate)} at ${clock(doc.sendTime)}` : "No send date yet"} · {snap.people.length === 1 ? "1 person" : `${snap.people.length} people`}</p>
            </div>
            <Pill data-su-status="">Draft for review</Pill>
          </header>

          <div className="divide-y divide-charcoal/10 border-y border-charcoal/10">
            <Row {...row("words")} id="words" label="Your message" on={Boolean(doc.subject && doc.intro)} summary={doc.intro || "Add a few personal lines"} warn={problem((k) => ["subject", "greeting", "blank"].includes(k))}>
              <Text label="Subject" value={doc.subject} max={150} onChange={(v) => change({ subject: v })} k="subject" />
              <Text label="Preview line" hint="Shown after the subject in an inbox." value={doc.preheader} max={200} onChange={(v) => change({ preheader: v })} k="preheader" />
              <Text label="Greeting" value={doc.greeting} max={120} onChange={(v) => change({ greeting: v })} k="greeting" />
              <Text label="A few personal lines" rows={4} value={doc.intro} max={2000} onChange={(v) => change({ intro: v })} k="intro" />
              <div className="grid gap-4 sm:grid-cols-2"><Text label="Closing line" value={doc.signoff} max={300} onChange={(v) => change({ signoff: v })} k="signoff" /><Text label="From" hint="Such as Ethan & Amy" value={doc.signoffNames} max={120} onChange={(v) => change({ signoffNames: v })} k="signoffNames" /></div>
              <label className="block"><span className={suLabel}>Private replies go to</span><select className={suField} value={doc.replyLead ?? ""} onChange={(e) => change({ replyLead: e.target.value || null })} data-su-f="replyLead"><option value="">Nobody: leave replies out</option>{managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select><span className="mt-1 block text-sm text-charcoal/70">Staff reply from My day. Only this person sees it.</span></label>
            </Row>

            <Row {...row("reviews")} id="reviews" label="Policy review" on={data.rounds.length > 0} summary={data.rounds.length ? data.rounds.map((r) => `${r.policyTitle} · ${range(r.opensOn, r.dueOn, true)}`).join("; ") : "None this month. That's fine."} warn={problem((k) => k.startsWith("round:"))}>
              {data.rounds.map((r) => (
                <div key={r.id} className="rounded-xl bg-lilac-50 p-4" data-su-round={r.policyTitle}>
                  <div className="flex flex-wrap items-start justify-between gap-2"><p className="font-semibold text-charcoal">{r.policyTitle}</p><Pill tone={r.purpose === "draft_review" ? "amber" : "green"}>{r.purpose === "draft_review" ? "Draft" : "Approved"} · Version {r.version}</Pill></div>
                  <p className="mt-1 text-sm text-charcoal/80">{r.heading && <>“{r.heading}” · </>}{dayMonth(r.opensOn)} to {dayMonth(r.dueOn)} · {r.assignees.length === 1 ? "1 person" : `${r.assignees.length} people`} asked · Led by {r.leads.map((l) => l.name.split(" ")[0]).join(" and ") || "nobody yet"}</p>
                  {r.status === "open" && <p className="mt-1 text-sm text-charcoal/80">Already open. Anyone who has signed keeps their place.</p>}
                  {r.stale && <p className="mt-2 text-sm font-medium text-status-action">{r.stale}</p>}
                  <div className="mt-2 flex flex-wrap gap-x-4">
                    {!r.stale && <button type="button" className={cn(suLink, "min-h-[44px] text-sm")} onClick={() => { setEditing(r); setDialog("review"); }} data-su-edit-round>Edit</button>}
                    <Link href={`/policies/${r.policyId}?v=${r.versionId}`} className={cn(suLink, "inline-flex min-h-[44px] items-center text-sm")} target="_blank">Open the document</Link>
                    <button type="button" className={cn(suLink, "min-h-[44px] text-sm")} disabled={busy} onClick={() => void after(() => attachReview(id, r.id, false))} data-su-remove-round>Take out</button>
                  </div>
                </div>
              ))}
              {data.openRounds.map((r) => <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-charcoal/20 p-4"><p className="text-sm text-charcoal"><span className="font-semibold">{r.policyTitle}</span>, version {r.version}, is still open. {r.counts.due} to sign by {dayMonth(r.dueOn)}.</p><button type="button" className={suSoft} disabled={busy} onClick={() => void after(() => attachReview(id, r.id, true))} data-su-attach>Include it again</button></div>)}
              {choices ? <button type="button" className={cn(suSoft, "self-start")} onClick={() => { setEditing(null); void save().then((ok) => ok && setDialog("review")); }} data-su-add-round>Add a policy review</button> : <Note tone="warn">Policies couldn&apos;t be loaded just now. Your draft is safe. Refresh the page to try again.</Note>}
            </Row>

            {shownSections.map((s) => {
              const mine = doc.items.filter((i) => i.section === s), inc = mine.filter((i) => i.state === "included"), sug = mine.filter((i) => i.state === "suggested"), gone = mine.filter((i) => i.state === "dismissed"), k = order.indexOf(s);
              return (
                <Row key={s} {...row(s)} id={s} label={SECTION_LABEL[s]} on={inc.length > 0} summary={inc.length ? inc.map((i) => i.title || i.body).join(", ") : sug.length ? `${sug.length} ${sug.length === 1 ? "suggestion" : "suggestions"}` : "Nothing this month"} count={inc.length ? sug.length : 0}
                  warn={inc.some((i) => i.sourceNew || i.gone) ? "Something changed on the calendar" : inc.some((i) => i.needsOk && !i.ok) ? "Confirm you've asked first" : s === "need" && inc.length > 3 ? "More than three changes is a lot to take in" : null}>
                  <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-charcoal/75">{SECTION_HINT[s]}</p>{inc.length > 0 && order.length > 1 && <span className="flex gap-1"><Move label={`Move ${SECTION_LABEL[s]} up`} up disabled={k <= 0} onClick={() => moveSection(s, -1)} /><Move label={`Move ${SECTION_LABEL[s]} down`} disabled={k >= order.length - 1} onClick={() => moveSection(s, 1)} /></span>}</div>
                  {inc.map((i, n) => <ItemEditor key={i.id} i={i} rooms={data.rooms} first={n === 0} last={n === inc.length - 1} onChange={(p) => setItem(i.id, p)} onMove={(by) => moveItem(i, by)} onRemove={() => (i.sourceId ? setItem(i.id, { state: "dismissed" }) : change({ items: doc.items.filter((x) => x.id !== i.id) }))} />)}
                  {sug.length > 0 && <div className="flex flex-col gap-2"><p className="text-sm font-semibold text-charcoal">Suggested</p>{sug.map((i) => <Suggested key={i.id} i={i} onAdd={() => change({ items: place(doc.items, { ...i, state: "included" }) })} onDismiss={() => setItem(i.id, { state: "dismissed" })} />)}</div>}
                  {gone.length > 0 && <details className="text-sm"><summary className={cn(suLink, "min-h-[32px] cursor-pointer")}>{gone.length} left out</summary><div className="mt-2 flex flex-col gap-2">{gone.map((i) => <Suggested key={i.id} i={i} onAdd={() => change({ items: place(doc.items, { ...i, state: "included" }) })} />)}</div></details>}
                  {s !== "outcome" && <StarterMenu starters={STARTERS.filter((x) => x.section === s)} pick={s === "extra" ? rotatingStarter(month).key : null} onAdd={addStarter} />}
                  {s === "extra" && inc.length > 1 && <p className="text-sm text-charcoal/75">One extra is usually enough for a two-minute read.</p>}
                  {(s === "date") && <p className="text-sm text-charcoal/75">Planning a cultural celebration? <Link href="/email/staff-update/settings#occasions" className={suLink}>Add it with its date confirmed</Link>, then check suggestions again.</p>}
                </Row>
              );
            })}

            <Row {...row("people")} id="people" label="Who it's for" on={snap.people.some((p) => !p.issue)} summary={`${snap.people.length} ${snap.people.length === 1 ? "person" : "people"}${blocked.length ? ` · ${blocked.length} can't be emailed yet` : ""}${noLogin.length ? ` · ${noLogin.length} without a login` : ""}`} warn={problem((k) => k === "people")}>
              <AudienceEditor a={doc.audience} data={data} onChange={(audience) => change({ audience })} />
            </Row>

            <Row {...row("send")} id="send" label="Sending" on={Boolean(doc.sendDate) && !data.sendIssue} summary={doc.sendDate ? `${weekdayLong(doc.sendDate)} at ${clock(doc.sendTime)}${doc.remindDays ? ` · reminder ${doc.remindDays} ${doc.remindDays === 1 ? "day" : "days"} before` : ""}` : "Choose a day"} warn={data.sendIssue ?? problem((k) => k === "send")}>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block"><span className={suLabel}>Send on</span><input type="date" className={suField} value={doc.sendDate ?? ""} onChange={(e) => change({ sendDate: e.target.value || null })} data-su-f="sendDate" /></label>
                <label className="block"><span className={suLabel}>At (New Zealand time)</span><input type="time" className={suField} value={doc.sendTime} onChange={(e) => e.target.value && change({ sendTime: e.target.value })} data-su-f="sendTime" /></label>
              </div>
              {data.sendIssue && <Note tone="warn" data-su-send-issue="">{data.sendIssue}</Note>}
              <label className="block"><span className={suLabel}>Reminder</span><select className={suField} value={doc.remindDays ?? ""} onChange={(e) => change({ remindDays: e.target.value ? Number(e.target.value) : null })} data-su-f="remindDays"><option value="">No reminder</option>{[2, 3, 4, 5, 7].map((n) => <option key={n} value={n}>{n} days before the sign-by date</option>)}</select><span className="mt-1 block text-sm text-charcoal/70">One private email, only to people who still need to sign. Never to anyone who has signed or is on leave.</span></label>
            </Row>
          </div>

          <footer className="flex flex-col gap-4 p-5 sm:px-7">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
              <p role="status" className="flex items-center gap-2 text-charcoal/75" data-su-save={state}>
                {state === "saving" ? "Saving…" : state === "dirty" ? "Unsaved changes" : state === "error" ? <><span className="font-medium text-status-action">Not saved.</span><button type="button" className={suLink} onClick={() => void save()} data-su-retry-save>Try again</button></> : state === "conflict" ? <span className="font-medium text-status-action">Not saved</span> : `Saved ${stamp(savedAt)}`}
              </p>
              <p className="text-charcoal/75" data-su-minutes>About {minutes} min to read{minutes > 2 ? ". Aim for two." : ""}</p>
            </div>
            {state === "conflict" && <Note tone="bad" data-su-conflict=""><p>Someone else has changed this update since you opened it. What you typed is still on screen. Copy anything you need, then load their version.</p><button type="button" className={cn(suSoft, "mt-2")} onClick={() => { dirty.current = false; setState("saved"); setError(null); void reload(); }}>Load the latest</button></Note>}
            {error && state !== "conflict" && <Note tone="bad" data-su-error="">{error}</Note>}
            {notice && <Note tone="good" data-su-notice="">{notice}</Note>}
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-x-4">
                <button type="button" className={cn(suLink, "inline-flex min-h-[44px] items-center text-sm font-semibold disabled:opacity-50")} onClick={() => setDialog("preview")} data-su-open-preview>Preview as kaiako →</button>
                <button type="button" className={cn(suLink, "inline-flex min-h-[44px] items-center text-sm font-semibold disabled:opacity-50")} disabled={busy} onClick={() => void refresh()} data-su-refresh>{busy ? "Checking…" : "Refresh suggestions"}</button>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row"><button type="button" className={suSoft} disabled={busy} onClick={() => void open("test")} data-su-test>Send test</button><button type="button" className={suPrimary} disabled={busy} onClick={() => void open("approve")} data-su-approve>Approve &amp; schedule</button></div>
            </div>
          </footer>
        </section>

        <aside className="sticky top-4 hidden xl:block" aria-label="Live preview"><PreviewPanel snap={snap} compact /></aside>
      </div>

      {dialog === "preview" && <Modal open onClose={() => setDialog(null)} title="Preview as kaiako" size="lg"><PreviewPanel snap={snap} /></Modal>}
      {dialog === "test" && <TestDialog id={id} addresses={testAddresses} onClose={() => setDialog(null)} />}
      {dialog === "approve" && <ApproveDialog data={data} canApprove={canApprove} managers={managers} onClose={() => setDialog(null)} onDone={() => { setDialog(null); void reload().then(() => router.refresh()); }} onStale={() => void reload()} />}
      {dialog === "review" && choices && <ReviewForm editionId={id} month={month} today={today} choices={choices} managers={managers} me={me} staff={data.staff} editing={editing} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); void reload(); }} />}
    </div>
  );
}

function Row({ id, label, summary, on, open, onToggle, warn, count = 0, children }: { id: string; label: string; summary: string; on: boolean; open: boolean; onToggle: () => void; warn?: string | null; count?: number; children: React.ReactNode }) {
  return (
    <div data-su-row={id}>
      <h3>
        <button type="button" aria-expanded={open} aria-controls={`su-${id}`} onClick={onToggle} className="flex min-h-[60px] w-full items-center gap-3 px-5 py-3 text-left hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal/40 sm:px-7">
          {on ? <CheckCircleIcon className="h-5 w-5 shrink-0 text-lilac-700" /> : <span aria-hidden="true" className="h-5 w-5 shrink-0 rounded-full border-2 border-charcoal/20" />}
          <span className="grid min-w-0 flex-1 gap-x-4 sm:grid-cols-[170px_minmax(0,1fr)]">
            <span className="font-semibold text-charcoal">{label}</span>
            <span className="min-w-0"><span className="block truncate text-[15px] text-charcoal/75">{summary}{count > 0 ? ` · ${count} more suggested` : ""}</span>{warn && <span className="block text-sm font-medium text-status-action">{warn}</span>}</span>
          </span>
          <ChevronDownIcon className={cn("h-4 w-4 shrink-0 text-charcoal/60 transition-transform motion-reduce:transition-none", open && "rotate-180")} />
        </button>
      </h3>
      {open && <div id={`su-${id}`} className="flex flex-col gap-4 px-5 pb-6 pt-1 sm:px-7">{children}</div>}
    </div>
  );
}

function Text({ label, hint, value, max, rows = 1, onChange, k }: { label: string; hint?: string; value: string; max: number; rows?: number; onChange: (v: string) => void; k: string }) {
  return (
    <label className="block">
      <span className={suLabel}>{label}</span>
      {rows > 1 ? <textarea className={suField} rows={rows} maxLength={max} value={value} onChange={(e) => onChange(e.target.value)} data-su-f={k} /> : <input className={suField} maxLength={max} value={value} onChange={(e) => onChange(e.target.value)} data-su-f={k} />}
      {hint && <span className="mt-1 block text-sm text-charcoal/70">{hint}</span>}
    </label>
  );
}

const Move = ({ label, up, disabled, onClick }: { label: string; up?: boolean; disabled: boolean; onClick: () => void }) => (
  <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="flex h-11 w-11 items-center justify-center rounded-lg text-charcoal/70 hover:bg-charcoal/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 disabled:opacity-30 sm:h-9 sm:w-9"><ChevronDownIcon className={cn("h-4 w-4", up && "rotate-180")} /></button>
);

const sourceLine = (i: EditItem) => (
  <p className="text-sm text-charcoal/70" data-su-source>{i.sourceLabel}{i.why ? ` · ${i.why}` : ""}{i.sourceHref && <> · <Link href={i.sourceHref} target="_blank" className={suLink}>Open</Link></>}</p>
);

function Suggested({ i, onAdd, onDismiss }: { i: EditItem; onAdd: () => void; onDismiss?: () => void }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-dashed border-charcoal/20 p-4" data-su-suggestion={i.title}>
      <div className="min-w-0 flex-1 basis-52"><p className="font-medium text-charcoal">{i.startsOn && <span className="text-lilac-700">{weekday(i.startsOn)} </span>}{i.title}{i.observedOn && <span className="text-charcoal/70"> · observed {weekday(i.observedOn)}</span>}</p>{i.body && i.section !== "date" && <p className="text-sm text-charcoal/80">{i.body}</p>}{sourceLine(i)}</div>
      <div className="flex gap-2"><button type="button" className={suSoft} onClick={onAdd} data-su-include>Include</button>{onDismiss && <button type="button" className={cn(suPlain, "px-2")} onClick={onDismiss} data-su-dismiss>Leave out</button>}</div>
    </div>
  );
}

function ItemEditor({ i, rooms, first, last, onChange, onMove, onRemove }: { i: EditItem; rooms: Array<{ id: string; name: string }>; first: boolean; last: boolean; onChange: (p: Partial<EditItem>) => void; onMove: (by: -1 | 1) => void; onRemove: () => void }) {
  const isDate = i.section === "date", n = i.sourceNew, some = i.rooms.length + i.roles.length > 0;
  const name = i.title || i.body.slice(0, 30) || "this item";
  const d = (k: "startsOn" | "endsOn" | "observedOn" | "deadline", label: string) => <label className="block"><span className={suLabel}>{label}</span><input type="date" className={suField} value={i[k] ?? ""} onChange={(e) => onChange({ [k]: e.target.value || null })} data-su-i={k} /></label>;
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-charcoal/10 p-4" data-su-item={i.title}>
      {(i.sourceLabel || i.why) && sourceLine(i)}
      {n && (
        <Note tone="warn" data-su-changed="">
          <p className="font-medium">The calendar changed since this was added.</p>
          <p>{n.startsOn_ && n.startsOn_ !== i.sourceOld?.start ? `It was ${i.sourceOld?.start ? weekday(i.sourceOld.start) : "another day"} and is now ${weekday(n.startsOn_)}. ` : ""}{n.title_ && n.title_ !== i.sourceOld?.title && i.sourceOld?.title ? `It's now called “${n.title_}”. ` : ""}{n.note !== undefined && n.note !== i.sourceOld?.note ? "Its staff note changed. " : ""}Your own words stay unless you change them.</p>
          <div className="mt-2 flex flex-wrap gap-2"><button type="button" className={suSoft} onClick={() => onChange({ accept: true, sourceNew: null, startsOn: n.startsOn_ ?? i.startsOn, endsOn: n.endsOn_ ?? null })} data-su-accept>Use the new date</button><button type="button" className={cn(suPlain, "px-2")} onClick={() => onChange({ accept: true, sourceNew: null })} data-su-keep>Keep mine</button></div>
        </Note>
      )}
      {i.gone && <Note tone="warn" data-su-gone="">This is no longer on the calendar. Take it out, or check with whoever changed it.</Note>}
      {(isDate || i.section !== "need" || i.title) && <label className="block"><span className={suLabel}>{isDate ? "What" : "Title"}</span><input className={suField} maxLength={160} value={i.title} onChange={(e) => onChange({ title: e.target.value })} data-su-i="title" /></label>}
      {isDate && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{d("startsOn", "Date")}{d("endsOn", "Until")}{d("observedOn", "Observed on")}</div>}
      <label className="block"><span className={suLabel}>{isDate ? "A short note" : "Words"}</span><textarea className={suField} rows={isDate ? 2 : 3} maxLength={1500} value={i.body} onChange={(e) => onChange({ body: e.target.value })} data-su-i="body" /></label>
      {i.needsOk && <label className="flex items-start gap-3 text-[15px] text-charcoal"><input type="checkbox" className={cn(check, "mt-0.5")} checked={i.ok} onChange={(e) => onChange({ ok: e.target.checked })} data-su-i="ok" /><span>I&apos;ve asked anyone named or quoted here, or nobody is named</span></label>}
      <details className="text-sm" open={some || Boolean(i.prep || i.lead || i.deadline) || undefined}>
        <summary className={cn(suLink, "flex min-h-[32px] w-fit cursor-pointer items-center")}>{isDate ? "Preparation, lead and who sees it" : "Who sees it"}</summary>
        <div className="mt-3 flex flex-col gap-3">
          {isDate && <div className="grid gap-3 sm:grid-cols-3"><label className="block sm:col-span-3"><span className={suLabel}>What to prepare</span><input className={suField} maxLength={300} value={i.prep ?? ""} onChange={(e) => onChange({ prep: e.target.value || null })} data-su-i="prep" /></label><label className="block sm:col-span-2"><span className={suLabel}>Lead</span><input className={suField} maxLength={120} value={i.lead ?? ""} onChange={(e) => onChange({ lead: e.target.value || null })} data-su-i="lead" /></label>{d("deadline", "Ready by")}</div>}
          <fieldset><legend className={suLabel}>Only for</legend><div className="flex flex-wrap gap-2">{rooms.map((r) => <Chip key={r.id} on={i.rooms.includes(r.id)} onChange={(v) => onChange({ rooms: v ? [...i.rooms, r.id] : i.rooms.filter((x) => x !== r.id) })}>{r.name}</Chip>)}{ROLE_TAGS.map((r) => <Chip key={r.key} on={i.roles.includes(r.key)} onChange={(v) => onChange({ roles: v ? [...i.roles, r.key] : i.roles.filter((x) => x !== r.key) })}>{r.label}</Chip>)}</div><p className="mt-1 text-charcoal/70">{some ? "Only these people see it." : "Everyone sees it unless you choose."}</p></fieldset>
        </div>
      </details>
      <div className="flex items-center justify-between"><button type="button" className={cn(suLink, "min-h-[44px] text-sm")} onClick={onRemove} data-su-remove>{i.sourceId ? "Leave out" : "Remove"}</button><span className="flex gap-1"><Move label={`Move ${name} up`} up disabled={first} onClick={() => onMove(-1)} /><Move label={`Move ${name} down`} disabled={last} onClick={() => onMove(1)} /></span></div>
    </div>
  );
}

const Chip = ({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) => (
  <label className={cn("inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border px-3.5 text-sm font-medium focus-within:ring-2 focus-within:ring-charcoal/40 sm:min-h-[36px]", on ? "border-lilac-700 bg-lilac-100 text-lilac-700" : "border-charcoal/15 bg-white text-charcoal")}><input type="checkbox" className="sr-only" checked={on} onChange={(e) => onChange(e.target.checked)} />{children}</label>
);

function StarterMenu({ starters, pick, onAdd }: { starters: Starter[]; pick: string | null; onAdd: (s: Starter) => void }) {
  const [open, setOpen] = useState(false);
  const list = pick ? [...starters].sort((a, b) => Number(b.key === pick) - Number(a.key === pick)) : starters;
  if (starters.length === 1) return <button type="button" className={cn(suSoft, "self-start")} onClick={() => onAdd(starters[0])} data-su-starter={starters[0].key}>{starters[0].label}</button>;
  return (
    <div>
      <button type="button" className={suSoft} aria-expanded={open} onClick={() => setOpen(!open)} data-su-starters>Add an idea</button>
      {open && <ul className="mt-2 grid gap-2 sm:grid-cols-2">{list.map((s) => <li key={s.key}><button type="button" className="h-full w-full rounded-xl border border-charcoal/10 p-3 text-left hover:border-lilac-400 hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40" onClick={() => { onAdd(s); setOpen(false); }} data-su-starter={s.key}><span className="block font-medium text-charcoal">{s.label}{s.key === pick && <span className="ml-2 text-xs font-semibold text-lilac-700">This month&apos;s idea</span>}</span><span className="block text-sm text-charcoal/70">{s.hint}</span></button></li>)}</ul>}
    </div>
  );
}

function AudienceEditor({ a, data, onChange }: { a: Audience; data: EditionData; onChange: (a: Audience) => void }) {
  const flip = (k: "rooms" | "roles" | "relievers" | "include" | "exclude", v: string, on: boolean) => onChange({ ...a, [k]: on ? [...a[k], v] : a[k].filter((x) => x !== v) });
  const relievers = data.staff.filter((s) => s.relief), others = data.staff.filter((s) => !s.relief), people = data.snapshot.people, got = new Set(people.map((p) => p.staffId));
  return (
    <>
      <fieldset className="flex flex-col">
        <legend className="sr-only">Who receives it</legend>
        <label className="flex min-h-[44px] items-center gap-3 text-[15px]"><input type="radio" name="su-aud" className={check} checked={a.mode === "all"} onChange={() => onChange({ ...a, mode: "all" })} data-su-aud="all" />All active staff</label>
        <label className="flex min-h-[44px] items-center gap-3 text-[15px]"><input type="radio" name="su-aud" className={check} checked={a.mode === "selected"} onChange={() => onChange({ ...a, mode: "selected" })} data-su-aud="selected" />Chosen rooms, roles or people</label>
      </fieldset>
      {a.mode === "selected" && (
        <>
          <div><p className={suLabel}>Rooms and roles</p><div className="flex flex-wrap gap-2">{data.rooms.map((r) => <Chip key={r.id} on={a.rooms.includes(r.id)} onChange={(v) => flip("rooms", r.id, v)}>{r.name}</Chip>)}{ROLE_TAGS.filter((r) => r.key !== "reliever").map((r) => <Chip key={r.key} on={a.roles.includes(r.key)} onChange={(v) => flip("roles", r.key, v)}>{r.label}</Chip>)}</div><p className="mt-1 text-sm text-charcoal/70">Uses each person&apos;s own room and the published roster around this month. Nobody gets two.</p></div>
          <div><p className={suLabel}>And these people</p><div className="flex flex-wrap gap-2">{others.map((s) => <Chip key={s.id} on={a.include.includes(s.id)} onChange={(v) => flip("include", s.id, v)}>{s.name}</Chip>)}</div></div>
        </>
      )}
      {relievers.length > 0 && <div><p className={suLabel}>Relievers</p><div className="flex flex-wrap gap-2">{relievers.map((s) => <Chip key={s.id} on={a.relievers.includes(s.id) || a.include.includes(s.id)} onChange={(v) => onChange({ ...a, relievers: v ? [...a.relievers, s.id] : a.relievers.filter((x) => x !== s.id), include: a.mode === "selected" ? (v ? [...a.include, s.id] : a.include.filter((x) => x !== s.id)) : a.include.filter((x) => x !== s.id) })}>{s.name}</Chip>)}</div><p className="mt-1 text-sm text-charcoal/70">Relievers are left out unless you choose them.</p></div>}
      <div className="overflow-hidden rounded-xl border border-charcoal/10">
        <p className="bg-charcoal/[0.03] px-4 py-2 text-sm font-semibold text-charcoal">{people.length} receiving it</p>
        <ul className="max-h-72 divide-y divide-charcoal/10 overflow-auto" data-su-people>
          {people.map((p) => (
            <li key={p.staffId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm" data-su-person={p.name}>
              <span className="min-w-0"><span className="font-medium text-charcoal">{p.name}</span>{p.issue ? <span className="block text-status-action">{p.issue}. <Link href={`/staff/${p.staffId}`} target="_blank" className={suLink}>Fix it</Link></span> : <span className="block break-all text-charcoal/70">{p.email}</span>}{!p.hasLogin && <span className="block text-charcoal/70">No Earlydesk login: plan a paper copy or a conversation</span>}</span>
              <span className="flex items-center gap-3">{data.rounds.length > 0 && <span className="text-charcoal/70">{Object.keys(p.assigned).length ? `${Object.keys(p.assigned).length} to sign` : "No review"}</span>}<button type="button" className={cn(suLink, "min-h-[40px]")} onClick={() => flip("exclude", p.staffId, true)} aria-label={`Leave out ${p.name}`}>Leave out</button></span>
            </li>
          ))}
        </ul>
      </div>
      {a.exclude.length > 0 && <div data-su-excluded><p className={suLabel}>Left out</p><div className="flex flex-wrap gap-2">{a.exclude.map((x) => data.staff.find((s) => s.id === x)).filter((s): s is NonNullable<typeof s> => Boolean(s) && !got.has(s!.id)).map((s) => <button key={s.id} type="button" className="inline-flex min-h-[44px] items-center rounded-full border border-charcoal/15 px-3.5 text-sm sm:min-h-[36px]" onClick={() => flip("exclude", s.id, false)}>{s.name}<span className="ml-2 font-medium text-lilac-700">Add back</span></button>)}</div></div>}
    </>
  );
}

function TestDialog({ id, addresses, onClose }: { id: string; addresses: string[]; onClose: () => void }) {
  const [to, setTo] = useState(addresses[0] ?? ""), [busy, setBusy] = useState(false), [res, setRes] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <Modal open onClose={onClose} title="Send a test">
      <div className="flex flex-col gap-4">
        <p className="text-[15px] text-charcoal">It uses a made-up name and sample links. Nobody gets a task, nothing is signed, and it isn&apos;t counted as sent.</p>
        {addresses.length ? <label className="block"><span className={suLabel}>Send it to</span><select className={suField} value={to} onChange={(e) => setTo(e.target.value)} data-su-test-to>{addresses.map((a) => <option key={a}>{a}</option>)}</select></label> : <Note tone="warn">No manager or admin login has an email address to test with.</Note>}
        {res && <Note tone={res.ok ? "good" : "bad"} data-su-test-result={res.ok ? "ok" : "error"}>{res.text}</Note>}
        <div className="flex justify-end gap-2"><button type="button" className={suSoft} onClick={onClose}>{res?.ok ? "Done" : "Cancel"}</button>{!res?.ok && <button type="button" className={suPrimary} disabled={busy || !to} onClick={async () => { setBusy(true); const r = await sendUpdateTest(id, to).catch(() => ({ ok: false as const, error: "The test couldn't be sent. Try again." })); setRes(r.ok ? { ok: true, text: `Test sent to ${r.to}.` } : { ok: false, text: r.error }); setBusy(false); }} data-su-test-send>{busy ? "Sending…" : "Send test"}</button>}</div>
      </div>
    </Modal>
  );
}

/** Everything that will be sent, to whom and when: read from what's saved, not from the screen. */
function ApproveDialog({ data, canApprove, managers, onClose, onDone, onStale }: { data: EditionData; canApprove: boolean; managers: Manager[]; onClose: () => void; onDone: () => void; onStale: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [problems, setProblems] = useState<string[]>([]);
  const s = data.snapshot, going = s.people.filter((p) => !p.issue), not = s.people.filter((p) => p.issue), noLogin = s.people.filter((p) => !p.hasLogin), when = data.row.sendDate ? `${weekdayLong(data.row.sendDate)} at ${clock(data.row.sendTime)}` : "";
  const todo = problems.length ? problems : data.problems.map((p) => p.text);
  const approvers = managers.filter((m) => m.canApprove).map((m) => m.name);
  const line = (t: string, v: React.ReactNode) => <div className="grid gap-x-4 gap-y-0.5 py-3 sm:grid-cols-[130px_minmax(0,1fr)]"><dt className="text-sm font-semibold text-charcoal">{t}</dt><dd className="min-w-0 break-words text-[15px] text-charcoal/85">{v}</dd></div>;
  return (
    <Modal open onClose={() => (busy ? undefined : onClose())} title={canApprove ? "Approve and schedule" : "Ready to approve"} size="lg">
      <div className="flex flex-col gap-4" data-su-approve-dialog>
        {todo.length > 0 && <Note tone="bad" data-su-problems=""><p className="font-medium">Sort these out first:</p><ul className="mt-1 list-disc pl-5">{Array.from(new Set(todo)).map((t) => <li key={t}>{t}</li>)}</ul></Note>}
        <dl className="divide-y divide-charcoal/10 border-y border-charcoal/10">
          {line("Update", <><strong>{s.edition.subject || "No subject"}</strong><br />From {s.edition.signoffNames || "nobody yet"}</>)}
          {line("Sends", <span data-su-approve-when>{when ? `${when}, New Zealand time` : "No date chosen"}</span>)}
          {line("Goes to", <span data-su-approve-people>{going.length} {going.length === 1 ? "person" : "people"}, one private email each: {going.map((p) => p.name).join(", ") || "nobody"}</span>)}
          {not.length > 0 && line("Not emailed", <span data-su-approve-not>{not.map((p) => `${p.name} (${p.issue!.charAt(0).toLowerCase()}${p.issue!.slice(1)})`).join("; ")}. {not.some((p) => p.hasLogin) ? "It's still in My day for those with a login." : ""}</span>)}
          {noLogin.length > 0 && line("No login", `${noLogin.map((p) => p.name).join(", ")}. Plan a paper copy or a conversation: they can't sign online.`)}
          {data.audience.exclude.length > 0 && line("Left out", data.audience.exclude.map((x) => data.staff.find((p) => p.id === x)?.name).filter(Boolean).join(", "))}
          {line("To sign", s.rounds.length ? <ul className="flex flex-col gap-1" data-su-approve-rounds>{s.rounds.map((r) => <li key={r.id}><strong>{r.policyTitle}</strong>, {r.purpose === "draft_review" ? "draft" : "approved"} version {r.version}. Opens {dayMonth(r.opensOn)}, sign by {dayMonth(r.dueOn)}, feedback until {dayMonth(r.feedbackUntil)}. {s.people.filter((p) => p.assigned[r.id]).length} asked. Replies go to {r.leads.map((l) => l.name).join(" and ")}.</li>)}</ul> : "No policy review this time")}
          {line("Also in it", s.items.length ? s.items.map((i) => i.title || i.body.slice(0, 50)).join(", ") : "Nothing else")}
          {line("Reminder", s.edition.remindDays && s.rounds.length ? s.rounds.map((r) => `${weekday(addDays(r.dueOn, -s.edition.remindDays!))}, to anyone who hasn't signed ${r.policyTitle}`).join("; ") : "None")}
        </dl>
        <p className="text-sm text-charcoal/75">This approves these exact words, people and versions. If a date or policy changes before it sends, it&apos;s held and you&apos;re asked again. Approving this doesn&apos;t approve a policy.</p>
        {!canApprove && <Note data-su-cant="">You can prepare this, but {approvers.length ? `${approvers.join(" or ")} needs` : "an admin needs"} to approve it. Your draft is saved.</Note>}
        {error && <Note tone="bad" data-su-approve-error="">{error}</Note>}
        <div className="flex flex-wrap justify-end gap-2"><button type="button" className={suSoft} onClick={onClose} disabled={busy}>Keep editing</button>
          {canApprove && <button type="button" className={suPrimary} disabled={busy || data.problems.length > 0 || !data.fingerprint} data-su-approve-go onClick={async () => {
            setBusy(true); setError(null);
            const r = await approveUpdate(data.row.id, data.row.version, data.fingerprint!).catch(() => ({ ok: false as const, error: "It wasn't approved. Check your connection and try again." }));
            setBusy(false);
            if (r.ok) return onDone();
            setError(r.error); setProblems(("problems" in r && r.problems) || []); onStale();
          }}>{busy ? "Approving…" : when ? `Approve for ${weekday(data.row.sendDate!)}, ${clock(data.row.sendTime)}` : "Approve"}</button>}
        </div>
      </div>
    </Modal>
  );
}

/** An approved or sent update, exactly as approved. */
function ApprovedView({ data, canCancel, onCancelled }: { data: EditionData; canCancel: boolean; onCancelled: () => void }) {
  const [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const e = data.row, at = e.sendAt ? nzParts(e.sendAt) : null;
  return (
    <div className="flex flex-col gap-4" data-su-approved={e.status}>
      <Back href={`/email/staff-update?month=${e.month.slice(0, 7)}`}>Staff Update</Back>
      <section className={cn(suCard, "flex flex-wrap items-start justify-between gap-4 p-5 sm:p-7")}>
        <div className="min-w-0"><Pill tone="green">{e.status === "scheduled" ? "Approved and scheduled" : "Sent"}</Pill><h2 className="mt-2 break-words text-2xl font-bold tracking-tight text-charcoal">{e.subject}</h2>
          <p className="mt-1 text-[15px] text-charcoal/75">{e.status === "scheduled" && at ? `Sends ${weekdayLong(at.date)} at ${clock(at.time)}, New Zealand time` : `Sent ${stamp(e.publishedAt!)}`}. Approved by {e.approvedBy}. {data.snapshot.people.length} people.</p></div>
        {canCancel ? <button type="button" className={suSoft} onClick={() => setSure(true)} data-su-cancel>Cancel schedule &amp; edit</button> : <Link href={`/email/staff-update/${e.id}/responses`} className={suPrimary}>View responses</Link>}
      </section>
      <div className="mx-auto w-full max-w-3xl"><PreviewPanel snap={data.snapshot} /></div>
      {sure && <Modal open onClose={() => setSure(false)} title="Cancel the schedule?"><div className="flex flex-col gap-4"><p className="text-[15px] text-charcoal">It goes back to a draft and won&apos;t send. Once you&apos;ve made changes, it needs approving again.</p>{error && <Note tone="bad">{error}</Note>}<div className="flex justify-end gap-2"><button type="button" className={suSoft} onClick={() => setSure(false)}>Keep it scheduled</button><button type="button" className={suPrimary} disabled={busy} data-su-cancel-go onClick={async () => { setBusy(true); const r = await cancelUpdate(e.id, e.version); setBusy(false); if (!r.ok) return setError(r.error); setSure(false); onCancelled(); }}>{busy ? "Cancelling…" : "Cancel schedule & edit"}</button></div></div></Modal>}
    </div>
  );
}
