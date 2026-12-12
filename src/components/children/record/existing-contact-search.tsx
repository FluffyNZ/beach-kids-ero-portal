"use client";

import { useEffect, useId, useRef, useState } from "react";
import { searchContactsToLink } from "@/lib/actions/child-records";
import type { ContactSearchHit } from "@/lib/children/contact-search";

function wordList(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/**
 * "Already in Earlydesk?" — finds someone who is a contact for another child
 * (by name or phone number) so they can be added to this child without
 * typing them in again. Adding shares who they are; nothing is authorised
 * for this child until it's set.
 */
export function ExistingContactSearch({ childId, firstName, pending, onAdd }: { childId: string; firstName: string; pending: boolean; onAdd: (hit: ContactSearchHit) => void }) {
  const inputId = useId();
  const latest = useRef(0);
  const [query, setQuery] = useState("");
  const [state, setState] = useState<{ kind: "idle" } | { kind: "searching" } | { kind: "error"; message: string } | { kind: "found"; hits: ContactSearchHit[] }>({ kind: "idle" });
  const term = query.trim();
  const ready = term.length >= 2;

  useEffect(() => {
    if (!ready) {
      latest.current += 1; // drop any answer still on its way
      setState({ kind: "idle" });
      return;
    }
    const mine = ++latest.current;
    setState((s) => (s.kind === "found" ? s : { kind: "searching" }));
    const timer = setTimeout(async () => {
      try {
        const res = await searchContactsToLink(childId, term);
        if (latest.current !== mine) return; // a newer search has started
        setState(res.ok ? { kind: "found", hits: res.hits } : { kind: "error", message: res.error });
      } catch {
        if (latest.current === mine) setState({ kind: "error", message: "Search couldn't be loaded. Try again in a moment." });
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [childId, term, ready]);

  return (
    <div className="rounded-xl bg-canvas px-3 py-3 sm:px-4" data-existing-contact-search>
      <label htmlFor={inputId} className="text-sm font-medium text-charcoal">
        Already in Earlydesk? Search by name or phone number
      </label>
      <p className="text-xs text-charcoal/70">For someone who is already a contact for another child. Adding them shares their name, phone and email. Nothing is authorised for {firstName} until you set it.</p>
      <input id={inputId} type="search" autoComplete="off" className="input mt-2" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or phone number" />
      <div aria-live="polite">
        {term.length > 0 && !ready && <p className="mt-2 text-sm text-charcoal/70" data-existing-hint>Type at least two characters.</p>}
        {ready && state.kind === "searching" && <p className="mt-2 text-sm text-charcoal/70">Searching…</p>}
        {ready && state.kind === "error" && (
          <p className="mt-2 text-sm text-charcoal" role="alert" data-existing-error>
            {state.message}
          </p>
        )}
        {ready && state.kind === "found" && state.hits.length === 0 && (
          <p className="mt-2 text-sm text-charcoal/70" data-existing-none>
            Nobody found for “{term}” on another child&apos;s record. Enter them as a new contact below.
          </p>
        )}
        {ready && state.kind === "found" && state.hits.length > 0 && (
          <ul className="mt-2 flex flex-col gap-1.5">
            {state.hits.map((hit) => (
              <li key={hit.contactId} className="flex flex-wrap items-center justify-between gap-2 text-sm" data-existing-hit={hit.full_name}>
                <span className="min-w-0">
                  <span className="font-medium text-charcoal">{hit.full_name}</span>
                  {hit.relationship && <span className="text-charcoal/70"> · {hit.relationship}</span>}
                  {hit.phone && <span className="text-charcoal/70"> · {hit.phone}</span>}
                  {hit.children.length > 0 && <span className="block text-xs text-charcoal/70">Contact for {wordList(hit.children)}</span>}
                </span>
                <button type="button" className="btn-secondary px-3 py-1.5" disabled={pending} onClick={() => onAdd(hit)} data-add-existing={hit.full_name}>
                  Add to {firstName}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
