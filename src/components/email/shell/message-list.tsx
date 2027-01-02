"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { StatusPill } from "@/components/ui/status-pill";
import type { PillTone } from "@/components/ui/status-pill";
import { deleteSelectedDrafts } from "@/lib/actions/email-compose";
import type { MessageGroup } from "@/lib/data/email-workspace";
import { formatNzDateTime } from "@/lib/nz-time";
import { cn } from "@/lib/utils";

export type ListView = "drafts" | "scheduled" | "sent" | "attention";

type Place = { q: string; type: "" | "quick" | "design" | "welcome" | "business" | "staff"; sender: string; days: "" | "7" | "30" | "90"; flip: boolean; shown: number; y: number; at: number };
const PAGE = 25;
const START: Place = { q: "", type: "", sender: "", days: "", flip: false, shown: PAGE, y: 0, at: 0 };
const key = (v: ListView) => `earlydesk:email:${v}`;
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

function readPlace(v: ListView): Place {
  try {
    const p = JSON.parse(sessionStorage.getItem(key(v)) ?? "null") as Place | null;
    if (p && Date.now() - p.at < 30 * 60_000) return { ...START, ...p };
  } catch {
    // Storage unavailable: start fresh.
  }
  return START;
}

function stateOf(g: MessageGroup, view: ListView): { label: string; tone: PillTone } {
  if (g.state === "attention") return { label: g.alsoSent && view === "sent" ? `${g.sentCount} of ${g.count} sent` : "Needs attention", tone: "action" };
  if (g.state === "sending") return { label: g.sentCount ? `Sending · ${g.sentCount} of ${g.count}` : "Sending", tone: "attention" };
  if (g.state === "scheduled") return { label: "Scheduled", tone: "ready" };
  if (g.state === "sent") return { label: "Sent", tone: "ready" };
  return { label: "Draft", tone: "neutral" };
}

const COPY_STATE: Record<string, string> = { draft: "Draft", waiting: "Waiting", sending: "Sending", sent: "Sent (accepted by the sending service)", failed: "Not sent" };

function when(g: MessageGroup, view: ListView): string {
  if (view === "scheduled" || g.state === "scheduled") return `Sends ${formatNzDateTime(g.at)}`;
  if (view === "sent") return `Sent ${formatNzDateTime(g.at)}`;
  return `Saved ${formatNzDateTime(g.at)}`;
}

function action(g: MessageGroup, view: ListView): { label: string; href: string } {
  if (g.attention && (view === "attention" || g.state === "attention")) return { label: g.attention.action, href: g.attention.href };
  if (g.state === "scheduled" || (g.state === "sending" && g.scheduledFor)) return { label: "View", href: g.href };
  if (g.state === "draft") return { label: "Continue", href: g.href };
  return { label: "View", href: g.href };
}

const EMPTY: Record<ListView, string> = {
  drafts: "No drafts. Anything you start and don't send is kept here.",
  scheduled: "Nothing scheduled. Choose Schedule send when you review an email.",
  sent: "Nothing sent yet.",
  attention: "Nothing needs attention.",
};

/** Drafts, Scheduled, Sent or Needs attention: one row per message, with its
 * private copies underneath. Search, filters, order and place are kept for
 * each view separately for this browser session (never in the address). */
