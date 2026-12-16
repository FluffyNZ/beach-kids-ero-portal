"use client";

// Photos: the gallery grid. Filters, photos grouped by the day they were
// taken (newest first), thumbnails that load as they scroll into view, more
// photos as you reach the end, selecting several for one change, and the
// viewer. Admin logins only (the page checks before rendering this).
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChildPicker } from "@/components/photos/child-picker";
import { PhotoViewer } from "@/components/photos/photo-viewer";
import { CloseIcon } from "@/components/icons";
import { addToAlbum, archivePhotos, bulkUpdatePhotos, deletePhotosForever, downloadPhotos, loadPhotoPage, removeFromAlbum, restorePhotos, setAlbumCover } from "@/lib/actions/photos";
import { CENTRE_WIDE, dayHeading, filtersQuery, groupByDay, nzDate, type PhotoFilters } from "@/lib/photos/rules";
import type { GridPhoto, PhotoContext, PhotoCursor } from "@/lib/data/photos";

type Size = "s" | "m" | "l";
// Days sit side by side, as in a photo app: each tile is a fixed size
// (a third of a phone's width at Medium), and a day's photos wrap.
const TILE: Record<Size, string> = {
  s: "[--tile:calc((100vw_-_2.75rem)_/_4)] sm:[--tile:6.5rem]",
  m: "[--tile:calc((100vw_-_2.6rem)_/_3)] sm:[--tile:9.75rem]",
  l: "[--tile:calc((100vw_-_2.4rem)_/_2)] sm:[--tile:14.5rem]",
};

