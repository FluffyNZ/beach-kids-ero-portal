"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDownIcon, ChevronRightIcon, CloseIcon, DownloadIcon, ExternalLinkIcon, SearchIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { ZOOM_STEPS, activeEntry, findMatches, matchPieces, zoomFactor, zoomLabel, type ContentsEntry, type FileKind, type Match, type ReaderZoom } from "@/lib/policies/reader";
import { PopMenu } from "./menu";
import { PdfPage, type PageMark } from "./pdf-page";
import { usePdf, type LoadProblem } from "./use-pdf";


const TAG_TONE = { approved: "bg-status-readyBg text-charcoal", draft: "bg-status-attentionBg text-charcoal", old: "bg-charcoal/[0.07] text-charcoal" } as const;
const DOT_TONE = { approved: "bg-status-ready", draft: "bg-status-attention", old: "bg-charcoal/40" } as const;

const PROBLEM_TEXT: Record<LoadProblem, { title: string; body: string }> = {
  failed: { title: "The document couldn’t be loaded", body: "Check your connection and try again." },
  expired: { title: "You’ve been signed out", body: "Sign in again to keep reading. Nothing has been lost." },
  notfound: { title: "This document isn’t available", body: "It may have been replaced, or your access may have changed." },
  invalid: { title: "This file can’t be shown on the page", body: "It may be damaged or not a standard PDF. The original can still be downloaded." },
  locked: { title: "This PDF is password-protected", body: "It can’t be shown on the page. Download the original and open it with its password." },
};

/**
 * Read policy: the selected version's own document drawn on the page, with
 * Find in policy, a contents list, the page being read and a size control.
 * Reading, searching, resizing and printing never change the policy.
 */