export function MessageList({ view, groups, bulk = false }: { view: ListView; groups: MessageGroup[]; bulk?: boolean }) {
  const router = useRouter();
  const [place, setPlace] = useState<Place>(START);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const restored = useRef(false);

  useEffect(() => {
    setPlace(readPlace(view));
    setReady(true);
  }, [view]);
  useEffect(() => {
    if (!ready || restored.current) return;
    restored.current = true;
    if (place.y > 0) window.scrollTo(0, place.y);
  }, [ready, place.y]);
  useEffect(() => {
    if (!ready) return;
    try {
      sessionStorage.setItem(key(view), JSON.stringify({ ...place, at: Date.now() }));
    } catch {
      // Not remembered: fine.
    }
  }, [place, ready, view]);
  const keepY = () => {
    try {
      sessionStorage.setItem(key(view), JSON.stringify({ ...place, y: window.scrollY, at: Date.now() }));
    } catch {
      // ignore
    }
  };
  const set = (p: Partial<Place>) => setPlace((x) => ({ ...x, shown: PAGE, y: 0, ...p }));

  const senders = useMemo(() => Array.from(new Set(groups.map((g) => g.senderName).filter(Boolean))) as string[], [groups]);
  const filtered = useMemo(() => {
    const q = fold(place.q.trim());
    const since = place.days ? Date.now() - Number(place.days) * 86_400_000 : 0;
    const list = groups.filter(
      (g) =>
        (!q || fold([g.title, g.templateLabel ?? "", ...g.recipients, ...g.copies.map((c) => `${c.email} ${c.subject}`)].join(" ")).includes(q)) &&
        (!place.type || g.kind === place.type) &&
        (!place.sender || g.senderName === place.sender) &&
        (!since || new Date(g.at).getTime() >= since)
    );
    return place.flip ? [...list].reverse() : list;
  }, [groups, place]);
  const shown = filtered.slice(0, place.shown);
  const filtering = Boolean(place.q || place.type || place.sender || place.days);
  const orderLabel = view === "scheduled" ? (place.flip ? "Latest send first" : "Earliest send first") : view === "drafts" ? (place.flip ? "Oldest edit first" : "Last edited first") : place.flip ? "Oldest first" : "Newest first";

  const pickedCopies = groups.filter((g) => picked.has(g.id)).flatMap((g) => g.copies.map((c) => c.id));
  async function deletePicked() {
    setBusy(true);
    const res = await deleteSelectedDrafts(pickedCopies);
    setBusy(false);
    setConfirm(false);
    if (!res.success) return setNote(res.error);
    setPicked(new Set());
    setNote(res.skipped ? `Deleted ${res.deleted === 1 ? "1 copy" : `${res.deleted} copies`}. ${res.skipped} changed since you ticked them (sent or scheduled) and ${res.skipped === 1 ? "was" : "were"} left alone.` : `Deleted ${picked.size === 1 ? "1 draft" : `${picked.size} drafts`}.`);
    router.refresh();
  }

  return (
    <section className="flex flex-col gap-3" data-message-list={view} aria-label={view === "attention" ? "Needs attention" : undefined}>
      <div className="flex flex-col gap-2 lg:flex-row lg:items-end">
        <label className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-xs font-medium text-charcoal/70">Search</span>
          <input
            type="search"
            className="input min-h-[44px] md:min-h-0"
            placeholder="Subject, person or family"
            value={place.q}
            onChange={(e) => set({ q: e.target.value })}
            data-list-search
            autoComplete="off"
          />
        </label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:flex">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-charcoal/70">Type</span>
            <select className="input min-h-[44px] md:min-h-0" value={place.type} onChange={(e) => set({ type: e.target.value as Place["type"] })} data-list-type>
              <option value="">All types</option>
              <option value="quick">Quick email</option>
              <option value="design">Design email</option>
              <option value="welcome">Family welcome</option>
              <option value="business">Business Inbox</option>
              <option value="staff">Staff update</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-charcoal/70">From</span>
            <select className="input min-h-[44px] md:min-h-0" value={place.sender} onChange={(e) => set({ sender: e.target.value })} data-list-sender>
              <option value="">Anyone</option>
              {senders.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-charcoal/70">Date</span>
            <select className="input min-h-[44px] md:min-h-0" value={place.days} onChange={(e) => set({ days: e.target.value as Place["days"] })} data-list-days>
              <option value="">Any time</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-charcoal/70">Order</span>
            <button type="button" className="btn-secondary min-h-[44px] whitespace-nowrap md:min-h-0" onClick={() => set({ flip: !place.flip })} data-list-order>
              {orderLabel}
            </button>
          </label>
        </div>
      </div>

      <p className="flex flex-wrap items-center gap-x-3 text-sm text-charcoal/70" data-list-summary>
        <span>
          {filtered.length === 1 ? "1 message" : `${filtered.length} messages`}
          {filtering ? ` of ${groups.length}` : ""}
        </span>
        {filtering && (
          <button type="button" className="font-medium text-charcoal underline" onClick={() => set({ q: "", type: "", sender: "", days: "" })} data-list-clear>
            Clear filters
          </button>
        )}
      </p>

      {bulk && picked.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-lilac-50 px-4 py-2 text-sm" data-bulk-bar>
          <span>{picked.size === 1 ? "1 draft selected" : `${picked.size} drafts selected`}</span>
          <span className="flex gap-2">
            <button type="button" className="btn-ghost min-h-[44px] md:min-h-0" onClick={() => setPicked(new Set())}>
              Clear
            </button>
            <button type="button" className="btn-secondary min-h-[44px] text-status-action md:min-h-0" onClick={() => setConfirm(true)} data-bulk-delete>
              Delete…
            </button>
          </span>
        </div>
      )}
      {note && (
        <p role="status" className="rounded-xl bg-status-readyBg px-4 py-2 text-sm text-charcoal" data-list-note>
          {note}
        </p>
      )}

      <div className="card overflow-hidden">
        {shown.length === 0 ? (
          <p className="px-5 py-6 text-sm text-charcoal/70" data-list-empty>
            {filtering ? "No messages match. Try a different search or clear the filters." : EMPTY[view]}
          </p>
        ) : (
          <ul className="divide-y divide-charcoal/10">
            {shown.map((g) => {
              const s = stateOf(g, view);
              const a = action(g, view);
              const expanded = open.has(g.id);
              const reason = g.attention && (view === "attention" || g.state === "attention") ? g.attention.reason : null;
              return (
                <li key={g.id} data-group={g.id} data-group-state={g.state} data-copies={g.count}>
                  <div className="flex gap-3 px-4 py-3 sm:px-5">
                    {bulk && g.state === "draft" && g.kind !== "welcome" && g.kind !== "business" && g.kind !== "staff" && (
                      <input
                        type="checkbox"
                        className="mt-1 h-5 w-5 shrink-0 accent-charcoal"
                        aria-label={`Select ${g.title}`}
                        checked={picked.has(g.id)}
                        onChange={(e) => setPicked((x) => {
                          const n = new Set(x);
                          if (e.target.checked) n.add(g.id);
                          else n.delete(g.id);
                          return n;
                        })}
                        data-pick
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                        <p className="min-w-0 break-words font-medium text-charcoal" data-group-title>
                          {g.title}
                        </p>
                        <StatusPill tone={s.tone}>{s.label}</StatusPill>
                      </div>
                      <p className="mt-0.5 text-sm text-charcoal/70">
                        {g.typeLabel}
                        {g.templateLabel ? ` · ${g.templateLabel}` : ""} · To {g.kind === "staff" && g.state !== "sent" && !g.alsoSent ? "the staff you choose" : g.count === 1 ? g.recipients[0] : people(g.count)}
                        {g.count > 1 ? ", one private copy each" : ""}
                        {g.senderName ? ` · by ${g.senderName}` : ""}
                      </p>
                      <p className="text-sm text-charcoal/70" data-group-when>
                        {when(g, view)}
                      </p>
                      {reason && (
                        <p className="mt-1 rounded-lg bg-status-actionBg/60 px-3 py-1.5 text-sm text-charcoal" data-attention-reason>
                          {reason}
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Link href={a.href} onClick={keepY} className="btn-secondary min-h-[44px] px-3 py-1.5 md:min-h-0" data-group-action>
                          {a.label}
                        </Link>
                        {g.copies.length > 0 && <button
                          type="button"
                          className="btn-ghost min-h-[44px] px-3 py-1.5 text-sm md:min-h-0"
                          aria-expanded={expanded}
                          onClick={() => setOpen((x) => {
                            const n = new Set(x);
                            if (n.has(g.id)) n.delete(g.id);
                            else n.add(g.id);
                            return n;
                          })}
                          data-show-copies
                        >
                          {expanded ? "Hide copies" : `Show ${g.count === 1 ? "copy" : `${g.count} copies`}`}
                        </button>}
                      </div>
                      {expanded && (
                        <ul className="mt-2 divide-y divide-charcoal/10 rounded-xl bg-canvas" data-copy-list>
                          {g.copies.map((c) => (
                            <li key={c.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2 text-sm" data-copy={c.id} data-copy-state={c.state}>
                              <span className="min-w-0">
                                <span className="block break-words font-medium text-charcoal">{c.name || c.email}</span>
                                <span className="block break-words text-charcoal/70">{c.subject}</span>
                                {c.error && <span className="block text-status-action">{c.error}</span>}
                              </span>
                              <span className={cn("shrink-0 text-xs", c.state === "failed" ? "font-medium text-status-action" : "text-charcoal/70")}>{COPY_STATE[c.state]}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {filtered.length > shown.length && (
        <button type="button" className="btn-secondary self-center min-h-[44px]" onClick={() => setPlace((x) => ({ ...x, shown: x.shown + PAGE }))} data-show-more>
          Show more ({filtered.length - shown.length} left)
        </button>
      )}

      {confirm && (
        <Modal open onClose={() => (busy ? undefined : setConfirm(false))} title="Delete drafts?">
          <div className="flex flex-col gap-4 text-sm text-charcoal">
            <p>
              {picked.size === 1 ? "This draft" : `These ${picked.size} drafts`} ({pickedCopies.length === 1 ? "1 private copy" : `${pickedCopies.length} private copies`}) will be deleted. Scheduled and sent emails are never included. This can&apos;t be undone.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => setConfirm(false)} autoFocus>
                Keep them
              </button>
              <button type="button" className="btn-primary min-h-[44px]" disabled={busy} onClick={() => void deletePicked()} data-confirm-delete>
                {busy ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