export function PhotoGallery({
  initial,
  filters,
  ctx,
  basePath = "/photos",
  albumId = null,
  emptyText,
  childMode = null,
}: {
  initial: { items: GridPhoto[]; next: PhotoCursor };
  filters: PhotoFilters;
  ctx: PhotoContext;
  basePath?: string;
  /** Inside an album: "Remove from album" is offered. */
  albumId?: string | null;
  emptyText: string;
  /** On a child's profile: filters by month, room and album (the child is fixed). */
  childMode?: ChildMode | null;
}) {
  const router = useRouter();
  const [items, setItems] = useState(initial.items);
  const [next, setNext] = useState<PhotoCursor>(initial.next);
  const [loading, setLoading] = useState(false);
  const [size, setSize] = useState<Size>("m");
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [viewing, setViewing] = useState<number | null>(null);
  const [bulk, setBulk] = useState<null | "tag" | "room" | "album" | "delete">(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);
  const deletedView = filters.view === "deleted";
  const search = useMemo(() => {
    const s: Record<string, string> = {};
    if (filters.view !== "all") s.view = filters.view;
    if (filters.child) s.child = filters.child;
    if (filters.room) s.room = filters.room;
    if (filters.from) s.from = filters.from;
    if (filters.to) s.to = filters.to;
    if (filters.uploader) s.by = filters.uploader;
    if (filters.album) s.album = filters.album;
    return s;
  }, [filters]);

  // A new set of filters (or a refresh after a change) starts the list again.
  useEffect(() => {
    setItems(initial.items);
    setNext(initial.next);
    setSelected(new Set());
  }, [initial]);

  // More photos as the end of the list comes into view.
  useEffect(() => {
    const el = end.current;
    if (!el || !next) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !loading) more();
    }, { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  });
  const more = () => {
    if (!next || loading) return;
    setLoading(true);
    loadPhotoPage(search, next).then((r) => {
      setLoading(false);
      if (!r.ok) return setMessage(r.error);
      setItems((x) => [...x, ...r.items.filter((p) => !x.some((y) => y.id === p.id))]);
      setNext(r.next);
    });
  };

  const go = (f: Partial<PhotoFilters>) => router.push(`${basePath}${filtersQuery({ ...filters, ...f }, childMode?.extraQuery ?? {})}`);
  const [downloading, setDownloading] = useState(false);
  const download = async () => {
    if (!selectedIds.length || downloading) return;
    setDownloading(true);
    const ids = selectedIds.slice(0, 50);
    const r = await downloadPhotos(ids);
    setDownloading(false);
    if (!r.ok) return setMessage(r.error);
    // One file at a time, so the browser doesn't block them.
    for (const f of r.files) {
      const a = document.createElement("a");
      a.href = f.url;
      a.download = f.name;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      await new Promise((res) => setTimeout(res, 350));
    }
    setMessage(`Downloading ${r.files.length} photo${r.files.length === 1 ? "" : "s"}${selectedIds.length > 50 ? " (the first 50 selected; download the rest next)" : ""}.`);
  };
  const groups = groupByDay(items);
  const today = nzDate(new Date().toISOString());
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const selectedIds = Array.from(selected);
  const afterChange = (msg: string, removed = false) => {
    setMessage(msg);
    if (removed) setItems((x) => x.filter((p) => !selected.has(p.id)));
    setSelected(new Set());
    setBulk(null);
    router.refresh();
  };
  const indexById = new Map(items.map((p, i) => [p.id, i]));
  const hasFilters = childMode ? Boolean(filters.room || filters.from || filters.to || filters.album) : Boolean(filters.child || filters.room || filters.from || filters.to || filters.uploader);
  const [showFilters, setShowFilters] = useState(hasFilters);

  return (
    <div className="flex flex-col gap-4">
      {/* Filters */}
      <div className="rounded-2xl border border-charcoal/10 bg-white" data-photo-filters>
        <button type="button" onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters} className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-sm font-medium text-charcoal md:hidden" data-filters-toggle>
          Filters{hasFilters ? " (on)" : ""}
          <span aria-hidden="true">{showFilters ? "▴" : "▾"}</span>
        </button>
        {childMode ? (
          <ChildFilters childMode={childMode} filters={filters} show={showFilters} go={go} hasFilters={hasFilters} />
        ) : (
        <div className={`${showFilters ? "flex" : "hidden md:flex"} flex-wrap items-end gap-3 px-4 py-3`}>
          <div className="w-full sm:w-60">
            <label className="label" htmlFor="f-child">
              Child
            </label>
            <select id="f-child" className="input" value={filters.child ?? ""} onChange={(e) => go({ child: e.target.value || null })} data-filter-child>
              <option value="">Any child</option>
              {ctx.children.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.status !== "active" ? " (left)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div className="w-[calc(50%-0.375rem)] sm:w-40">
            <label className="label" htmlFor="f-room">
              Room
            </label>
            <select id="f-room" className="input" value={filters.room ?? ""} onChange={(e) => go({ room: e.target.value || null })} data-filter-room>
              <option value="">All rooms</option>
              {ctx.rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
              <option value={CENTRE_WIDE}>Centre-wide</option>
            </select>
          </div>
          <div className="w-[calc(50%-0.375rem)] sm:w-44">
            <label className="label" htmlFor="f-by">
              Uploaded by
            </label>
            <select id="f-by" className="input" value={filters.uploader ?? ""} onChange={(e) => go({ uploader: e.target.value || null })} data-filter-uploader>
              <option value="">Anyone</option>
              {ctx.uploaders.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>
          <div className="w-[calc(50%-0.375rem)] sm:w-40">
            <label className="label" htmlFor="f-from">
              From
            </label>
            <input id="f-from" type="date" className="input" value={filters.from ?? ""} onChange={(e) => go({ from: e.target.value || null })} data-filter-from />
          </div>
          <div className="w-[calc(50%-0.375rem)] sm:w-40">
            <label className="label" htmlFor="f-to">
              To
            </label>
            <input id="f-to" type="date" className="input" value={filters.to ?? ""} onChange={(e) => go({ to: e.target.value || null })} data-filter-to />
          </div>
          {hasFilters && (
            <button type="button" className="btn-ghost text-sm" onClick={() => go({ child: null, room: null, from: null, to: null, uploader: null })} data-clear-filters>
              Clear filters
            </button>
          )}
        </div>
        )}
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-charcoal/60" aria-live="polite" data-photo-count>
          {items.length === 0 ? "" : `${items.length}${next ? "+" : ""} photo${items.length === 1 && !next ? "" : "s"}`}
          {selecting && selected.size > 0 ? ` · ${selected.size} selected` : ""}
        </p>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-charcoal/15 p-0.5" role="group" aria-label="Photo size">
            {(["s", "m", "l"] as Size[]).map((s) => (
              <button key={s} type="button" onClick={() => setSize(s)} aria-pressed={size === s} className={`rounded-md px-2.5 py-1 text-xs font-medium ${size === s ? "bg-charcoal text-white" : "text-charcoal/60"}`} data-grid-size={s}>
                {s === "s" ? "Small" : s === "m" ? "Medium" : "Large"}
              </button>
            ))}
          </div>
          {items.length > 0 && (
            <button type="button" className={selecting ? "btn-primary px-3 py-1.5 text-sm" : "btn-secondary px-3 py-1.5 text-sm"} onClick={() => { setSelecting((v) => !v); setSelected(new Set()); setBulk(null); }} data-select-mode>
              {selecting ? "Done" : "Select"}
            </button>
          )}
        </div>
      </div>

      {message && (
        <p role="status" className="flex items-center justify-between gap-2 rounded-xl bg-status-readyBg px-4 py-2 text-sm text-charcoal" data-photo-message>
          {message}
          <button type="button" onClick={() => setMessage(null)} className="text-charcoal/50" aria-label="Dismiss">
            <CloseIcon className="h-3.5 w-3.5" />
          </button>
        </p>
      )}

      {items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-charcoal/15 px-6 py-12 text-center text-sm text-charcoal/60" data-photos-empty>
          {emptyText}
        </p>
      ) : (
        <div className={`flex flex-wrap gap-x-6 gap-y-5 ${TILE[size]}`} data-photo-grid>
          {groups.map((g) => (
            <section key={g.date} aria-labelledby={`d-${g.date}`} className="min-w-0 max-w-full">
              <div className="mb-2 flex items-center gap-3">
                <h2 id={`d-${g.date}`} className="text-sm font-semibold text-charcoal" data-day={g.date}>
                  {dayHeading(g.date, today)}
                </h2>
                {selecting && (
                  <button
                    type="button"
                    className="text-xs font-medium text-lilac-700 hover:underline"
                    onClick={() => setSelected((s) => { const n = new Set(s); const all = g.photos.every((p) => n.has(p.id)); g.photos.forEach((p) => (all ? n.delete(p.id) : n.add(p.id))); return n; })}
                  >
                    {g.photos.every((p) => selected.has(p.id)) ? "Clear day" : "Select day"}
                  </button>
                )}
              </div>
              <ul className="flex flex-wrap gap-1 sm:gap-1.5">
                {g.photos.map((p) => {
                  const on = selected.has(p.id);
                  return (
                    <li key={p.id} className="relative w-[var(--tile)]">
                      <button
                        type="button"
                        onClick={() => (selecting ? toggle(p.id) : setViewing(indexById.get(p.id) ?? 0))}
                        className={`group relative block aspect-square w-full overflow-hidden rounded-lg bg-sand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700 ${on ? "ring-4 ring-lilac-700" : ""}`}
                        aria-pressed={selecting ? on : undefined}
                        aria-label={`${selecting ? (on ? "Selected: " : "Select ") : "Open "}photo from ${dayHeading(g.date, today)}${p.activity ? `, ${p.activity}` : ""}${p.tagged ? `, ${p.tagged} ${p.tagged === 1 ? "child" : "children"} tagged` : ", untagged"}`}
                        data-photo={p.id}
                      >
                        {p.thumbUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={p.thumbUrl} alt="" loading="lazy" decoding="async" className={`h-full w-full object-cover transition-transform duration-200 ${on ? "scale-90" : "group-hover:scale-[1.03]"}`} />
                        )}
                        {selecting && (
                          <span className={`absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full border-2 text-[11px] font-bold ${on ? "border-lilac-700 bg-lilac-700 text-white" : "border-white bg-black/20 text-transparent"}`} aria-hidden="true">
                            ✓
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      {items.length > 0 && <div ref={end} className="h-4" aria-hidden="true" />}
      {next && (
        <button type="button" className="btn-secondary self-center" onClick={more} disabled={loading} data-load-more>
          {loading ? "Loading…" : "Show more photos"}
        </button>
      )}

      {/* Changes to the selected photos */}
      {selecting && selected.size > 0 && (
        <div className="sticky bottom-20 z-30 mx-auto flex w-full max-w-3xl flex-col gap-3 rounded-2xl border border-charcoal/10 bg-white p-3 shadow-cardHover md:bottom-4" data-bulk-bar>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-charcoal">{selected.size} selected</span>
            {!deletedView ? (
              <>
                <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={() => setBulk(bulk === "tag" ? null : "tag")} data-bulk="tag">Tag children</button>
                <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={() => setBulk(bulk === "room" ? null : "room")} data-bulk="room">Room</button>
                <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={() => setBulk(bulk === "album" ? null : "album")} data-bulk="album">Add to album</button>
                <button type="button" className="btn-secondary px-3 py-1.5 text-sm" disabled={downloading} onClick={download} data-bulk="download">{downloading ? "Preparing…" : "Download"}</button>
                <button type="button" className="btn-secondary px-3 py-1.5 text-sm" disabled={pending} onClick={() => start(async () => { const r = await bulkUpdatePhotos(selectedIds, { noChildren: true }); if (r.ok) afterChange("Marked as having no children in them (photos with children tagged weren't changed)."); else setMessage(r.error); })} data-bulk="nochildren">No children</button>
                {albumId && selected.size === 1 && (
                  <button type="button" className="btn-secondary px-3 py-1.5 text-sm" disabled={pending} onClick={() => start(async () => { const r = await setAlbumCover(albumId, selectedIds[0]); if (r.ok) afterChange("Album cover set."); else setMessage(r.error); })} data-bulk="cover">Use as cover</button>
                )}
                {albumId && (
                  <button type="button" className="btn-secondary px-3 py-1.5 text-sm" disabled={pending} onClick={() => start(async () => { const r = await removeFromAlbum(albumId, selectedIds); if (r.ok) afterChange(`Removed ${r.removed} from this album. They're still in the gallery.`, true); else setMessage(r.error); })} data-bulk="unalbum">Remove from album</button>
                )}
                <button type="button" className="btn-ghost px-3 py-1.5 text-sm text-status-action" disabled={pending} onClick={() => start(async () => { const r = await archivePhotos(selectedIds); if (r.ok) afterChange(`${r.count} moved to Recently deleted.`, true); else setMessage(r.error); })} data-bulk="archive">Delete</button>
              </>
            ) : (
              <>
                <button type="button" className="btn-primary px-3 py-1.5 text-sm" disabled={pending} onClick={() => start(async () => { const r = await restorePhotos(selectedIds); if (r.ok) afterChange(`${r.count} restored.`, true); else setMessage(r.error); })} data-bulk="restore">Restore</button>
                <button type="button" className="btn-ghost px-3 py-1.5 text-sm text-status-action" onClick={() => setBulk(bulk === "delete" ? null : "delete")} data-bulk="delete">Delete for good</button>
              </>
            )}
          </div>
          {bulk === "tag" && <BulkTag ctx={ctx} pending={pending} onApply={(add, remove) => start(async () => { const r = await bulkUpdatePhotos(selectedIds, { addChildIds: add, removeChildIds: remove }); if (r.ok) afterChange(`Tags updated on ${r.count} photo${r.count === 1 ? "" : "s"}.`, filters.view === "untagged" && add.length > 0); else setMessage(r.error); })} />}
          {bulk === "room" && <BulkRoom ctx={ctx} pending={pending} onApply={(roomIds, centre) => start(async () => { const r = await bulkUpdatePhotos(selectedIds, { addRoomIds: roomIds, ...(centre ? { centreWide: true } : {}) }); if (r.ok) afterChange(`Room added to ${r.count} photo${r.count === 1 ? "" : "s"}.`); else setMessage(r.error); })} />}
          {bulk === "album" && <BulkAlbum ctx={ctx} pending={pending} onApply={(id) => start(async () => { const r = await addToAlbum(id, selectedIds); if (r.ok) afterChange(`Added ${r.added} to the album${r.added < selected.size ? " (the rest were already in it)" : ""}.`); else setMessage(r.error); })} />}
          {bulk === "delete" && <BulkDelete count={selected.size} pending={pending} onApply={(word) => start(async () => { const r = await deletePhotosForever(selectedIds, word); if (r.ok) afterChange(`${r.count} deleted for good.`, true); else setMessage(r.error); })} />}
        </div>
      )}

      {viewing !== null && items[viewing] && (
        <PhotoViewer
          photos={items}
          index={viewing}
          ctx={ctx}
          onIndex={setViewing}
          onClose={() => setViewing(null)}
          onRemoved={(id) => {
            const i = items.findIndex((p) => p.id === id);
            const left = items.filter((p) => p.id !== id);
            setItems(left);
            setViewing(left.length ? Math.min(i, left.length - 1) : null);
            router.refresh();
          }}
          onTagged={(id, count) => setItems((x) => (filters.view === "untagged" && count > 0 ? x : x.map((p) => (p.id === id ? { ...p, tagged: count } : p))))}
        />
      )}
    </div>
  );
}

export type ChildMode = {
  /** False until 0124: the month, room and album lists aren't available yet. */
  ready: boolean;
  months: Array<{ month: string; count: number }>;
  rooms: Array<{ id: string; name: string; count: number }>;
  albums: Array<{ id: string; title: string; count: number }>;
  extraQuery: Record<string, string>;
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const lastDay = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
/** "2027" or "2027-03" for the current From and To, when they cover exactly that. */
function whenValue(f: PhotoFilters): string {
  if (!f.from || !f.to) return "";
  if (/-01-01$/.test(f.from) && f.to === `${f.from.slice(0, 4)}-12-31`) return f.from.slice(0, 4);
  if (/-01$/.test(f.from) && f.to === lastDay(f.from.slice(0, 7))) return f.from.slice(0, 7);
  return "custom";
}

function ChildFilters({ childMode, filters, show, go, hasFilters }: { childMode: ChildMode; filters: PhotoFilters; show: boolean; go: (f: Partial<PhotoFilters>) => void; hasFilters: boolean }) {
  const years = Array.from(new Set(childMode.months.map((m) => m.month.slice(0, 4)))).sort().reverse();
  const value = whenValue(filters);
  const setWhen = (v: string) => {
    if (!v) return go({ from: null, to: null });
    if (/^\d{4}$/.test(v)) return go({ from: `${v}-01-01`, to: `${v}-12-31` });
    go({ from: `${v}-01`, to: lastDay(v) });
  };
  return (
    <div className={`${show ? "flex" : "hidden md:flex"} flex-wrap items-end gap-3 px-4 py-3`} data-child-filters>
      <div className="w-full sm:w-52">
        <label className="label" htmlFor="f-when">
          When
        </label>
        <select id="f-when" className="input" value={value} onChange={(e) => setWhen(e.target.value)} data-filter-when disabled={!childMode.ready}>
          <option value="">Any time</option>
          {value === "custom" && <option value="custom">Chosen dates</option>}
          {years.map((y) => (
            <optgroup key={y} label={y}>
              <option value={y}>All of {y} ({childMode.months.filter((m) => m.month.startsWith(y)).reduce((n, m) => n + m.count, 0)})</option>
              {childMode.months
                .filter((m) => m.month.startsWith(y))
                .map((m) => (
                  <option key={m.month} value={m.month}>
                    {MONTHS[Number(m.month.slice(5, 7)) - 1]} {y} ({m.count})
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </div>
      <div className="w-[calc(50%-0.375rem)] sm:w-44">
        <label className="label" htmlFor="f-room">
          Room
        </label>
        <select id="f-room" className="input" value={filters.room ?? ""} onChange={(e) => go({ room: e.target.value || null })} data-filter-room>
          <option value="">All rooms</option>
          {childMode.rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
              {childMode.ready ? ` (${r.count})` : ""}
            </option>
          ))}
        </select>
      </div>
      <div className="w-[calc(50%-0.375rem)] sm:w-48">
        <label className="label" htmlFor="f-album">
          Album
        </label>
        <select id="f-album" className="input" value={filters.album ?? ""} onChange={(e) => go({ album: e.target.value || null })} data-filter-album>
          <option value="">Any album</option>
          {childMode.albums.map((a) => (
            <option key={a.id} value={a.id}>
              {a.title}
              {childMode.ready ? ` (${a.count})` : ""}
            </option>
          ))}
        </select>
      </div>
      {hasFilters && (
        <button type="button" className="btn-ghost text-sm" onClick={() => go({ room: null, from: null, to: null, album: null })} data-clear-filters>
          Clear filters
        </button>
      )}
      {!childMode.ready && <p className="w-full text-xs text-charcoal/60">Filtering by month needs the latest database update (migration 0124).</p>}
    </div>
  );
}

function BulkTag({ ctx, pending, onApply }: { ctx: PhotoContext; pending: boolean; onApply: (add: string[], remove: string[]) => void }) {
  const [add, setAdd] = useState<string[]>([]);
  const [remove, setRemove] = useState<string[]>([]);
  return (
    <div className="grid gap-3 sm:grid-cols-2" data-bulk-panel="tag">
      <ChildPicker children={ctx.children} rooms={ctx.rooms} value={add} onChange={setAdd} label="Tag in all selected" id="bulk-add" />
      <ChildPicker children={ctx.children} rooms={ctx.rooms} value={remove} onChange={setRemove} label="Untag from all selected" id="bulk-remove" includeLeft />
      <div className="sm:col-span-2 flex justify-end">
        <button type="button" className="btn-primary" disabled={pending || (!add.length && !remove.length)} onClick={() => onApply(add, remove)} data-bulk-apply="tag">
          Apply
        </button>
      </div>
    </div>
  );
}

function BulkRoom({ ctx, pending, onApply }: { ctx: PhotoContext; pending: boolean; onApply: (roomIds: string[], centreWide: boolean) => void }) {
  const [rooms, setRooms] = useState<string[]>([]);
  const opts = [...ctx.rooms.map((r) => ({ id: r.id, name: r.name })), { id: CENTRE_WIDE, name: "Centre-wide" }];
  return (
    <div className="flex flex-wrap items-center gap-2" data-bulk-panel="room">
      {opts.map((r) => (
        <label key={r.id} className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${rooms.includes(r.id) ? "border-charcoal bg-charcoal text-white" : "border-charcoal/20 text-charcoal"}`}>
          <input type="checkbox" className="sr-only" checked={rooms.includes(r.id)} onChange={() => setRooms((x) => (x.includes(r.id) ? x.filter((y) => y !== r.id) : [...x, r.id]))} />
          {r.name}
        </label>
      ))}
      <button type="button" className="btn-primary ml-auto" disabled={pending || !rooms.length} onClick={() => onApply(rooms.filter((r) => r !== CENTRE_WIDE), rooms.includes(CENTRE_WIDE))} data-bulk-apply="room">
        Add room
      </button>
    </div>
  );
}

function BulkAlbum({ ctx, pending, onApply }: { ctx: PhotoContext; pending: boolean; onApply: (albumId: string) => void }) {
  const [id, setId] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-2" data-bulk-panel="album">
      {ctx.albums.length ? (
        <select className="input w-auto min-w-[14rem]" value={id} onChange={(e) => setId(e.target.value)} aria-label="Album">
          <option value="">Choose an album…</option>
          {ctx.albums.map((a) => (
            <option key={a.id} value={a.id}>
              {a.title}
            </option>
          ))}
        </select>
      ) : (
        <p className="text-sm text-charcoal/70">No albums yet. Make one under Albums first.</p>
      )}
      <button type="button" className="btn-primary ml-auto" disabled={pending || !id} onClick={() => onApply(id)} data-bulk-apply="album">
        Add
      </button>
    </div>
  );
}

function BulkDelete({ count, pending, onApply }: { count: number; pending: boolean; onApply: (word: string) => void }) {
  const [word, setWord] = useState("");
  return (
    <div className="flex flex-wrap items-end gap-2" data-bulk-panel="delete">
      <div className="flex-1">
        <label className="label" htmlFor="bulk-confirm">
          Type DELETE to delete {count} photo{count === 1 ? "" : "s"} for good. This can&apos;t be undone.
        </label>
        <input id="bulk-confirm" className="input" value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" />
      </div>
      <button type="button" className="btn-primary bg-status-action" disabled={pending || word !== "DELETE"} onClick={() => onApply(word)} data-bulk-apply="delete">
        Delete for good
      </button>
    </div>
  );
}