export function PolicyReader({
  fileUrl,
  downloadUrl,
  kind,
  filename,
  tag,
  notice,
  active,
}: {
  fileUrl: string;
  downloadUrl: string;
  kind: FileKind;
  filename: string;
  tag: { label: string; tone: "approved" | "draft" | "old" };
  notice: string;
  /** False while another tab is showing: the reader keeps its place and waits. */
  active: boolean;
}) {
  const uid = useId();
  const [attempt, setAttempt] = useState(0);
  const load = usePdf(kind === "pdf" ? fileUrl : null, attempt);
  const ready = load.status === "ready" ? load : null;

  const root = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const ribbon = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const contentsBtn = useRef<HTMLButtonElement>(null);

  const [baseWidth, setBaseWidth] = useState(0);
  const [zoomChoice, setZoom] = useState<ReaderZoom>("fit");
  const choseSize = useRef(false);
  const [wide, setWide] = useState(true);
  const [contentsOpen, setContentsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [matchAt, setMatchAt] = useState(0);
  const [visible, setVisible] = useState<Set<number>>(() => new Set([0, 1]));
  const [place, setPlace] = useState<{ page: number; top: number; shown: number }>({ page: 0, top: 0, shown: 0 });
  const anchor = useRef<{ page: number; top: number } | null>(null);

  const bounds = ready?.textBounds ?? null;
  /** How many times wider than the column the pages are drawn. */
  const zoom = zoomFactor(zoomChoice, bounds);

  const pageCount = ready?.pageCount ?? 0;
  const maxW = useMemo(() => (ready ? Math.max(...ready.sizes.map((s) => s.w)) : 1), [ready]);
  const contents: ContentsEntry[] = useMemo(() => (ready ? ready.contents : []), [ready]);

  // ---- layout: what sticks where -----------------------------------------
  /** The bottom of the version bar once it is stuck to the top of the screen: where reading starts after a jump. */
  const stuckLine = useCallback(() => {
    const el = ribbon.current;
    if (!el) return 0;
    const top = parseFloat(getComputedStyle(el).top) || 0;
    return top + el.getBoundingClientRect().height;
  }, []);
  /** The same line right now: lower down while the bar is still below the header and hasn't stuck yet. */
  const stickyLine = useCallback(() => {
    const r = ribbon.current?.getBoundingClientRect();
    return Math.max(stuckLine(), r ? r.bottom : 0);
  }, [stuckLine]);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const isWide = window.matchMedia("(min-width: 1100px)").matches;
      setWide(isWide);
      const bar = document.querySelector<HTMLElement>("[data-portal-topbar], header.sticky");
      const barH = bar && bar.offsetParent !== null && getComputedStyle(bar).position === "sticky" ? bar.getBoundingClientRect().height : 0;
      const railH = !isWide && rail.current ? rail.current.getBoundingClientRect().height : 0;
      el.style.setProperty("--pr-top", `${Math.round(barH)}px`);
      el.style.setProperty("--pr-ribbon-top", `${Math.round(isWide ? 0 : barH + railH)}px`);
      const w = scroller.current?.clientWidth ?? 0;
      if (w > 0) setBaseWidth((prev) => (Math.abs(prev - w) > 0.5 ? w : prev));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (rail.current) ro.observe(rail.current);
    if (scroller.current) ro.observe(scroller.current);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [active, load.status]);

  // ---- where the reader is -------------------------------------------------
  const pageEls = useCallback(() => Array.from(scroller.current?.querySelectorAll<HTMLElement>("[data-pr-page]") ?? []), []);

  const readPlace = useCallback((): { page: number; top: number; shown: number } | null => {
    const els = pageEls();
    if (els.length === 0) return null;
    // Two lines: just under the sticky bar (which heading is being read, and
    // the place to keep), and a third of the way down (which page is "the
    // page" to someone reading the middle of the screen).
    const line = stickyLine() + 24;
    const eye = stickyLine() + Math.max(24, (window.innerHeight - stickyLine()) * 0.32);
    let page = 0;
    let top = 0;
    let shown = 0;
    for (let i = 0; i < els.length; i++) {
      const r = els[i].getBoundingClientRect();
      if (r.top <= line) {
        page = i;
        top = r.height > 0 ? Math.min(1, Math.max(0, (line - r.top) / r.height)) : 0;
      }
      if (r.top <= eye) shown = i;
      else break;
    }
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
      page = els.length - 1;
      top = 1;
      shown = page;
    }
    return { page, top, shown };
  }, [pageEls, stickyLine]);

  const goTo = useCallback(
    (page: number, top: number, opts: { lead?: number } = {}) => {
      const el = pageEls()[page];
      if (!el) return;
      const r = el.getBoundingClientRect();
      const y = window.scrollY + r.top + r.height * top - stuckLine() - (opts.lead ?? 12);
      // Straight there: the app's gentle scrolling would take seconds across a long policy, and would lose the place when resizing.
      window.scrollTo({ top: Math.max(0, y), behavior: "instant" as ScrollBehavior });
    },
    [pageEls, stuckLine]
  );

  useEffect(() => {
    if (!active || !ready) return;
    let waiting = false;
    const onScroll = () => {
      if (waiting) return;
      waiting = true;
      requestAnimationFrame(() => {
        waiting = false;
        const p = readPlace();
        if (p) setPlace((prev) => (prev.page === p.page && prev.shown === p.shown && Math.abs(prev.top - p.top) < 0.004 ? prev : p));
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [active, ready, readPlace, baseWidth, zoom]);

  // Keep the same words under the reader's eyes when the page is resized or the size is changed.
  const holdPlace = useCallback(() => {
    const p = readPlace();
    if (p) anchor.current = { page: p.page, top: p.top };
  }, [readPlace]);

  // Leaving for another tab remembers the place; coming back returns to it (this runs before the restore below).
  const wasActive = useRef(active);
  const leftAt = useRef<{ page: number; top: number } | null>(null);
  if (wasActive.current && !active) leftAt.current = place;
  useLayoutEffect(() => {
    if (active && !wasActive.current && leftAt.current) anchor.current = leftAt.current;
    wasActive.current = active;
  }, [active]);

  useLayoutEffect(() => {
    const a = anchor.current;
    if (!a || !active) return;
    anchor.current = null;
    // At the very top of the policy the header stays in view; otherwise the same line returns to the same spot.
    if (a.page === 0 && window.scrollY < 4) return;
    goTo(a.page, a.top, { lead: 24 });
  }, [baseWidth, zoom, active, goTo]);

  useEffect(() => {
    const onResize = () => active && holdPlace();
    window.addEventListener("resize", onResize, { capture: true });
    return () => window.removeEventListener("resize", onResize, { capture: true } as any);
  }, [active, holdPlace]);

  // ---- which pages are drawn ----------------------------------------------
  const hasPages = baseWidth > 0;
  useEffect(() => {
    if (!ready || !active) return;
    const els = pageEls();
    const io = new IntersectionObserver(
      (entries) => {
        setVisible((prev) => {
          const next = new Set(prev);
          for (const e of entries) {
            const i = Number((e.target as HTMLElement).dataset.prPage);
            if (e.isIntersecting) next.add(i);
            else next.delete(i);
          }
          return next;
        });
      },
      { rootMargin: "120% 0px 120% 0px" }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [ready, active, hasPages, pageEls]);

  // ---- find in policy ------------------------------------------------------
  const matches: Match[] = useMemo(() => (ready && query.trim() ? findMatches(ready.texts, query) : []), [ready, query]);
  const current = matches.length > 0 ? matches[Math.min(matchAt, matches.length - 1)] : null;
  const searching = Boolean(query.trim());
  const searchable = !ready || !ready.textReady || ready.hasText;

  const marksByPage = useMemo(() => {
    const map = new Map<number, PageMark[]>();
    if (!ready) return map;
    matches.forEach((m) => {
      const pt = ready.texts[m.page];
      if (!pt) return;
      const list = map.get(m.page) ?? [];
      for (const piece of matchPieces(pt, m)) list.push({ ...piece, selected: m === current });
      map.set(m.page, list);
    });
    return map;
  }, [ready, matches, current]);
  const NO_MARKS = useMemo<PageMark[]>(() => [], []);

  const showMatch = useCallback(
    (m: Match | null) => {
      if (!m || !ready) return;
      const pt = ready.texts[m.page];
      const tc = ready.textContents[m.page];
      const page = ready.pages[m.page];
      const piece = pt ? matchPieces(pt, m)[0] : undefined;
      let top = 0;
      try {
        const item = piece && tc ? (tc.items as any[]).filter((it) => it.str !== undefined)[piece.item] : null;
        if (item && page) {
          const vp = page.getViewport({ scale: 1 });
          const [, vy] = vp.convertToViewportPoint(item.transform[4], item.transform[5] + (item.height || 0));
          top = Math.min(1, Math.max(0, vy / vp.height));
        }
      } catch {
        top = 0;
      }
      const room = Math.max(10, (window.innerHeight - stuckLine()) * 0.3);
      goTo(m.page, top, { lead: room });
    },
    [ready, goTo, stuckLine]
  );

  // A new search starts at its first match; the text arriving for more pages keeps the place.
  const lastQuery = useRef("");
  useEffect(() => {
    if (query === lastQuery.current) return;
    lastQuery.current = query;
    setMatchAt(0);
    if (query.trim() && matches.length > 0) showMatch(matches[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, matches]);

  function step(by: number) {
    if (matches.length === 0) return;
    const next = (Math.min(matchAt, matches.length - 1) + by + matches.length) % matches.length;
    setMatchAt(next);
    showMatch(matches[next]);
  }

  function clearFind(focus = true) {
    setQuery("");
    setMatchAt(0);
    if (focus) findInput.current?.focus({ preventScroll: true });
  }

  // ---- contents ------------------------------------------------------------
  const activeIndex = useMemo(() => activeEntry(contents, place.page, place.top), [contents, place]);

  function choose(entry: ContentsEntry) {
    setContentsOpen(false);
    goTo(entry.page, entry.top, { lead: 14 });
    const el = pageEls()[entry.page];
    el?.setAttribute("tabindex", "-1");
    el?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!contentsOpen) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setContentsOpen(false);
        contentsBtn.current?.focus();
      }
    };
    const away = (e: MouseEvent | TouchEvent) => {
      if (rail.current && !rail.current.contains(e.target as Node)) setContentsOpen(false);
    };
    document.addEventListener("keydown", key);
    document.addEventListener("mousedown", away);
    document.addEventListener("touchstart", away);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("mousedown", away);
      document.removeEventListener("touchstart", away);
    };
  }, [contentsOpen]);

  const onInternalLink = useCallback(
    async (dest: any) => {
      if (!ready) return;
      try {
        const d = typeof dest === "string" ? await ready.doc.getDestination(dest) : dest;
        if (!Array.isArray(d)) return;
        const index = typeof d[0] === "number" ? d[0] : await ready.doc.getPageIndex(d[0]);
        goTo(index, 0, { lead: 14 });
      } catch {
        // A link that points nowhere does nothing.
      }
    },
    [ready, goTo]
  );

  function setSize(z: ReaderZoom) {
    choseSize.current = true;
    if (z === zoomChoice) return;
    holdPlace();
    setZoom(z);
  }

  // On a phone the page's empty margins are trimmed to start with, so the
  // words are as large as the screen allows. Only before the person has
  // chosen a size themselves or started reading.
  useEffect(() => {
    if (!bounds || choseSize.current || zoomChoice !== "fit") return;
    if (baseWidth > 0 && baseWidth < 560 && window.scrollY < 40) {
      choseSize.current = true;
      setZoom("text");
    }
  }, [bounds, baseWidth, zoomChoice]);

  // "Larger text" starts each page at its words, not its left margin.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollLeft = zoomChoice === "text" && bounds ? Math.round(bounds.left * baseWidth * zoom) : 0;
  }, [zoomChoice, bounds, baseWidth, zoom]);

  const hasPdf = kind === "pdf";
  const showContents = hasPdf && ready !== null;
  const listId = `${uid}-contents`;
  const hitsId = `${uid}-hits`;

  const contentsList = showContents && (
    <nav aria-label="In this policy" id={listId} data-pr-contents className={cn(!wide && !contentsOpen && "hidden", !wide && "absolute inset-x-0 top-full z-30 mt-1 max-h-[min(60vh,420px)] overflow-auto rounded-2xl border border-charcoal/10 bg-white p-2 shadow-[0_10px_30px_rgba(41,39,53,0.12)]")}>
      <p className={cn("flex items-center justify-between px-3 text-[13px] font-bold text-charcoal", wide ? "mb-2.5 mt-6" : "mb-1 mt-1.5")}>
        In this policy <span className="text-xs font-normal text-charcoal/60">Page</span>
      </p>
      <ul>
        {contents.map((e, i) => (
          <li key={`${e.page}-${e.top}-${i}`}>
            <button
              type="button"
              aria-current={i === activeIndex ? "location" : undefined}
              onClick={() => choose(e)}
              className={cn(
                "my-[3px] flex min-h-[44px] w-full items-baseline justify-between gap-3.5 rounded-[9px] px-3 py-2.5 text-left text-sm leading-snug focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600",
                e.level > 0 && "pl-6",
                i === activeIndex ? "bg-lilac-100 font-bold text-lilac-700" : "text-charcoal/80 hover:bg-lilac-100 hover:text-lilac-700"
              )}
            >
              <span className="min-w-0 break-words">{e.title}</span>
              <span className={cn("shrink-0 text-[13px] tabular-nums", i === activeIndex ? "text-lilac-700" : "text-charcoal/60")}>{e.page + 1}</span>
            </button>
          </li>
        ))}
      </ul>
      {ready?.contentsFrom === "pages" && ready.textReady && <p className="px-3 pb-1 pt-2 text-xs text-charcoal/60">This file has no headings of its own, so its pages are listed.</p>}
      <div className={cn("border-t border-charcoal/10 px-3 py-4", wide ? "mt-4" : "mt-2")}>
        <a href={fileUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center gap-2 text-sm font-bold text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600">
          <ExternalLinkIcon className="h-4 w-4" />
          Open original PDF
        </a>
      </div>
    </nav>
  );

  return (
    <div ref={root} data-policy-reader data-pr-status={load.status} className={cn("grid items-start", wide ? "grid-cols-[245px_minmax(0,1fr)] gap-9" : "grid-cols-1 gap-0")}>
      {/* Find and contents: a column that stays in view on a wide screen, a bar that stays at the top on a narrow one. */}
      <div
        ref={rail}
        data-pr-rail
        className={cn("z-20", hasPdf ? "sticky" : "hidden", wide ? "top-5 max-h-[calc(100vh-36px)] overflow-auto pb-2 [scrollbar-width:thin]" : "top-[var(--pr-top)] -mx-4 bg-canvas px-4 pb-2.5 pt-1 md:-mx-8 md:px-8")}
      >
        <div className="relative">
          <div className="flex items-center gap-2">
            <label className={cn("flex h-11 min-w-0 flex-1 items-center gap-2 rounded-[11px] border border-charcoal/15 bg-white px-3 text-charcoal/60 focus-within:border-lilac-400 focus-within:ring-2 focus-within:ring-lilac-100", !searchable && "opacity-60")}>
              <SearchIcon className="h-4 w-4 shrink-0" />
              <span className="sr-only">Find in policy</span>
              <input
                ref={findInput}
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                disabled={!ready || !searchable}
                aria-describedby={searching ? hitsId : undefined}
                placeholder="Find in policy"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    step(e.shiftKey ? -1 : 1);
                  } else if (e.key === "Escape" && query) {
                    e.preventDefault();
                    e.stopPropagation();
                    clearFind();
                  }
                }}
                className="h-full w-full min-w-0 border-0 bg-transparent p-0 text-base text-charcoal outline-none placeholder:text-charcoal/50 focus:ring-0 [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button type="button" aria-label="Clear search" className="-mr-2 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-charcoal/60 hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600" onClick={() => clearFind()}>
                  <CloseIcon className="h-4 w-4" />
                </button>
              )}
            </label>
            {!wide && showContents && (
              <button
                ref={contentsBtn}
                type="button"
                aria-expanded={contentsOpen}
                aria-controls={listId}
                onClick={() => setContentsOpen((o) => !o)}
                className="flex h-11 shrink-0 items-center gap-2 rounded-[11px] border border-charcoal/15 bg-white px-3.5 text-sm font-bold text-charcoal hover:bg-lilac-100 hover:text-lilac-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600"
              >
                Contents
                <ChevronDownIcon className={cn("h-4 w-4 transition-transform", contentsOpen && "rotate-180")} />
              </button>
            )}
          </div>

          {searching && (
            <div className="flex items-center gap-1 pl-1.5 pt-1.5 text-[13px] text-charcoal/70" data-pr-matches>
              <span id={hitsId} role="status" aria-live="polite" className="mr-auto">
                {matches.length > 0 ? `${Math.min(matchAt, matches.length - 1) + 1} of ${matches.length}` : ready && !ready.textReady ? "Searching…" : "No matches"}
              </span>
              <button type="button" aria-label="Previous match" disabled={matches.length < 2} onClick={() => step(-1)} className="grid h-11 w-11 place-items-center rounded-lg text-lilac-700 hover:bg-lilac-100 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600">
                <ChevronRightIcon className="h-4 w-4 rotate-180" />
              </button>
              <button type="button" aria-label="Next match" disabled={matches.length < 2} onClick={() => step(1)} className="grid h-11 w-11 place-items-center rounded-lg text-lilac-700 hover:bg-lilac-100 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600">
                <ChevronRightIcon className="h-4 w-4" />
              </button>
            </div>
          )}
          {ready && ready.textReady && !ready.hasText && (
            <p className="px-1.5 pt-2 text-[13px] text-charcoal/70" data-pr-scan>
              This document is a scan (pictures of pages), so its words can’t be searched here.
            </p>
          )}
          {contentsList}
        </div>
      </div>

      <section aria-label="Policy document" className="min-w-0 rounded-[18px] border border-charcoal/10 bg-white">
        <div ref={ribbon} data-pr-ribbon className="sticky top-[var(--pr-ribbon-top)] z-10 flex min-h-[58px] items-center justify-between gap-3 rounded-t-[18px] border-b border-charcoal/10 bg-white px-4 py-2 sm:px-7">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
            <span data-pr-tag className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2.5 py-1 text-[13px] font-bold", TAG_TONE[tag.tone])}>
              <i aria-hidden="true" className={cn("h-1.5 w-1.5 rounded-full", DOT_TONE[tag.tone])} />
              {tag.label}
            </span>
            {notice && <span className="text-[13px] text-charcoal/70">{notice}</span>}
          </div>
          {hasPdf && ready && (
            <div className="flex shrink-0 items-center gap-3.5">
              <span data-pr-pageno className="whitespace-nowrap text-[13px] tabular-nums text-charcoal/70" aria-label={`Page ${place.shown + 1} of ${pageCount}`}>
                {place.shown + 1} / {pageCount}
              </span>
              <span className="h-6 w-px bg-charcoal/10" aria-hidden="true" />
              <PopMenu
                dataName="size"
                label={`Reading size: ${zoomLabel(zoomChoice)}`}
                button={<span aria-hidden="true">Aa</span>}
                buttonClassName="grid h-11 min-w-[40px] place-items-center rounded-lg px-1 text-[17px] font-bold text-charcoal hover:bg-lilac-100 hover:text-lilac-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600"
                items={ZOOM_STEPS.filter((z) => z !== "text" || bounds !== null).map((z) => ({ key: String(z), label: zoomLabel(z), pressed: zoomChoice === z, onSelect: () => setSize(z) }))}
              />
            </div>
          )}
        </div>

        <div ref={scroller} data-pr-scroller className={cn("rounded-b-[18px]", zoom > 1 ? "overflow-x-auto" : "overflow-x-hidden")} tabIndex={zoom > 1 ? 0 : undefined} aria-label={zoom > 1 ? "Policy pages, enlarged. Scroll sideways to see the whole page." : undefined}>
          {kind === "image" && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={fileUrl} alt={`${filename} (picture of the document)`} className="mx-auto block h-auto max-w-full" />
          )}
          {kind === "image" && <p className="border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal/70">This document is a picture, so its words can’t be searched here.</p>}

          {kind === "other" && (
            <Panel title="This file can’t be shown on the page" body={`${filename} isn’t a PDF. Download the original to read it.`}>
              <a className="btn-primary" href={downloadUrl} download>
                <DownloadIcon className="h-4 w-4" />
                Download original
              </a>
            </Panel>
          )}

          {hasPdf && load.status === "loading" && (
            <div role="status" aria-live="polite" className="px-6 py-10 sm:px-12" data-pr-loading>
              <span className="sr-only">Loading the document…</span>
              <div className="animate-pulse space-y-4" aria-hidden="true">
                <div className="h-7 w-2/3 rounded-md bg-charcoal/[0.07]" />
                <div className="h-4 w-full rounded bg-charcoal/[0.06]" />
                <div className="h-4 w-11/12 rounded bg-charcoal/[0.06]" />
                <div className="h-4 w-4/5 rounded bg-charcoal/[0.06]" />
                <div className="h-40 w-full rounded-lg bg-charcoal/[0.05]" />
              </div>
            </div>
          )}

          {hasPdf && load.status === "problem" && (
            <Panel title={PROBLEM_TEXT[load.problem].title} body={PROBLEM_TEXT[load.problem].body} alert>
              {load.problem === "expired" ? (
                <a className="btn-primary" href="/login">
                  Sign in again
                </a>
              ) : load.problem === "failed" || load.problem === "notfound" ? (
                <button type="button" className="btn-primary" onClick={() => setAttempt((a) => a + 1)}>
                  Try again
                </button>
              ) : null}
              {(load.problem === "failed" || load.problem === "invalid" || load.problem === "locked") && (
                <>
                  <a className="btn-secondary" href={fileUrl} target="_blank" rel="noopener noreferrer">
                    Open original PDF
                  </a>
                  <a className="btn-secondary" href={downloadUrl} download>
                    Download
                  </a>
                </>
              )}
            </Panel>
          )}

          {ready && (
            <div className="pr-pages" style={{ width: baseWidth > 0 ? baseWidth * zoom : undefined }}>
              {baseWidth > 0 &&
                ready.sizes.map((size, i) => (
                  <div key={i} className={cn(i > 0 && "border-t border-charcoal/10")}>
                    <PdfPage
                      pdfjs={ready.pdfjs}
                      page={ready.pages[i]}
                      index={i}
                      pageCount={pageCount}
                      size={size}
                      cssWidth={Math.max(40, Math.floor(baseWidth * zoom * (size.w / maxW)))}
                      draw={active && visible.has(i)}
                      textContent={ready.textContents[i]}
                      marks={marksByPage.get(i) ?? NO_MARKS}
                      onInternalLink={onInternalLink}
                    />
                  </div>
                ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function Panel({ title, body, alert = false, children }: { title: string; body: string; alert?: boolean; children?: React.ReactNode }) {
  return (
    <div role={alert ? "alert" : undefined} className="flex flex-col items-start gap-3 px-6 py-10 sm:px-12" data-pr-panel>
      <h2 className="text-lg font-semibold text-charcoal">{title}</h2>
      <p className="max-w-prose text-sm text-charcoal/80">{body}</p>
      {children && <div className="mt-1 flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
