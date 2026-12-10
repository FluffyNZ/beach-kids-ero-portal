"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { saveStocktakeCount } from "@/lib/actions/stocktake";
import type { StocktakeSummary } from "@/lib/data/stocktake";
import { parseCount, type StocktakeLine } from "@/lib/stock/stocktake";
import { formatQuantity } from "@/lib/stock/format";
import { cn } from "@/lib/utils";
import { Progress } from "./home";
import { Notice, nzDateTime } from "./shared";

type SaveState = { state: "idle" | "saving" | "saved" | "error"; error?: string };
const text = (q: number | null) => (q === null ? "" : formatQuantity(q));

/**
 * The walk-through count. Each count saves as soon as it's entered, so you
 * can move rooms, close the page and resume. Blank = not counted; 0 = none
 * found — the two are kept apart.
 */
export function StocktakeWalk({ stocktake, lines }: { stocktake: StocktakeSummary; lines: StocktakeLine[] }) {
  const walk = useMemo(() => lines.filter((l) => l.inWalk), [lines]);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(walk.map((l) => [l.id, text(l.quantity)])));
  const [saved, setSaved] = useState<Record<string, number | null>>(() => Object.fromEntries(walk.map((l) => [l.id, l.quantity])));
  const [status, setStatus] = useState<Record<string, SaveState>>({});
  const [location, setLocation] = useState<string>("all");
  const [q, setQ] = useState("");
  const [onlyUncounted, setOnlyUncounted] = useState(false);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const seq = useRef<Record<string, number>>({});
  // The value last sent to the server for each line (so a quick change-and-change-back still saves).
  const lastSent = useRef<Record<string, number | null | undefined>>(Object.fromEntries(walk.map((l) => [l.id, l.quantity])));

  // Unsaved changes when leaving? Saves are immediate, but warn if one is still in flight.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (Object.values(status).some((s) => s.state === "saving") || Object.keys(timers.current).length) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [status]);

  const otherPlaces = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const l of lines) if (!l.inWalk && l.productId) m.set(l.productId, [...(m.get(l.productId) ?? []), l.locationName]);
    return m;
  }, [lines]);

  const locations = useMemo(() => {
    const seen = new Map<string, { key: string; name: string; sort: number }>();
    for (const l of walk) {
      const key = l.locationId ?? l.locationName;
      if (!seen.has(key)) seen.set(key, { key, name: l.locationName, sort: l.locationSort });
    }
    return Array.from(seen.values()).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  }, [walk]);

  const save = (line: StocktakeLine, value: string, delay = 0) => {
    clearTimeout(timers.current[line.id]);
    const parsed = parseCount(value, line.decimalsAllowed);
    if (!parsed.ok) {
      delete timers.current[line.id];
      setStatus((s) => ({ ...s, [line.id]: { state: "error", error: parsed.error } }));
      return;
    }
    if (parsed.value === lastSent.current[line.id]) {
      delete timers.current[line.id];
      setStatus((s) => (s[line.id]?.state === "error" ? { ...s, [line.id]: { state: "idle" } } : s));
      return;
    }
    const go = async () => {
      delete timers.current[line.id];
      lastSent.current[line.id] = parsed.value;
      const n = (seq.current[line.id] = (seq.current[line.id] ?? 0) + 1);
      setStatus((s) => ({ ...s, [line.id]: { state: "saving" } }));
      const res = await saveStocktakeCount(line.id, value);
      if (seq.current[line.id] !== n) return; // a newer change is on its way
      if (!res.success) {
        lastSent.current[line.id] = undefined;
        return setStatus((s) => ({ ...s, [line.id]: { state: "error", error: res.error } }));
      }
      setSaved((s) => ({ ...s, [line.id]: res.quantity }));
      setStatus((s) => ({ ...s, [line.id]: { state: "saved" } }));
    };
    if (delay) timers.current[line.id] = setTimeout(go, delay);
    else go();
  };

  const setValue = (line: StocktakeLine, v: string, delay = 0) => {
    setValues((s) => ({ ...s, [line.id]: v }));
    save(line, v, delay);
  };

  const step = (line: StocktakeLine, dir: 1 | -1) => {
    const cur = values[line.id] ?? "";
    const n = cur.trim() === "" ? null : Number(cur.replace(",", "."));
    // From "not counted", − means "found none" (0) and + means 1.
    const next = n === null || !Number.isFinite(n) ? (dir > 0 ? 1 : 0) : Math.max(0, Math.round((n + dir) * 100) / 100);
    setValue(line, formatQuantity(next), 500);
  };

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = walk.filter(
    (l) =>
      (location === "all" || (l.locationId ?? l.locationName) === location) &&
      (!onlyUncounted || (saved[l.id] ?? null) === null) &&
      words.every((w) => `${l.productName} ${l.categoryName ?? ""}`.toLowerCase().includes(w))
  );
  const groups = locations
    .map((loc) => ({ loc, lines: shown.filter((l) => (l.locationId ?? l.locationName) === loc.key), all: walk.filter((l) => (l.locationId ?? l.locationName) === loc.key) }))
    .filter((g) => g.lines.length);

  const countedTotal = walk.filter((l) => (saved[l.id] ?? null) !== null).length;
  const errors = walk.filter((l) => status[l.id]?.state === "error").length;

  return (
    <div className="flex flex-col gap-3" data-walk>
      <div className="card flex flex-col gap-3 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-charcoal">Stocktake in progress</h2>
          <p className="text-xs text-charcoal/60">
            Started {nzDateTime(stocktake.startedAt)}
            {stocktake.startedByName ? ` by ${stocktake.startedByName}` : ""}
          </p>
        </div>
        <Progress counted={countedTotal} total={walk.length} />
        <p className="text-xs text-charcoal/70">Each count saves as you go — you can close this page and resume later. Leave a box empty if you didn&apos;t count it; enter 0 if you found none.</p>
      </div>

      <div className="flex flex-col gap-2">
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="group" aria-label="Location">
          {[{ key: "all", name: "All locations" }, ...locations].map((l) => {
            const all = l.key === "all" ? walk : walk.filter((x) => (x.locationId ?? x.locationName) === l.key);
            const done = all.filter((x) => (saved[x.id] ?? null) !== null).length;
            return (
              <button
                key={l.key}
                type="button"
                aria-pressed={location === l.key}
                onClick={() => setLocation(l.key)}
                className={cn("min-h-[44px] shrink-0 rounded-full border px-4 text-sm", location === l.key ? "border-charcoal bg-charcoal font-medium text-white" : "border-charcoal/15 bg-white text-charcoal")}
                data-location-chip={l.name}
              >
                {l.name} <span className={location === l.key ? "text-white/80" : "text-charcoal/60"}>{done}/{all.length}</span>
              </button>
            );
          })}
        </div>
        <div className="flex gap-2">
          <input type="search" className="input h-11 min-w-0 flex-1 text-base" placeholder="Search items" aria-label="Search items" value={q} onChange={(e) => setQ(e.target.value)} data-walk-search />
          <button type="button" aria-pressed={onlyUncounted} onClick={() => setOnlyUncounted(!onlyUncounted)} className={cn("min-h-[44px] shrink-0 rounded-xl border px-3 text-sm", onlyUncounted ? "border-charcoal bg-charcoal text-white" : "border-charcoal/15 bg-white")} data-only-uncounted>
            Not counted
          </button>
        </div>
      </div>

      {groups.length === 0 && <p className="px-1 text-sm text-charcoal/70">{onlyUncounted ? "Everything here has been counted." : "No items match."}</p>}

      {groups.map(({ loc, lines: ls, all }) => (
        <section key={loc.key} className="card overflow-hidden" aria-labelledby={`loc-${loc.key}`} data-walk-location={loc.name}>
          <h3 id={`loc-${loc.key}`} className="flex items-baseline justify-between gap-2 border-b border-charcoal/10 bg-canvas px-4 py-2.5 text-base font-semibold text-charcoal sm:px-5">
            {loc.name}
            <span className="text-sm font-normal text-charcoal/70">
              {all.filter((x) => (saved[x.id] ?? null) !== null).length} of {all.length} counted
            </span>
          </h3>
          <ul className="divide-y divide-charcoal/10">
            {ls.map((l) => {
              const v = values[l.id] ?? "";
              const st = status[l.id];
              const isCounted = (saved[l.id] ?? null) !== null;
              const elsewhere = l.productId ? otherPlaces.get(l.productId) : undefined;
              return (
                <li key={l.id} className="px-4 py-3 sm:px-5" data-line={`${l.productName} @ ${l.locationName}`} data-counted={isCounted ? "yes" : "no"}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="font-medium text-charcoal">{l.productName}</p>
                      <p className="text-xs text-charcoal/60">
                        {l.categoryName ?? "No category"}
                        {elsewhere?.length ? ` · also in ${elsewhere.join(", ")} (not in this walk)` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button type="button" className="flex h-12 w-12 items-center justify-center rounded-xl border border-charcoal/15 bg-white text-2xl leading-none text-charcoal active:bg-canvas" aria-label={`One fewer ${l.productName}`} onClick={() => step(l, -1)} data-minus>
                        −
                      </button>
                      <input
                        className={cn("h-12 w-20 rounded-xl border bg-white text-center text-lg font-semibold tabular-nums text-charcoal", st?.state === "error" ? "border-status-action" : "border-charcoal/20")}
                        inputMode={l.decimalsAllowed ? "decimal" : "numeric"}
                        aria-label={`${l.productName} in ${l.locationName}, in ${l.countUnit}`}
                        placeholder="–"
                        value={v}
                        onChange={(e) => {
                          setValues((s) => ({ ...s, [l.id]: e.target.value }));
                          save(l, e.target.value, 900);
                        }}
                        onBlur={(e) => save(l, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                        }}
                        data-count-input
                      />
                      <button type="button" className="flex h-12 w-12 items-center justify-center rounded-xl border border-charcoal/15 bg-white text-2xl leading-none text-charcoal active:bg-canvas" aria-label={`One more ${l.productName}`} onClick={() => step(l, 1)} data-plus>
                        +
                      </button>
                      <span className="w-14 text-sm text-charcoal/80" data-unit>
                        {l.countUnit}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center justify-end gap-x-3 text-xs" aria-live="polite">
                    {st?.state === "saving" ? (
                      <span className="text-charcoal/60">Saving…</span>
                    ) : st?.state === "error" ? (
                      <span className="font-medium text-status-action" data-line-error>
                        {st.error}
                      </span>
                    ) : isCounted ? (
                      <span className="text-status-ready" data-saved-state>
                        {saved[l.id] === 0 ? "Saved — none here" : "Saved"}
                      </span>
                    ) : (
                      <span className="text-charcoal/50" data-saved-state>
                        Not counted
                      </span>
                    )}
                    {!isCounted && v.trim() === "" && (
                      <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setValue(l, "0")} data-none-here>
                        None here (0)
                      </button>
                    )}
                    {(isCounted || v.trim() !== "") && (
                      <button type="button" className="text-charcoal/60 underline-offset-4 hover:underline" onClick={() => setValue(l, "")} data-clear>
                        Clear (not counted)
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <div className="sticky bottom-20 z-10 md:bottom-4">
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-charcoal/20 bg-white px-4 py-3 shadow-cardHover">
          <p className="text-sm text-charcoal">
            <span className="font-semibold tabular-nums">{countedTotal}</span> of {walk.length} counted
            {errors > 0 && <span className="text-status-action"> · {errors} not saved</span>}
          </p>
          <Link href={`/stock-orders/stocktake/${stocktake.id}/review`} className="btn-primary min-h-[44px]" data-review>
            Review and finish
          </Link>
        </div>
      </div>
      {errors > 0 && <Notice tone="error">Some counts weren&apos;t saved. Check your connection and re-enter them.</Notice>}
    </div>
  );
}
