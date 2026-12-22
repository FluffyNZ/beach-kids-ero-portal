"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { publishHandbook, restoreHandbookDraft, saveHandbookDraft, unpublishHandbook } from "@/lib/actions/handbook";
import { cleanHandbook } from "@/lib/handbook/content";
import { handbookDocument } from "@/lib/handbook/document";
import { cn } from "@/lib/utils";

const PUBLIC_URL = "https://earlydesk.nz/handbook";
const box = "rounded-2xl border border-charcoal/10 bg-white px-5 py-4";
const field = "w-full rounded-xl border border-charcoal/15 px-3 py-2 text-sm";
const h2 = "text-sm font-semibold text-charcoal";
const hint = "text-xs text-charcoal/70";
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const nzDate = (iso: string) => { try { return new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "long", year: "numeric", timeZone: "Pacific/Auckland" }).format(new Date(iso)); } catch { return ""; } };
// What a reader sees, without the date stamp: for "is the draft the same as what's published?"
const shown = (v: unknown) => { const c = cleanHandbook(v, null, "beach-kids"); if (!c) return ""; const { updated: _u, ...rest } = c; return JSON.stringify(rest); };

/** What a New Zealand centre's handbook is expected to cover (licensing criterion GMA102), checked in the draft's own words. */
function readiness(d: any): Array<{ label: string; ok: boolean }> {
  const words = JSON.stringify(d?.topics ?? []).toLowerCase();
  const fees = JSON.stringify((d?.topics ?? []).find((t: any) => t?.id === "fees")?.blocks ?? []);
  return [
    { label: "Opening hours", ok: /opening hours/.test(words) },
    // Any dollar amount counts, so a price change is just an edit.
    { label: "Standard session fees in Fees & help with costs", ok: /\$\s?\d/.test(fees) },
    { label: "How to get the current fee schedule", ok: /fee schedule/.test(words) },
    { label: "The complaints procedure", ok: /complaint/.test(words) },
    { label: "The Education Review Office's contact details", ok: /0800 376 800|ero\.govt\.nz/.test(words) },
    { label: "Where to find the regulations, licensing criteria and our ERO report", ok: /legislation\.govt\.nz/.test(words) && /ero report/.test(words) },
  ];
}

export type HandbookEditorProps = {
  id: string; version: number; draft: any; draftIsStarter: boolean; draftSavedAt: string | null;
  published: { id: string; content: unknown; at: string } | null;
  history: Array<{ id: string; at: string; note: string | null; live: boolean }>;
};

