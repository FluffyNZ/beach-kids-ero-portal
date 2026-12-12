"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { linkContacts, listContactsToLink } from "@/lib/actions/child-records";
import { filterPeople, type ContactSearchHit } from "@/lib/children/contact-search";

function wordList(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/**
 * Add people already in Earlydesk: everyone recorded as a contact for another
 * child, in one list (a sibling's contacts first, then A–Z). Type to narrow
 * it by name, phone or child; tick as many as needed; add them in one go.
 * Adding shares who they are (name, phone, email) — nothing is authorised
 * for this child until it's set.
 */
export function ExistingContactPicker({ childId, firstName, onAdded }: { childId: string; firstName: string; onAdded: (message: string) => void }) {
  const filterId = useId();
  const [people, setPeople] = useState<ContactSearchHit[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    listContactsToLink(childId)
      .then((res) => {
        if (!live) return;
        if (res.ok) setPeople(res.people);
        else setLoadError(res.error);
      })
      .catch(() => live && setLoadError("The list of contacts couldn't be loaded. Check the connection and try again."));
    return () => {
      live = false;
    };
  }, [childId]);

  const shown = useMemo(() => (people ? filterPeople(people, query) : []), [people, query]);
  const siblings = shown.filter((p) => p.fromSibling);
  const others = shown.filter((p) => !p.fromSibling);
  const toggle = (id: string) =>
    setTicked((t) => {
      const next = new Set(t);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function add() {
    setBusy(true);
    setError(null);
    try {
      const res = await linkContacts(childId, Array.from(ticked));
      if (!res.ok) return setError(res.error);
      const names = (people ?? []).filter((p) => ticked.has(p.contactId)).map((p) => p.full_name);
      onAdded(
        `Added ${res.added === 1 ? names[0] ?? "1 person" : `${res.added} people`}. Nothing is authorised for ${firstName} yet — use Edit on each to set who can collect and who to call.` +
          (res.skipped.length ? ` Not added: ${res.skipped.join(" ")}` : "")
      );
    } catch {
      setError("Not added — check the connection and try again. Nobody will be added twice.");
    } finally {
      setBusy(false);
    }
  }

  const row = (p: ContactSearchHit) => (
    <li key={p.contactId}>
      <label className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-2 hover:bg-lilac-50" data-existing-hit={p.full_name}>
        <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-charcoal" checked={ticked.has(p.contactId)} onChange={() => toggle(p.contactId)} disabled={busy} data-pick={p.full_name} />
        <span className="min-w-0 text-sm">
          <span className="font-medium text-charcoal">{p.full_name}</span>
          {p.relationship && <span className="text-charcoal/70"> · {p.relationship}</span>}
          {p.phone && <span className="text-charcoal/70"> · {p.phone}</span>}
          {p.children.length > 0 && <span className="block text-xs text-charcoal/70">Contact for {wordList(p.children)}</span>}
        </span>
      </label>
    </li>
  );

  return (
    <div className="flex flex-col gap-2 rounded-xl bg-canvas px-3 py-3 sm:px-4" data-existing-contact-search>
      <div>
        <p className="text-sm font-medium text-charcoal">Add people already in Earlydesk</p>
        <p className="text-xs text-charcoal/70">Tick everyone to add. This shares their name, phone and email; nothing is authorised for {firstName} until you set it.</p>
      </div>
      {loadError ? (
        <p role="alert" className="text-sm text-charcoal" data-existing-error>
          {loadError}
        </p>
      ) : people === null ? (
        <p className="text-sm text-charcoal/70">Loading the list…</p>
      ) : people.length === 0 ? (
        <p className="text-sm text-charcoal/70" data-existing-none>
          There's nobody else recorded as a contact yet. Enter them below.
        </p>
      ) : (
        <>
          <label htmlFor={filterId} className="sr-only">
            Filter by name, phone or child
          </label>
          <input id={filterId} type="search" autoComplete="off" className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Filter ${people.length} people by name, phone or child`} data-existing-filter />
          <div className="max-h-80 overflow-y-auto rounded-lg border border-charcoal/10 bg-white px-1 py-1" data-existing-list>
            {shown.length === 0 ? (
              <p className="px-2 py-2 text-sm text-charcoal/70" data-existing-none>
                Nobody matches “{query.trim()}”. Enter them as someone new below.
              </p>
            ) : (
              <>
                {siblings.length > 0 && (
                  <>
                    <p className="px-2 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-charcoal/65">A sibling&apos;s contacts</p>
                    <ul data-existing-group="siblings">{siblings.map(row)}</ul>
                  </>
                )}
                {others.length > 0 && (
                  <>
                    {siblings.length > 0 && <p className="px-2 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-charcoal/65">Everyone else</p>}
                    <ul data-existing-group="others">{others.map(row)}</ul>
                  </>
                )}
              </>
            )}
          </div>
          {error && (
            <p role="alert" className="rounded-xl bg-status-actionBg px-3 py-2 text-sm text-charcoal" data-existing-error>
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-primary" disabled={busy || ticked.size === 0} onClick={() => void add()} data-add-ticked>
              {busy ? "Adding…" : ticked.size === 0 ? `Add to ${firstName}` : `Add ${ticked.size} to ${firstName}`}
            </button>
            {ticked.size > 0 && (
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => setTicked(new Set())}>
                Clear ticks
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
