"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { decideSuggestion, saveWork } from "@/lib/actions/growth";
import { CalendarIcon, CapIcon, ChatIcon, CheckCircleIcon, ChevronRightIcon, CloseIcon, DocumentIcon, LinkIcon, LockIcon, SearchIcon } from "@/components/icons";
import { WORK_TYPE_LABEL, nzDateLong } from "@/lib/growth/constants";
import { suggestTags } from "@/lib/growth/suggest";
import type { LinkSource } from "@/lib/growth/sources";
import { cn } from "@/lib/utils";

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(16).padStart(8, "0")}-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, "0")}`);
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Stage 5: pick an existing record and say what you tried. The original
 * keeps its own access settings; only the reference and your note are saved. */
export function LinkExisting({ sources, cycleId, staffName, cycleTitle, today }: { sources: LinkSource[]; cycleId: string; staffName: string; cycleTitle: string; today: string }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<LinkSource | null>(null);
  const [tried, setTried] = useState("");
  const [ticked, setTicked] = useState<string[]>([]);
  const [rejected, setRejected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key] = useState(newKey);
  const shown = sources.filter((s) => !q.trim() || fold(`${s.title} ${s.detail}`).includes(fold(q.trim())));
  const suggestions = useMemo(() => (sel ? suggestTags({ text: `${tried} ${sel.title}`, workType: sel.workType, strands: [], standards: [], decided: rejected }) : []), [sel, tried, rejected]);

  async function link() {
    if (!sel) return;
    setError(null);
    setBusy(true);
    const accepted = suggestions.filter((s) => ticked.includes(s.key));
    const res = await saveWork({
      clientKey: key,
      cycleId,
      kind: "reference",
      workType: sel.workType === "learning_story" ? "learning_story" : sel.workType,
      title: sel.title,
      workDate: sel.workDate && sel.workDate <= today ? sel.workDate : today,
      tried: tried || null,
      strands: accepted.filter((s) => s.kind === "strand").map((s) => s.value),
      standards: accepted.filter((s) => s.kind === "standard").map((s) => Number(s.value)),
      attendance: sel.kind === "first_aid_booking" ? "booked" : null,
      provider: sel.kind === "first_aid_booking" ? sel.detail.split(" · ")[0] : null,
      sourceKind: sel.kind,
      sourceId: sel.id,
      sourceLabel: sel.label,
    });
    if (!res.ok) {
      setBusy(false);
      return setError(res.error);
    }
    await Promise.all([
      ...accepted.map((s) => decideSuggestion(res.id, s.key, "accepted")),
      ...suggestions.filter((s) => !ticked.includes(s.key)).map((s) => decideSuggestion(res.id, s.key, "rejected")),
      ...rejected.map((k) => decideSuggestion(res.id, k, "rejected")),
    ]);
    router.push(`/my/growth/${res.id}?saved=draft`);
  }

  const icon = (s: LinkSource) => (s.kind === "first_aid_booking" ? CalendarIcon : s.kind === "checkin" ? ChatIcon : s.workType === "professional_learning" ? CapIcon : DocumentIcon);

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]" data-link-existing>
      <section className={cn("card p-5", sel && "max-lg:hidden")}>
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-charcoal">Link existing work</h1>
            <p className="text-charcoal/65">{staffName} · {cycleTitle}</p>
          </div>
          <Link href="/my/growth" aria-label="Close" className="rounded-lg p-2 text-charcoal/70 hover:bg-charcoal/5"><CloseIcon className="h-5 w-5" /></Link>
        </div>
        <label className="relative mt-4 block">
          <span className="sr-only">Find an activity or record</span>
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal/45" />
          <input className="input min-h-[48px] pl-9" placeholder="Find an activity or record" value={q} onChange={(e) => setQ(e.target.value)} data-source-search />
        </label>
        <h2 className="mt-5 font-semibold text-charcoal">Available to you</h2>
        {shown.length === 0 ? <p className="py-3 text-sm text-charcoal/65">Nothing found.</p> : (
          <ul className="mt-2 flex flex-col gap-1" data-sources>
            {shown.map((s) => {
              const Icon = icon(s);
              const on = sel?.id === s.id && sel.kind === s.kind;
              return (
                <li key={`${s.kind}:${s.id}`}>
                  <button type="button" className={cn("flex min-h-[64px] w-full items-center gap-3 rounded-2xl px-3 py-2 text-left hover:bg-charcoal/[0.03]", on && "bg-lilac-50")} aria-pressed={on} onClick={() => { setSel(s); setTicked([]); }} data-source={`${s.kind}:${s.id}`}>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-lilac-50 text-lilac-700"><Icon className="h-5 w-5" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-charcoal">{s.title}</span>
                      <span className="block truncate text-sm text-charcoal/65">{s.detail}</span>
                    </span>
                    {on ? <CheckCircleIcon className="h-5 w-5 text-lilac-700" /> : <ChevronRightIcon className="h-4 w-4 text-charcoal/45" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-4 border-t border-charcoal/10 pt-4">
          <Link href="/my/growth/new" className="inline-flex min-h-[44px] items-center gap-2 font-semibold text-lilac-700 hover:underline" data-secure-reference>
            <LinkIcon className="h-5 w-5" /> Add a secure reference
          </Link>
          <p className="text-sm text-charcoal/65">You can also add a note when the original sits elsewhere.</p>
        </div>
      </section>

      <section className={cn("card p-5", !sel && "max-lg:hidden")} data-link-detail>
        {!sel ? (
          <p className="py-10 text-center text-charcoal/65">Choose something on the left.</p>
        ) : (
          <div className="flex flex-col gap-5">
            <button type="button" className="inline-flex min-h-[44px] items-center gap-2 self-start font-semibold text-lilac-700 hover:underline lg:hidden" onClick={() => setSel(null)}>← Available to you</button>
            <div>
              <h2 className="text-2xl font-semibold text-charcoal">{sel.title}</h2>
              <p className="text-charcoal/65">{[sel.workDate ? nzDateLong(sel.workDate) : null, WORK_TYPE_LABEL[sel.workType] ?? null].filter(Boolean).join(" · ")}</p>
            </div>
            <p className="flex items-start gap-3 rounded-2xl bg-charcoal/[0.04] px-4 py-4 text-charcoal/80">
              <LockIcon className="mt-0.5 h-5 w-5 shrink-0" />
              The original keeps its own access settings. People you share with may only see the note you write here.
            </p>
            {sel.kind === "first_aid_booking" && <p className="text-sm text-charcoal/70">A booking doesn&apos;t record that the course was completed. Update the attendance once it has been.</p>}
            <label className="block">
              <span className="mb-2 block font-semibold text-charcoal">What did you try?</span>
              <textarea className="input min-h-[110px] text-[1rem]" value={tried} onChange={(e) => setTried(e.target.value)} data-link-tried />
            </label>
            {suggestions.length > 0 && (
              <div data-suggestions>
                <div className="flex items-baseline justify-between"><p className="font-semibold text-charcoal">Suggested links</p><span className="text-sm text-charcoal/55">Optional</span></div>
                <ul className="mt-3 flex flex-col gap-4">
                  {suggestions.map((s) => (
                    <li key={s.key}>
                      <label className="flex items-start gap-3">
                        <input type="checkbox" className="mt-0.5 h-5 w-5 accent-lilac-700" checked={ticked.includes(s.key)} onChange={(e) => setTicked(e.target.checked ? [...ticked, s.key] : ticked.filter((k) => k !== s.key))} data-suggestion-accept={s.key} />
                        <span><span className="block font-semibold text-charcoal">{s.label}</span><span className="block text-sm text-charcoal/65">{s.reason}</span></span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {error && <p role="alert" className="rounded-xl bg-status-actionBg px-4 py-3 text-sm text-charcoal" data-link-error>{error}</p>}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-charcoal/10 pt-4">
              {suggestions.length > 0 ? (
                <button type="button" className="min-h-[44px] rounded-lg px-2 font-semibold text-lilac-700 hover:bg-lilac-50" onClick={() => { setRejected([...rejected, ...suggestions.map((s) => s.key)]); setTicked([]); }} data-skip-suggestions>Skip suggestions</button>
              ) : <span />}
              <button type="button" className="btn-primary min-h-[52px] px-6" disabled={busy} onClick={() => void link()} data-link-save>
                <LinkIcon className="h-5 w-5" /> {busy ? "Linking…" : "Link to my work"}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
