"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { SearchIcon } from "@/components/icons";
import { searchHome, type HomeSearchResult, type SearchHit } from "@/lib/actions/home-search";

type Found = Exclude<HomeSearchResult, { error: string }>;

const GROUPS: Array<{ key: keyof Found; label: string }> = [
  { key: "children", label: "Children" },
  { key: "contacts", label: "Whānau and contacts" },
  { key: "staff", label: "Staff" },
];

/**
 * Search from Home: children, whānau and contacts, and staff, by name,
 * preferred name or phone number. Results open the matching profile.
 * Nothing is searched until two characters are typed.
 */
export function HomeSearch() {
  const inputId = useId();
  const listId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const latest = useRef(0);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<{ kind: "idle" } | { kind: "searching" } | { kind: "error"; message: string } | { kind: "found"; result: Found }>({ kind: "idle" });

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
        const result = await searchHome(term);
        if (latest.current !== mine) return; // a newer search has started
        setState("error" in result ? { kind: "error", message: result.error } : { kind: "found", result });
      } catch {
        if (latest.current === mine) setState({ kind: "error", message: "Search couldn't be loaded. Try again in a moment." });
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [term, ready]);

  // Close when clicking or tabbing away.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent | FocusEvent) => {
      if (boxRef.current && e.target instanceof Node && !boxRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("focusin", away);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("focusin", away);
    };
  }, [open]);

  const total = state.kind === "found" ? GROUPS.reduce((n, g) => n + state.result[g.key].length, 0) : 0;
  const showPanel = open && term.length > 0;

  return (
    <div ref={boxRef} className="relative w-full sm:w-80" role="search" data-home-search>
      <label htmlFor={inputId} className="sr-only">
        Search children, whānau and staff
      </label>
      <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal/50" />
      <input
        id={inputId}
        type="search"
        autoComplete="off"
        value={query}
        placeholder="Find a child, parent, phone or staff"
        className="input w-full pl-9"
        aria-controls={showPanel ? listId : undefined}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setOpen(false);
            e.currentTarget.blur();
          }
        }}
      />
      {showPanel && (
        <div
          id={listId}
          data-search-results
          className="absolute left-0 right-0 top-full z-30 mt-2 max-h-[70vh] overflow-y-auto rounded-2xl border border-charcoal/10 bg-white py-2 shadow-lg"
        >
          <p className="sr-only" role="status" aria-live="polite">
            {!ready ? "Type at least two characters" : state.kind === "searching" ? "Searching" : state.kind === "found" ? `${total} ${total === 1 ? "result" : "results"}` : ""}
          </p>
          {!ready ? (
            <p className="px-4 py-2 text-sm text-charcoal/70" data-search-hint>
              Type at least two characters.
            </p>
          ) : state.kind === "error" ? (
            <p className="px-4 py-2 text-sm text-charcoal" role="alert" data-search-error>
              {state.message}
            </p>
          ) : state.kind !== "found" ? (
            <p className="px-4 py-2 text-sm text-charcoal/70">Searching…</p>
          ) : total === 0 ? (
            <p className="px-4 py-2 text-sm text-charcoal/70" data-search-none>
              Nothing found for “{term}”. Search looks at names, preferred names and phone numbers.
            </p>
          ) : (
            GROUPS.filter((g) => state.result[g.key].length > 0).map((g) => (
              <section key={g.key} data-search-group={g.key} aria-label={g.label}>
                <h3 className="px-4 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-charcoal/65">{g.label}</h3>
                <ul>
                  {state.result[g.key].map((hit: SearchHit) => (
                    <li key={`${g.key}-${hit.id}`}>
                      <Link
                        href={hit.href}
                        className="block px-4 py-2 hover:bg-lilac-50 focus-visible:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lilac-700"
                        onClick={() => setOpen(false)}
                      >
                        <span className="block text-sm font-medium text-charcoal">{hit.title}</span>
                        {hit.detail && <span className="block text-sm text-charcoal/70">{hit.detail}</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
}
