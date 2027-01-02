"use client";

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { CloseIcon, DownloadIcon, ExpandIcon, LockIcon, ShareIcon } from "@/components/icons";
import { getShareRoster, saveRosterNames } from "@/lib/actions/roster-share";
import { ReorderStaff } from "@/components/roster/reorder-staff";
import { applyOrder, readOrder, workingFirst, writeOrder, type OrderScope } from "@/lib/roster-share-order";
import { entryText, rosterSheet, shareFileName, shareNames, weekRange, type RosterSheet, type ShareRoster } from "@/lib/roster-share";
import { drawRosterJpeg, RosterTooLargeError } from "@/lib/roster-share-image";
import { cn } from "@/lib/utils";

// Share roster (p218): checks the week as an image, then downloads it or
// hands it to the phone's own share sheet. The image is made in this
// browser, and nothing is uploaded, posted or approved.

type Room = { id: string; name: string };
type Ctx = {
  open: boolean;
  setOpen: (v: boolean) => void;
  setEditing: (v: boolean) => void;
  editing: boolean;
  weekStartDate: string;
  room: Room | null;
  status: string;
  button: React.RefObject<HTMLButtonElement>;
  /** Where the page was when sharing started. */
  scroll: React.MutableRefObject<number>;
};
const ShareContext = createContext<Ctx | null>(null);

