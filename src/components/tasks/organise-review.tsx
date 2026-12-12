"use client";

import { useId, useState } from "react";
import { ACTION_PRIORITY_LABEL } from "@/lib/constants";
import { TASK_CATEGORIES, type SaveItem, type TaskSuggestion } from "@/lib/tasks/organise";
import type { ActionPriority } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";
import { newKey } from "./photo-upload";

type Card = SaveItem & { place: string };

const PRIORITIES: ActionPriority[] = ["low", "medium", "high", "critical"];

function toCard(s: TaskSuggestion): Card {
  return { title: s.title, notes: s.notes, category: s.category, roomId: s.roomId, area: s.area, priority: s.priority, clientKey: newKey(), place: s.roomId ? `room:${s.roomId}` : s.area ? "other" : "" };
}

/**
 * The suggested tasks, one card each, to check before anything is saved.
 * Every field can be changed; a card can be removed. Confirm saves them all.
 * Each card keeps its own key, so pressing Confirm again after a dropped
 * connection never saves a task twice.
 */
export function OrganiseReview({
  suggestions,
  rooms,
  busy,
  error,
  confirmLabel,
  altLabel,
  onConfirm,
  onAlt,
  onCancel,
}: {
  suggestions: TaskSuggestion[];
  rooms: Array<{ id: string; name: string }>;
  busy: boolean;
  error: string | null;
  confirmLabel?: (count: number) => string;
  /** e.g. "Save as I typed it" — keeps the original wording instead. */
  altLabel?: string;
  onConfirm: (items: SaveItem[]) => void;
  onAlt?: () => void;
  onCancel: () => void;
}) {
  const idp = useId();
  const [cards, setCards] = useState<Card[]>(() => suggestions.map(toCard));
  const set = (i: number, patch: Partial<Card>) => setCards((list) => list.map((c, n) => (n === i ? { ...c, ...patch } : c)));
  const items = (): SaveItem[] =>
    cards.map((c) => ({
      title: c.title,
      notes: c.notes,
      category: c.category || null,
      roomId: c.place.startsWith("room:") ? c.place.slice(5) : null,
      area: c.place === "other" ? c.area : "",
      priority: c.priority,
      clientKey: c.clientKey,
    }));

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-lilac-200 bg-lilac-50/40 p-3 sm:p-4" aria-label="Suggested tasks" data-organise-review>
      <div>
        <p className="text-sm font-semibold text-charcoal">{cards.length === 1 ? "Suggested task" : `${cards.length} suggested tasks`}</p>
        <p className="text-xs text-charcoal/70">Suggested by AI from what you typed. Check each one and change anything before confirming.</p>
      </div>
      <ol className="flex flex-col gap-3">
        {cards.map((c, i) => (
          <li key={c.clientKey} className="flex flex-col gap-3 rounded-xl border border-charcoal/10 bg-white p-3" data-organise-card={i}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <label className="label" htmlFor={`${idp}-t${i}`}>
                  Task
                </label>
                <input id={`${idp}-t${i}`} className="input" value={c.title} maxLength={1000} onChange={(e) => set(i, { title: e.target.value })} disabled={busy} data-card-title />
              </div>
              {cards.length > 1 && (
                <button type="button" className="btn-ghost mt-6 px-2 py-1.5 text-sm" onClick={() => setCards((list) => list.filter((_, n) => n !== i))} disabled={busy} aria-label={`Remove “${c.title || "this task"}”`} data-card-remove>
                  Remove
                </button>
              )}
            </div>
            <div>
              <label className="label" htmlFor={`${idp}-n${i}`}>
                Description (optional)
              </label>
              <textarea id={`${idp}-n${i}`} className="input min-h-[3.5rem]" rows={2} maxLength={4000} value={c.notes} onChange={(e) => set(i, { notes: e.target.value })} disabled={busy} data-card-notes />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="label" htmlFor={`${idp}-c${i}`}>
                  Category
                </label>
                <select id={`${idp}-c${i}`} className="input" value={c.category ?? ""} onChange={(e) => set(i, { category: e.target.value || null })} disabled={busy} data-card-category>
                  <option value="">Not set</option>
                  {TASK_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor={`${idp}-p${i}`}>
                  Room or area
                </label>
                <select id={`${idp}-p${i}`} className="input" value={c.place} onChange={(e) => set(i, { place: e.target.value })} disabled={busy} data-card-place>
                  <option value="">Not set</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={`room:${r.id}`}>
                      {r.name}
                    </option>
                  ))}
                  <option value="other">Another area…</option>
                </select>
                {c.place === "other" && (
                  <input className="input mt-2" aria-label="Area" placeholder="e.g. Playground, kitchen, office" value={c.area} maxLength={80} onChange={(e) => set(i, { area: e.target.value })} disabled={busy} data-card-area />
                )}
              </div>
              <div>
                <label className="label" htmlFor={`${idp}-r${i}`}>
                  Priority
                </label>
                <select id={`${idp}-r${i}`} className="input" value={c.priority} onChange={(e) => set(i, { priority: e.target.value })} disabled={busy} data-card-priority>
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {ACTION_PRIORITY_LABEL[p]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </li>
        ))}
      </ol>
      {error && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-3 py-2 text-sm text-charcoal" data-organise-error>
          {error}
        </p>
      )}
      <div className={cn("flex flex-wrap items-center gap-2")}>
        <button type="button" className="btn-primary" disabled={busy || cards.length === 0} onClick={() => onConfirm(items())} data-organise-confirm>
          {busy ? "Saving…" : confirmLabel ? confirmLabel(cards.length) : cards.length === 1 ? "Confirm task" : `Confirm all ${cards.length}`}
        </button>
        {onAlt && altLabel && (
          <button type="button" className="btn-secondary" disabled={busy} onClick={onAlt} data-organise-alt>
            {altLabel}
          </button>
        )}
        <button type="button" className="btn-ghost" disabled={busy} onClick={onCancel} data-organise-cancel>
          Cancel
        </button>
      </div>
    </section>
  );
}