export function HandbookEditor(props: HandbookEditorProps) {
  const router = useRouter();
  const [draft, setDraft] = useState<any>(() => clone(props.draft));
  const [saved, setSaved] = useState<string>(() => JSON.stringify(props.draft));
  const [version, setVersion] = useState(props.version);
  const [topic, setTopic] = useState<string>(props.draft?.topics?.[0]?.id ?? "");
  const [tab, setTab] = useState<"content" | "publish" | "share">("content");
  const [checked, setChecked] = useState(false);
  const [note, setNote] = useState("");
  const [takeDown, setTakeDown] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, start] = useTransition();
  const unsaved = JSON.stringify(draft) !== saved;
  const neverSaved = props.draftIsStarter && !unsaved && saved === JSON.stringify(props.draft);
  const differs = !props.published || shown(draft) !== shown(props.published.content);
  const clean = useMemo(() => cleanHandbook(draft, new Date().toISOString(), "beach-kids"), [draft]);
  const preview = useMemo(() => (clean ? handbookDocument(clean, "preview") : ""), [clean]);
  const set = (fn: (d: any) => void) => setDraft((d: any) => { const n = clone(d); fn(n); return n; });
  const t = draft.topics?.find((x: any) => x.id === topic) ?? null;
  const ti = draft.topics?.findIndex((x: any) => x.id === topic) ?? -1;
  const report = (r: { ok: boolean; error?: string; note?: string }, ok: string) => setMsg(r.ok ? { text: r.note ?? ok, error: false } : { text: r.error ?? "Something went wrong.", error: true });

  const save = () => start(async () => {
    setMsg(null);
    const r = await saveHandbookDraft({ id: props.id, version, draft });
    report(r as any, "Draft saved. Nothing public has changed.");
    if (r.ok) { setVersion(r.version); setSaved(JSON.stringify(draft)); router.refresh(); }
  });

  const text = (label: string, value: string, onChange: (v: string) => void, opts: { area?: boolean; max?: number; attr?: string } = {}) => (
    <label className="flex flex-col gap-1 text-xs text-charcoal/70">{label}
      {opts.area
        ? <textarea className={cn(field, "min-h-[4.5rem]")} maxLength={opts.max ?? 3000} value={value ?? ""} onChange={(e) => onChange(e.target.value)} {...(opts.attr ? { [opts.attr]: "" } : {})} />
        : <input className={field} maxLength={opts.max ?? 200} value={value ?? ""} onChange={(e) => onChange(e.target.value)} {...(opts.attr ? { [opts.attr]: "" } : {})} />}
    </label>
  );
  const list = (label: string, items: string[], onChange: (v: string[]) => void) => (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-charcoal/70">{label}</span>
      {items.map((it, i) => (
        <div key={i} className="flex gap-2">
          <input className={field} maxLength={600} value={it} onChange={(e) => onChange(items.map((x, n) => (n === i ? e.target.value : x)))} />
          <button type="button" className="btn-ghost min-h-[36px] px-2 text-xs" onClick={() => onChange(items.filter((_x, n) => n !== i))} aria-label={`Remove ${label.toLowerCase()} ${i + 1}`}>Remove</button>
        </div>
      ))}
      {items.length < 30 && <button type="button" className="btn-ghost min-h-[36px] self-start px-2 text-xs" onClick={() => onChange([...items, ""])}>Add a line</button>}
    </div>
  );
  const block = (b: any, bi: number) => {
    const upd = (fn: (x: any) => void) => set((d) => fn(d.topics[ti].blocks[bi]));
    switch (b.type) {
      case "lead": return text("Opening line", b.text, (v) => upd((x) => { x.text = v; }), { area: true, max: 600 });
      case "text": return text("Paragraph", b.text, (v) => upd((x) => { x.text = v; }), { area: true });
      case "note": return <div className="flex flex-col gap-2">{text("Note heading", b.title, (v) => upd((x) => { x.title = v; }))}{text("Note", b.text, (v) => upd((x) => { x.text = v; }), { area: true, max: 2000 })}</div>;
      case "details": return (
        <div className="flex flex-col gap-2">
          {text("Heading families tap to open", b.summary, (v) => upd((x) => { x.summary = v; }))}
          {b.text !== undefined && text("Words", b.text, (v) => upd((x) => { x.text = v; }), { area: true })}
          {Array.isArray(b.items) && list("Points", b.items, (v) => upd((x) => { x.items = v; }))}
          {b.after !== undefined && text("After the points", b.after, (v) => upd((x) => { x.after = v; }), { area: true })}
        </div>
      );
      case "checklist": return <div className="flex flex-col gap-2">{text("Checklist heading", b.title, (v) => upd((x) => { x.title = v; }))}{list("Items", b.items ?? [], (v) => upd((x) => { x.items = v; }))}</div>;
      case "rooms": return (
        <div className="flex flex-col gap-3">{(b.rooms ?? []).map((r: any, ri: number) => (
          <div key={ri} className="flex flex-col gap-2 rounded-xl bg-[#f5f3ee] p-3">
            {text("Room", r.name, (v) => upd((x) => { x.rooms[ri].name = v; }))}
            {text("Who it's for", r.who ?? "", (v) => upd((x) => { x.rooms[ri].who = v; }))}
            {text("About the room", r.text, (v) => upd((x) => { x.rooms[ri].text = v; }), { area: true })}
          </div>
        ))}</div>
      );
      case "links": return (
        <div className="flex flex-col gap-2">{text("Heading", b.title, (v) => upd((x) => { x.title = v; }))}{(b.links ?? []).map((l: any, li: number) => (
          <div key={li} className="flex flex-col gap-2 rounded-xl bg-[#f5f3ee] p-3">
            {text("Link name", l.label, (v) => upd((x) => { x.links[li].label = v; }))}
            {text("What it's for", l.text, (v) => upd((x) => { x.links[li].text = v; }))}
            {text("Address (https:// only)", l.href, (v) => upd((x) => { x.links[li].href = v; }), { max: 500 })}
          </div>
        ))}</div>
      );
      case "directory": return (
        <div className="flex flex-col gap-2">{text("Heading families tap to open", b.summary, (v) => upd((x) => { x.summary = v; }))}{(b.rows ?? []).map((r: any, ri: number) => (
          <div key={ri} className="grid grid-cols-1 gap-2 rounded-xl bg-[#f5f3ee] p-3 sm:grid-cols-[10rem_1fr]">
            {text("Name", r.label, (v) => upd((x) => { x.rows[ri].label = v; }))}
            {text("Details", r.text, (v) => upd((x) => { x.rows[ri].text = v; }), { area: true, max: 1200 })}
          </div>
        ))}</div>
      );
      case "facts": return (
        <div className="flex flex-col gap-2">{text("Heading (optional)", b.title, (v) => upd((x) => { x.title = v; }))}{(b.rows ?? []).map((r: any, ri: number) => (
          <div key={ri} className="grid grid-cols-1 gap-2 rounded-xl bg-[#f5f3ee] p-3 sm:grid-cols-[10rem_1fr]">
            {text("Name", r.label, (v) => upd((x) => { x.rows[ri].label = v; }))}
            {text("Details", r.text, (v) => upd((x) => { x.rows[ri].text = v; }), { max: 600 })}
          </div>
        ))}</div>
      );
      case "contact": return <p className={hint}>Call, text and email buttons, from the contact details.</p>;
      default: return null;
    }
  };

  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,30rem)_minmax(0,1fr)]" data-handbook-editor>
      <div className="flex flex-col gap-4">
        <section className={box} data-handbook-status>
          <p className="text-sm text-charcoal">
            {props.published ? <>Published {nzDate(props.published.at)} at <span className="font-medium">{PUBLIC_URL.replace("https://", "")}</span>.</> : <>Not published. The public address shows nothing until you publish.</>}
          </p>
          <p className={cn(hint, "mt-1")} data-handbook-draft-state>
            {unsaved ? "You have changes that aren't saved." : neverSaved ? "This is the starting wording. Nothing has been saved yet." : props.published && !differs ? "The draft is the same as what's published." : "The saved draft has changes that aren't published yet."}
          </p>
          <p className={cn(hint, "mt-1")}>Anyone with the link can read this handbook. You can include standard centre fees. Keep children&apos;s details, staff personal details, individual family charges, discounts, balances and codes private.</p>
        </section>

        <div className="flex gap-1.5" role="tablist">
          {(["content", "publish", "share"] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={cn("rounded-full px-3.5 py-1.5 text-sm font-medium", tab === k ? "bg-charcoal text-white" : "bg-white text-charcoal ring-1 ring-charcoal/15")} onClick={() => setTab(k)} data-handbook-tab={k}>
              {k === "content" ? "Wording" : k === "publish" ? "Publish" : "Link & QR code"}
            </button>
          ))}
        </div>

        {tab === "content" && (
          <>
            <section className={cn(box, "flex flex-col gap-3")} data-handbook-home>
              <h2 className={h2}>Home screen</h2>
              {text("Small heading", draft.home.eyebrow, (v) => set((d) => { d.home.eyebrow = v; }), { max: 80 })}
              {text("Greeting", draft.home.title, (v) => set((d) => { d.home.title = v; }), { max: 120, attr: "data-handbook-title" })}
              {text("Opening line", draft.home.lead, (v) => set((d) => { d.home.lead = v; }), { area: true, max: 300 })}
              {text("Heading above the topics", draft.home.listTitle, (v) => set((d) => { d.home.listTitle = v; }), { max: 80 })}
            </section>
            <section className={cn(box, "flex flex-col gap-3")} data-handbook-contact>
              <h2 className={h2}>Contact details</h2>
              {text("Centre name", draft.centre.name, (v) => set((d) => { d.centre.name = v; }), { max: 120 })}
              {text("Phone (for Call)", draft.centre.phone, (v) => set((d) => { d.centre.phone = v; }), { max: 40 })}
              {text("Mobile (for Text, optional)", draft.centre.text, (v) => set((d) => { d.centre.text = v; }), { max: 40 })}
              {text("Email", draft.centre.email, (v) => set((d) => { d.centre.email = v; }), { max: 200 })}
              {text("Street address", draft.centre.address, (v) => set((d) => { d.centre.address = v; }), { max: 200 })}
              {text("Map link (https:// only)", draft.centre.mapsUrl, (v) => set((d) => { d.centre.mapsUrl = v; }), { max: 500 })}
            </section>
            <section className={cn(box, "flex flex-col gap-3")} data-handbook-topics>
              <h2 className={h2}>Topics</h2>
              <select className={field} value={topic} onChange={(e) => setTopic(e.target.value)} data-handbook-topic-pick>
                {(draft.topics ?? []).map((x: any) => <option key={x.id} value={x.id}>{x.title}</option>)}
              </select>
              {t && (
                <div className="flex flex-col gap-3" data-handbook-topic={t.id}>
                  {text("Topic title", t.title, (v) => set((d) => { d.topics[ti].title = v; }), { max: 120 })}
                  {t.blocks.map((b: any, bi: number) => <div key={bi} className="border-t border-charcoal/10 pt-3" data-handbook-block={b.type}>{block(b, bi)}</div>)}
                </div>
              )}
            </section>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-primary min-h-[44px]" disabled={pending || !clean || (!unsaved && !neverSaved)} onClick={save} data-handbook-save>{pending ? "Saving…" : "Save draft"}</button>
              {!clean && <span className="text-sm text-charcoal" role="alert">It needs the centre&apos;s name, a phone number, a greeting and some topic wording.</span>}
            </div>
          </>
        )}

        {tab === "publish" && (
          <section className={cn(box, "flex flex-col gap-3")} data-handbook-publish>
            <h2 className={h2}>Before you publish</h2>
            <ul className="flex flex-col gap-1 text-sm text-charcoal/80" data-handbook-checks>
              {readiness(draft).map((c) => <li key={c.label} data-ready={c.ok ? "yes" : "no"}>{c.ok ? "✓" : "●"} {c.label}{c.ok ? "" : " still needs adding."}</li>)}
            </ul>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-600" checked={checked} onChange={(e) => setChecked(e.target.checked)} data-handbook-checked />
              <span>I&apos;ve checked that any prices are standard centre fees. There are no children&apos;s details, personal staff details beyond approved names and roles, individual family charges, codes or other private information.</span>
            </label>
            {text("A note for the history (optional)", note, setNote, { max: 500 })}
            {unsaved && <p className="text-sm text-charcoal" data-handbook-save-first>Save your changes first. Only the saved draft can be published.</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary min-h-[44px]" disabled={pending || unsaved || neverSaved || !checked || !differs} data-handbook-publish-go
                onClick={() => start(async () => { setMsg(null); const r = await publishHandbook({ id: props.id, version, note, checked }); report(r as any, "Published."); if (r.ok) { setVersion(r.version); setChecked(false); setNote(""); router.refresh(); } })}>
                {props.published ? "Publish these changes" : "Publish"}
              </button>
              {props.published && !takeDown && <button type="button" className="btn-ghost min-h-[44px]" onClick={() => setTakeDown(true)} data-handbook-takedown>Take it down</button>}
            </div>
            {!differs && props.published && <p className={hint}>Nothing to publish: the saved draft is what families already see.</p>}
            {takeDown && (
              <div className="rounded-xl bg-status-actionBg px-3 py-2 text-sm text-charcoal" data-handbook-takedown-confirm>
                <p>The public link and QR code will say the handbook isn&apos;t available until you publish again. Every version is kept.</p>
                <div className="mt-2 flex gap-2">
                  <button type="button" className="btn-primary min-h-[40px]" disabled={pending} data-handbook-takedown-go
                    onClick={() => start(async () => { const r = await unpublishHandbook({ id: props.id, version }); report(r as any, "Taken down."); if (r.ok) { setVersion(r.version); setTakeDown(false); router.refresh(); } })}>Take it down</button>
                  <button type="button" className="btn-ghost min-h-[40px]" onClick={() => setTakeDown(false)}>Keep it up</button>
                </div>
              </div>
            )}
            <h2 className={cn(h2, "mt-2")}>Published versions</h2>
            {props.history.length === 0 ? <p className={hint}>None yet.</p> : (
              <ul className="flex flex-col divide-y divide-charcoal/10 text-sm" data-handbook-history>
                {props.history.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>{nzDate(v.at)}{v.live ? <span className="ml-2 rounded-full bg-status-readyBg px-2 py-0.5 text-xs">Live</span> : null}{v.note ? <span className="block text-xs text-charcoal/70">{v.note}</span> : null}</span>
                    <button type="button" className="btn-ghost min-h-[36px] px-2 text-xs" disabled={pending || unsaved}
                      onClick={() => start(async () => { const r = await restoreHandbookDraft({ id: props.id, version, from: v.id }); report(r as any, "Copied into the draft."); if (r.ok) { setVersion(r.version); router.refresh(); } })}>Copy into draft</button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {tab === "share" && (
          <section className={cn(box, "flex flex-col gap-3")} data-handbook-share>
            <h2 className={h2}>Public link</h2>
            <p className="font-mono text-sm text-charcoal" data-handbook-url>{PUBLIC_URL}</p>
            <p className={hint}>The same address every time, so a link you&apos;ve sent or a printed sign keeps working after each update.</p>
            <h2 className={h2}>QR code for the foyer</h2>
            {props.published ? (
              <div className="flex flex-wrap items-start gap-4" data-handbook-qr>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/handbook-assets/handbook-qr.svg" alt={`QR code for ${PUBLIC_URL}`} className="h-40 w-40 rounded-xl border border-charcoal/10 bg-white p-2" />
                <a href="/handbook-assets/handbook-qr.png" download="beach-kids-handbook-qr.png" className="btn-secondary min-h-[40px]" data-handbook-qr-download>Download QR code</a>
              </div>
            ) : <p className="text-sm text-charcoal/70" data-handbook-no-qr>Publish the handbook first. A QR code is never made for a draft.</p>}
            <h2 className={h2}>Words for an email or text</h2>
            <p className="rounded-xl bg-[#f5f3ee] px-3 py-2 text-sm text-charcoal" data-handbook-words>Here&apos;s our whānau handbook with everything you need for your first days: {PUBLIC_URL}</p>
            <p className={hint}>Copy these into your own message. Nothing is sent from here.</p>
          </section>
        )}
        {msg && <p role={msg.error ? "alert" : "status"} className="text-sm text-charcoal" data-handbook-msg>{msg.text}</p>}
      </div>

      <section className={cn(box, "flex flex-col gap-2 xl:sticky xl:top-4")} data-handbook-preview>
        <p className={hint}>Preview of the draft, as families would see it on a phone.</p>
        {preview ? <iframe title="Handbook preview" className="mx-auto h-[720px] w-full max-w-[420px] rounded-2xl border border-charcoal/10 bg-white" srcDoc={preview} sandbox="allow-scripts" data-handbook-preview-frame /> : <p className="text-sm text-charcoal">Nothing to preview until the draft has a name, phone number, greeting and topic wording.</p>}
      </section>
    </div>
  );
}