/** `status` changes whenever the saved roster does, so an open preview follows it. */
export function RosterShareProvider({ weekStartDate, room, status, children }: { weekStartDate: string; room: Room | null; status: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const scroll = useRef(0);
  const value = useMemo(() => ({ open, setOpen, editing, setEditing, weekStartDate, room, status, button, scroll }), [open, editing, weekStartDate, room, status]);
  return <ShareContext.Provider value={value}>{children}</ShareContext.Provider>;
}

/** The roster tells Share roster when a shift or other panel is open in it. */
export function useRosterEditing(editing: boolean) {
  const set = useContext(ShareContext)?.setEditing;
  useEffect(() => set?.(editing), [set, editing]);
}

export function ShareRosterButton() {
  const ctx = useContext(ShareContext);
  if (!ctx) return null;
  return (
    <button ref={ctx.button} type="button" className={cn("btn-secondary", ctx.open && "!border-lilac-400 !bg-lilac-50")} aria-expanded={ctx.open} onClick={() => { if (!ctx.open) ctx.scroll.current = window.scrollY; ctx.setOpen(!ctx.open); }} data-share-roster>
      <ShareIcon />
      Share roster
    </button>
  );
}

/** The rest of the roster page. While sharing, it's hidden on screen but
 * still there, so anything being edited is kept and printing is unchanged. */
export function RosterShareArea({ children }: { children: ReactNode }) {
  const ctx = useContext(ShareContext)!;
  const { open, setOpen, button, scroll } = ctx;
  useEffect(() => {
    if (!open) return;
    const back = button.current;
    return () => {
      // After the roster is showing again.
      requestAnimationFrame(() => {
        window.scrollTo({ top: scroll.current, behavior: "instant" as ScrollBehavior });
        back?.focus({ preventScroll: true });
      });
    };
  }, [open, button, scroll]);
  return (
    <>
      {open && <SharePanel key={`${ctx.weekStartDate}|${ctx.room?.id ?? ""}`} ctx={ctx} onClose={() => setOpen(false)} />}
      <div className={open ? "hidden print:contents" : "contents"}>{children}</div>
    </>
  );
}

// For this browser tab only. A new week starts with the numbers on.
const NUMBERS_KEY = (week: string) => `roster-share-numbers-off:${week}`;
const readNumbers = (week: string) => {
  try {
    return sessionStorage.getItem(NUMBERS_KEY(week)) !== "1";
  } catch {
    return true;
  }
};
const saveNumbers = (week: string, on: boolean) => {
  try {
    if (on) sessionStorage.removeItem(NUMBERS_KEY(week));
    else sessionStorage.setItem(NUMBERS_KEY(week), "1");
  } catch {
    /* Private browsing: the switch still works, it just isn't remembered. */
  }
};
/** Names typed here but not saved last until Earlydesk is closed or reloaded. Empty means "use their first name and last initial". */
let typedNames: Record<string, string> = {};

/** What an image was made from. A picture is only sent while this is still what's on screen. */
type Source = { roster: ShareRoster | null; numbers: boolean; names: Record<string, string>; order: string[] | null };
type Picture = { file: File; url: string; sheet: RosterSheet; width: number; height: number; source: Source };
const FAILED = "The image couldn't be made. Check your connection and try again.";

function SharePanel({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const { weekStartDate } = ctx;
  const heading = useId(), switchId = useId(), panel = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<Room | null>(ctx.room);
  const [roster, setRoster] = useState<ShareRoster | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [orderTurn, setOrderTurn] = useState(0);
  const [orderNote, setOrderNote] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [drawError, setDrawError] = useState<string | null>(null);
  const [numbers, setNumbers] = useState(() => readNumbers(weekStartDate));
  const [names, setNames] = useState(typedNames);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const sheetOpen = useRef(false);
  const [savingNames, setSavingNames] = useState(false);
  const [namesNote, setNamesNote] = useState<string | null>(null);

  // --- Latest saved records. Only the newest request counts. ---
  const turn = useRef(0);
  const load = useCallback(
    async (quiet: boolean) => {
      const mine = ++turn.current;
      if (!quiet) {
        setRoster(null);
        setLoadError(null);
      }
      const r = await getShareRoster(weekStartDate, room?.id ?? null).catch(() => ({ ok: false as const, error: "The roster couldn't be loaded, so no image was made. Check your connection and try again." }));
      if (mine !== turn.current) return;
      if (!r.ok) {
        setRoster(null);
        setLoadError(r.error);
      } else {
        setLoadError(null);
        setViewer(r.viewer);
        setRoster((old) => (old && JSON.stringify(old) === JSON.stringify(r.roster) ? old : r.roster));
      }
    },
    [weekStartDate, room]
  );
  useEffect(() => {
    load(false);
    return () => void turn.current++;
  }, [load, ctx.status]);
  // Back to this tab after a while away: check nothing has changed.
  useEffect(() => {
    const check = () => document.visibilityState === "visible" && load(true);
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [load]);

  const countsMissing = Boolean(roster && numbers && !roster.counts);
  const empty = Boolean(roster && roster.people.length === 0);

  // --- The manager's own order for this week, if they've set one (p221). Read from this browser, never the server. ---
  const scope = useMemo<OrderScope | null>(() => (roster && viewer ? { userId: viewer, centre: roster.centreName, week: roster.weekStartDate, roomId: roster.room?.id ?? null } : null), [roster, viewer]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const order = useMemo(() => (scope ? readOrder(scope) : null), [scope, orderTurn]);
  const setOrder = (next: string[] | null, note: string | null = null) => {
    if (!scope) return;
    const kept = writeOrder(scope, next);
    setOrderNote(kept ? note : "This browser couldn't save the order, so it lasts until you close or reload Earlydesk.");
    setOrderTurn((n) => n + 1);
  };
  // People who've left this week's roster are dropped from the saved order, and anyone new is kept at the bottom.
  useEffect(() => {
    if (!scope || !roster || !order) return;
    const now = applyOrder(roster.people, order).map((p) => p.key);
    if (now.length && now.join() !== order.join()) writeOrder(scope, now);
  }, [scope, roster, order]);

  // --- The image. Until the new one is ready the old one can be seen, but not sent. ---
  const source = useMemo<Source>(() => ({ roster, numbers, names, order }), [roster, numbers, names, order]);
  useEffect(() => {
    // Different roster records: nothing from the old ones stays up.
    setPicture((old) => (old && roster && old.source.roster === roster && !empty && !countsMissing ? old : null));
    setDrawError(null);
    setNote(null);
    if (!roster || empty || countsMissing) return;
    let live = true;
    let url: string | null = null;
    const wait = setTimeout(async () => {
      try {
        const sheet = rosterSheet({ ...roster, people: named(roster.people, names) }, { showCounts: numbers, corrections: names, order });
        const { blob, width, height } = await drawRosterJpeg(sheet);
        if (!live) return;
        url = URL.createObjectURL(blob);
        setPicture({ file: new File([blob], shareFileName(roster), { type: "image/jpeg" }), url, sheet, width, height, source });
      } catch (e) {
        if (live) setPicture(null);
        if (live) setDrawError(e instanceof RosterTooLargeError ? "This week is too long for one readable image. Share one room at a time instead." : FAILED);
      }
    }, 120);
    return () => {
      live = false;
      clearTimeout(wait);
      // Later, in case a download has only just started.
      if (url) setTimeout(URL.revokeObjectURL, 60_000, url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, empty, countsMissing, attempt]);

  // --- Focus and Escape. On a phone or tablet it covers the page, so Tab stays inside. ---
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: "nearest" });
    const phone = window.matchMedia("(max-width: 1279px)");
    const lock = () => (document.body.style.overflow = phone.matches ? "hidden" : "");
    lock();
    phone.addEventListener("change", lock);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key !== "Tab" || !phone.matches || !panel.current) return;
      const all = Array.from(panel.current.querySelectorAll<HTMLElement>("button:not(:disabled), input, a[href], summary")).filter((x) => x.offsetParent);
      const first = all[0], last = all[all.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === panel.current)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      phone.removeEventListener("change", lock);
      document.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The picture, once it matches everything chosen. Only this is ever downloaded or shared. */
  const finished = picture?.source === source ? picture : null;
  const canShare = Boolean(picture && typeof navigator.canShare === "function" && typeof navigator.share === "function" && navigator.canShare({ files: [picture.file] }));
  const download = () => {
    if (!finished) return;
    const a = document.createElement("a");
    a.href = finished.url;
    a.download = finished.file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setNote("JPEG downloaded.");
  };
  const share = () => {
    if (!finished || sheetOpen.current) return;
    sheetOpen.current = true;
    setNote(null);
    setSharing(true);
    // Called straight from the tap, with the file already made: phones refuse it otherwise.
    navigator
      .share({ files: [finished.file] })
      .catch((e: unknown) => {
        if ((e as { name?: string } | null)?.name !== "AbortError") setNote("Sharing didn't open. Download the JPEG and attach it instead.");
      })
      .finally(() => {
        sheetOpen.current = false;
        setSharing(false);
      });
  };

  const problem = loadError ?? drawError;
  const busy = !problem && !empty && !countsMissing && !picture;
  const fallbackNames = roster ? shareNames(roster.people.map((p) => ({ ...p, rosterName: null }))) : {};
  // The same names, in the same order, as the image.
  const inOrder = roster ? applyOrder(roster.people, order) : [];
  const shownNames = roster ? shareNames(named(roster.people, names), names) : {};
  const unsaved = roster ? roster.people.filter((p) => p.key in names) : [];
  const setName = (key: string, v: string) =>
    setNames((old) => {
      const next = { ...old, [key]: v };
      if (v.trim() === (roster?.people.find((p) => p.key === key)?.rosterName ?? "")) delete next[key];
      return (typedNames = next);
    });
  const saveNames = async () => {
    setSavingNames(true);
    setNamesNote(null);
    const r = await saveRosterNames(unsaved.map((p) => ({ staffId: p.key, name: names[p.key] }))).catch(() => ({ ok: false as const, error: "The names couldn't be saved. Check your connection and try again." }));
    if (r.ok) {
      await load(true);
      setNames((typedNames = {}));
    }
    setNamesNote(r.ok ? "Names saved." : r.error);
    setSavingNames(false);
  };
  const retry = () => (drawError && !loadError ? setAttempt((n) => n + 1) : load(false));
  const centre = roster?.centreName;

  return (
    <section
      ref={panel}
      tabIndex={-1}
      role="dialog"
      aria-labelledby={heading}
      className="fixed inset-0 z-50 flex flex-col bg-white outline-none xl:static xl:z-auto xl:grid xl:grid-cols-[minmax(0,1fr)_22rem] xl:grid-rows-[auto_1fr] xl:rounded-2xl xl:border xl:border-charcoal/10 print:hidden"
      data-share-panel
    >
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-charcoal/10 bg-white px-5 py-3.5 xl:hidden">
        <div>
          <h2 className="text-lg font-semibold text-charcoal">Share roster</h2>
          <p className="text-sm text-charcoal/70">{[centre, weekRange(weekStartDate)].filter(Boolean).join(" · ")}</p>
        </div>
        <span className="flex items-center gap-1">
          {picture && <ZoomButton zoom={zoom} onClick={() => setZoom(!zoom)} className="grid" />}
          <CloseButton onClick={onClose} />
        </span>
      </header>

      {/* On a phone or tablet this part scrolls and the buttons stay in reach below it. */}
      <div className="min-h-0 flex-1 overflow-y-auto xl:contents">
      <div className="relative bg-lilac-50 xl:row-span-2 xl:min-w-0 xl:rounded-l-2xl">
      <div className={zoom ? "overflow-auto xl:max-h-[calc(100vh-8rem)] xl:rounded-l-2xl" : "flex justify-center p-3 xl:p-6 xl:pt-16 2xl:pt-6"} tabIndex={zoom ? 0 : undefined} aria-label={zoom ? "Roster image, enlarged" : undefined} data-share-preview>
        {picture && (
          <>
            {/* The finished file itself, not a copy of it. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={picture.url} width={picture.width} height={picture.height} alt={`Weekly roster, ${picture.sheet.range}. The same details are in the table that follows.`} className={zoom ? "h-auto w-[250%] max-w-none xl:w-[1100px]" : "h-auto w-full max-w-[34rem] rounded-xl shadow-cardHover"} aria-busy={!finished} data-share-image={finished ? "ready" : "updating"} />
            <SheetTable sheet={picture.sheet} />
          </>
        )}
        {!picture && (
          <div className="flex min-h-[16rem] w-full flex-col items-center justify-center gap-3 px-4 text-center text-sm text-charcoal/70 xl:min-h-[28rem]" role={problem ? "alert" : "status"}>
            {busy && <p>Preparing the image…</p>}
            {problem && (
              <>
                <p className="max-w-sm text-charcoal" data-share-error>{problem}</p>
                <button type="button" className="btn-secondary" onClick={retry}>Try again</button>
              </>
            )}
            {empty && !problem && (
              <p className="max-w-sm" data-share-empty>
                <span className="block text-base font-semibold text-charcoal">Nothing to share yet</span>
                {room ? `Nobody has a shift, annual leave or a statutory holiday in ${room.name} this week.` : "Nobody has a shift, annual leave, a statutory holiday or a day on call this week. Add shifts to the roster first."}
              </p>
            )}
            {countsMissing && !empty && !problem && (
              <>
                <p className="max-w-sm text-charcoal" data-share-counts-missing>Child numbers couldn&apos;t be loaded. Try again, or share the roster without them.</p>
                <span className="flex flex-wrap justify-center gap-2">
                  <button type="button" className="btn-secondary" onClick={() => load(false)}>Try again</button>
                  <button type="button" className="btn-ghost" onClick={() => { setNumbers(false); saveNumbers(weekStartDate, false); }}>Turn child numbers off</button>
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {picture && <ZoomButton zoom={zoom} onClick={() => setZoom(!zoom)} className="absolute right-3 top-3 hidden border border-charcoal/10 bg-white shadow-cardHover xl:grid" />}
      </div>

      <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-5 py-4 xl:mx-0 xl:px-6 xl:pb-2 xl:pt-6">
        <div className="hidden items-start justify-between gap-3 border-b border-charcoal/10 pb-4 xl:flex">
          <div>
            <h2 id={heading} className="text-xl font-semibold text-charcoal">Share roster</h2>
            <p className="mt-0.5 text-sm text-charcoal/70">{[centre, weekRange(weekStartDate)].filter(Boolean).join(" · ")}</p>
          </div>
          <CloseButton onClick={onClose} />
        </div>

        {ctx.editing && (
          <p className="rounded-xl bg-status-attentionBg px-3.5 py-3 text-sm text-charcoal" data-share-unsaved>
            You have something open on the roster. Anything you haven&apos;t saved isn&apos;t in this image.{" "}
            <button type="button" className="font-medium text-lilac-700 underline underline-offset-2" onClick={onClose}>Back to the roster</button>
          </p>
        )}

        {ctx.room && (
          <fieldset data-share-scope>
            <legend className="text-sm font-semibold text-charcoal">Who&apos;s in the image</legend>
            {[ctx.room, null].map((r) => (
              <label key={r?.id ?? "all"} className="flex min-h-[40px] cursor-pointer items-center gap-2.5 text-sm text-charcoal">
                <input type="radio" name="share_scope" className="h-4 w-4 accent-charcoal" checked={(room?.id ?? null) === (r?.id ?? null)} onChange={() => setRoom(r)} />
                {r ? `${r.name} only` : "All rooms"}
              </label>
            ))}
          </fieldset>
        )}

        <div className="border-b border-charcoal/10 pb-4">
          <label htmlFor={switchId} className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3">
            <span className="text-sm font-semibold text-charcoal">Show child numbers</span>
            <span className="flex items-center gap-2.5 text-sm text-charcoal/70">
              {numbers ? "On" : "Off"}
              <input id={switchId} type="checkbox" role="switch" className="peer sr-only" checked={numbers} onChange={(e) => { setNumbers(e.target.checked); saveNumbers(weekStartDate, e.target.checked); }} aria-describedby={`${switchId}-help`} data-share-numbers />
              <span aria-hidden="true" className="relative inline-flex h-6 w-11 shrink-0 rounded-full bg-charcoal/50 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-lilac-700 peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-charcoal peer-focus-visible:ring-offset-2" />
            </span>
          </label>
          <p id={`${switchId}-help`} className="text-sm text-charcoal/70">{room ? `Include ${room.name}'s booked children in the JPEG, for this week only.` : "Include room counts and daily totals in the JPEG, for this week only."}</p>
        </div>

        <p className="hidden items-start gap-2.5 text-sm text-charcoal/70 xl:flex">
          <LockIcon className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Pay and private notes stay in Earlydesk. Sick and unpaid leave show as no shift.</span>
        </p>

        {roster && roster.people.length > 0 && (
          <details className="text-sm" data-share-names>
            <summary className="flex min-h-[40px] cursor-pointer items-center font-medium text-lilac-700">Change a name</summary>
            <p className="mb-2 text-charcoal/70">
              {roster.savesNames
                ? "Type the name they go by, such as Zac for Zachary. Save it to use it every week. Their full name stays the same everywhere else."
                : "For this image only. Staff records don't change. Names you type last until you close or reload Earlydesk."}
            </p>
            <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto p-0.5">
              {roster.people.map((p) => (
                <li key={p.key}>
                  <label className="flex flex-col gap-1 text-charcoal/70">
                    {p.fullName ?? "Name not found"}
                    <NameInput value={names[p.key] ?? p.rosterName ?? ""} placeholder={fallbackNames[p.key]} onChange={(v) => setName(p.key, v)} />
                  </label>
                </li>
              ))}
            </ul>
            {roster.savesNames && unsaved.length > 0 && (
              <button type="button" className="btn-secondary mt-3 min-h-[44px] w-full" onClick={saveNames} disabled={savingNames} data-save-names>
                {savingNames ? "Saving…" : unsaved.length === 1 ? "Save this name" : `Save these ${unsaved.length} names`}
              </button>
            )}
            <p role="status" className={cn("mt-2 text-charcoal", !namesNote && "sr-only")} data-names-note>{namesNote}</p>
          </details>
        )}

        {roster && roster.people.length > 1 && (
          <details className="-mt-4 text-sm" data-share-order>
            <summary className="flex min-h-[40px] cursor-pointer items-center font-medium text-lilac-700">Reorder staff</summary>
            <p className="mb-2 text-charcoal/70">Drag staff into the order you&apos;d like them to appear. This only applies to this week&apos;s shared roster.</p>
            <div className="mb-2 flex flex-wrap gap-x-5">
              <button
                type="button"
                className="min-h-[40px] rounded font-medium text-lilac-700 underline-offset-4 hover:underline"
                onClick={() => {
                  const next = workingFirst(inOrder);
                  if (next.join() === inOrder.map((p) => p.key).join()) setOrderNote("Working staff are already first.");
                  else setOrder(next, "Working staff are now first.");
                }}
                data-working-first
              >
                Working staff first
              </button>
              <button type="button" className="min-h-[40px] rounded font-medium text-charcoal/70 underline-offset-4 hover:underline disabled:cursor-default disabled:text-charcoal/40 disabled:no-underline" disabled={!order} onClick={() => setOrder(null, "Back to the roster's own order.")} data-reset-order>
                Reset order
              </button>
            </div>
            <ReorderStaff rows={inOrder.map((p) => ({ key: p.key, name: shownNames[p.key] }))} onOrder={(keys) => setOrder(keys)} />
            <p role="status" className={cn("mt-2 text-charcoal/70", !orderNote && "sr-only")} data-order-note>{orderNote}</p>
          </details>
        )}

        {roster?.checks.map((c) => <p key={c} className="rounded-xl bg-status-attentionBg px-3.5 py-3 text-sm text-charcoal" data-share-check>{c}</p>)}

        {roster && roster.status === "draft" && (
          <p className="rounded-xl bg-status-attentionBg px-3.5 py-3 text-sm text-charcoal" data-share-draft>
            <span className="block font-semibold text-amber-900">Draft roster</span>
            The image will show “Draft” until you approve this week&apos;s roster.
          </p>
        )}
        {roster?.needsReview && (
          <p className="rounded-xl bg-status-attentionBg px-3.5 py-3 text-sm text-charcoal" data-share-review>
            <span className="block font-semibold text-amber-900">Needs review</span>
            This week was approved, then changed. The image will say “Needs review” until it&apos;s approved again.
          </p>
        )}

      </div>
      </div>

        <div className="flex shrink-0 flex-col items-center gap-2 border-t border-charcoal/10 bg-white px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 xl:sticky xl:top-4 xl:self-start xl:rounded-br-2xl xl:border-0 xl:px-6 xl:pb-6">
          <p role="status" className={cn("text-sm text-charcoal/70", !note && "sr-only")} data-share-note>{note}</p>
          {picture && !canShare && <p className="text-sm text-charcoal/70" data-share-unsupported>This browser can&apos;t share a picture straight to an app. Download it, then attach it to your group chat.</p>}
          {canShare && (
            <button type="button" className="btn-primary min-h-[46px] w-full max-w-xl xl:order-last xl:!border xl:!border-charcoal/15 xl:!bg-white xl:!text-charcoal xl:hover:!bg-cream" onClick={share} disabled={sharing || !finished} data-share-jpeg>
              <ShareIcon />
              Share JPEG
            </button>
          )}
          <button type="button" className={cn("min-h-[46px] w-full max-w-xl", canShare ? "btn-secondary xl:!border-transparent xl:!bg-charcoal xl:!text-white" : "btn-primary")} onClick={download} disabled={!finished} data-download-jpeg>
            <DownloadIcon className="h-4 w-4" />
            Download JPEG
          </button>
        </div>
    </section>
  );
}

function ZoomButton({ zoom, onClick, className }: { zoom: boolean; onClick: () => void; className: string }) {
  const label = zoom ? "Show the whole image" : "Zoom in";
  return (
    <button type="button" onClick={onClick} className={cn("h-10 w-10 place-items-center rounded-lg text-charcoal hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700", className)} aria-pressed={zoom} aria-label={label} title={label} data-share-zoom>
      <ExpandIcon />
    </button>
  );
}

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="Close" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-charcoal/70 hover:bg-charcoal/5 hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal" data-share-close>
      <CloseIcon className="h-5 w-5" />
    </button>
  );
}

/** Clearing a saved name goes back to their first name and last initial straight away. */
const named = <T extends { key: string; rosterName: string | null }>(people: T[], typed: Record<string, string>): T[] => people.map((p) => (typed[p.key]?.trim() === "" ? { ...p, rosterName: null } : p));

/** Redraws once they stop typing, not on every letter. */
function NameInput({ value, placeholder, onChange }: { value: string; placeholder: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  const save = useRef(onChange);
  save.current = onChange;
  useEffect(() => {
    if (text === value) return;
    const t = setTimeout(() => save.current(text), 500);
    return () => clearTimeout(t);
  }, [text, value]);
  return <input className="input min-h-[40px]" maxLength={40} value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)} onBlur={() => text !== value && save.current(text)} />;
}

/** The image in words, for screen readers. */
function SheetTable({ sheet }: { sheet: RosterSheet }) {
  return (
    <div className="sr-only" data-share-text>
      <p>{[`Weekly roster, ${sheet.status}${sheet.needsReview ? ", needs review" : ""}`, sheet.centre, sheet.range, sheet.roomOnly && `${sheet.roomOnly} only`].filter(Boolean).join(". ")}.</p>
      {sheet.notices.map((n) => <p key={n.when}>{n.when}: {n.text}.</p>)}
      {sheet.counts && (
        <table>
          <caption>Children booked</caption>
          <thead><tr><th scope="col">Room</th>{sheet.heads.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>
            {sheet.counts.rooms.map((r) => <tr key={r.name}><th scope="row">{r.name}</th>{r.days.map((n, i) => <td key={i}>{n}</td>)}</tr>)}
            {sheet.counts.total && <tr><th scope="row">Whole centre</th>{sheet.counts.total.map((n, i) => <td key={i}>{n}</td>)}</tr>}
          </tbody>
        </table>
      )}
      <table>
        <caption>Staff</caption>
        <thead><tr><th scope="col">Name</th>{sheet.heads.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{sheet.rows.map((r) => <tr key={r.name} data-share-row={r.name}><th scope="row">{r.name}</th>{r.days.map((d, i) => <td key={i}>{d.length ? d.map(entryText).join("; ") : "No shift"}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
