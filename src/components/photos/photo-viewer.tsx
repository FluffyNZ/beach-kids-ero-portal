"use client";

// Photos: the large viewer. Previous and next, full screen, zoom, details
// (date, who uploaded it, room, children, caption, albums, permissions) and
// the controls an admin can use: download, edit, archive, restore, delete.
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ChildPicker } from "@/components/photos/child-picker";
import { PhotoUsePanel } from "@/components/photos/photo-permissions";
import { UsageList } from "@/components/photos/usage-list";
import { CloseIcon } from "@/components/icons";
import { addToAlbum, archivePhotos, deletePhotosForever, downloadPhoto, getPhotoForViewer, removeFromAlbum, restorePhotos, updatePhoto } from "@/lib/actions/photos";
import { CENTRE_WIDE, RECENTLY_DELETED_DAYS } from "@/lib/photos/rules";
import type { GridPhoto, PhotoContext, PhotoDetail } from "@/lib/data/photos";

const fmtDate = (iso: string) => new Intl.DateTimeFormat("en-NZ", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Pacific/Auckland" }).format(new Date(iso));
const fmtTime = (iso: string) => new Intl.DateTimeFormat("en-NZ", { hour: "numeric", minute: "2-digit", timeZone: "Pacific/Auckland" }).format(new Date(iso));
const ACTION_LABEL: Record<string, string> = { upload: "Uploaded", edit: "Edited", tag: "Child tagged", untag: "Child untagged", archive: "Moved to Recently deleted", restore: "Restored", download: "Downloaded", album_add: "Added to an album", album_remove: "Removed from an album", share: "Shared" };

export function PhotoViewer({
  photos,
  index,
  ctx,
  onIndex,
  onClose,
  onRemoved,
  onTagged,
}: {
  photos: GridPhoto[];
  index: number;
  ctx: PhotoContext;
  onIndex: (i: number) => void;
  onClose: () => void;
  /** A photo left this list (archived, restored or deleted). */
  onRemoved: (id: string) => void;
  onTagged: (id: string, count: number) => void;
}) {
  const current = photos[index];
  const [detail, setDetail] = useState<PhotoDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState("");
  const shell = useRef<HTMLDivElement>(null);
  const load = useCallback(
    (id: string) => {
      setError(null);
      getPhotoForViewer(id).then((r) => {
        if (r.ok) setDetail(r.photo);
        else setError(r.error);
      });
    },
    []
  );
  useEffect(() => {
    if (!current) return;
    setDetail(null);
    setZoom(1);
    setEditing(false);
    setNotice(null);
    setConfirmDelete("");
    load(current.id);
  }, [current, load]);
  const prev = index > 0 ? () => onIndex(index - 1) : null;
  const next = index < photos.length - 1 ? () => onIndex(index + 1) : null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, textarea, select")) return;
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && prev) prev();
      else if (e.key === "ArrowRight" && next) next();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, onClose]);
  if (!current) return null;
  const deleted = Boolean(current.deletedAt);
  const roomNames = (detail?.rooms ?? []).map((id) => ctx.rooms.find((r) => r.id === id)?.name ?? "A room");
  const fullScreen = () => {
    const el = shell.current;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen?.();
    else el.requestFullscreen?.().catch(() => {});
  };
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) setNotice(r.error ?? "That didn't work.");
      else done();
    });

  return (
    <div ref={shell} className="fixed inset-0 z-[60] flex flex-col bg-[#141318] md:flex-row" role="dialog" aria-modal="true" aria-label="Photo" data-photo-viewer={current.id}>
      <div className="relative flex min-h-[45vh] flex-1 flex-col">
        <div className="flex items-center justify-between gap-2 px-3 py-2 text-white">
          <button type="button" onClick={onClose} className="rounded-lg p-2 hover:bg-white/10" aria-label="Close photo" data-viewer-close>
            <CloseIcon className="h-5 w-5" />
          </button>
          <span className="text-xs text-white/70" aria-live="polite">
            {index + 1} of {photos.length}
          </span>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setZoom((z) => Math.max(1, z - 0.5))} disabled={zoom <= 1} className="rounded-lg px-2.5 py-1.5 text-sm hover:bg-white/10 disabled:opacity-30" aria-label="Zoom out">
              −
            </button>
            <span className="w-10 text-center text-xs text-white/70" data-zoom>{Math.round(zoom * 100)}%</span>
            <button type="button" onClick={() => setZoom((z) => Math.min(4, z + 0.5))} disabled={zoom >= 4} className="rounded-lg px-2.5 py-1.5 text-sm hover:bg-white/10 disabled:opacity-30" aria-label="Zoom in" data-zoom-in>
              +
            </button>
            <button type="button" onClick={fullScreen} className="rounded-lg px-2.5 py-1.5 text-sm hover:bg-white/10" data-fullscreen>
              Full screen
            </button>
          </div>
        </div>
        <div className={`relative flex-1 ${zoom > 1 ? "overflow-auto" : "overflow-hidden"}`} data-viewer-stage>
          <div className={`flex h-full min-h-[40vh] w-full ${zoom > 1 ? "" : "items-center justify-center"}`}>
            {detail?.displayUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={detail.displayUrl}
                alt={detail.children.length ? `Photo of ${detail.children.map((c) => c.name).join(", ")}` : detail.activity ?? "Centre photo"}
                onClick={() => setZoom((z) => (z > 1 ? 1 : 2))}
                className={zoom > 1 ? "max-w-none cursor-zoom-out" : "max-h-full max-w-full cursor-zoom-in object-contain"}
                style={zoom > 1 ? { width: `${zoom * 100}%`, height: "auto" } : { maxHeight: "calc(100vh - 7rem)" }}
                draggable={false}
                data-viewer-image
              />
            ) : current.thumbUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={current.thumbUrl} alt="" className="max-h-full max-w-full object-contain opacity-60 blur-[1px]" />
            ) : null}
          </div>
          {prev && (
            <button type="button" onClick={prev} className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/40 p-3 text-white hover:bg-black/60" aria-label="Previous photo" data-viewer-prev>
              ‹
            </button>
          )}
          {next && (
            <button type="button" onClick={next} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/40 p-3 text-white hover:bg-black/60" aria-label="Next photo" data-viewer-next>
              ›
            </button>
          )}
        </div>
      </div>

      <aside className="max-h-[55vh] w-full overflow-y-auto bg-white md:max-h-none md:w-[24rem] md:shrink-0" aria-label="Photo details" data-viewer-details>
        {error && <p className="m-4 rounded-lg bg-status-actionBg px-3 py-2 text-sm text-status-action">{error}</p>}
        {!detail && !error && <p className="p-5 text-sm text-charcoal/60">Loading…</p>}
        {detail && !editing && (
          <div className="flex flex-col gap-4 p-5">
            <div>
              <p className="text-base font-semibold text-charcoal" data-viewer-date>
                {fmtDate(detail.takenAt)}
              </p>
              <p className="text-sm text-charcoal/60">
                {fmtTime(detail.takenAt)}
                {detail.takenAtSource === "camera" ? " · from the camera" : detail.takenAtSource === "manual" ? " · date set by hand" : " · from the file"}
              </p>
            </div>
            {(detail.activity || detail.caption) && (
              <div>
                {detail.activity && <p className="font-medium text-charcoal">{detail.activity}</p>}
                {detail.caption && <p className="whitespace-pre-line text-sm text-charcoal/80">{detail.caption}</p>}
              </div>
            )}
            <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 text-sm">
              <dt className="text-charcoal/60">Children</dt>
              <dd data-viewer-children>
                {detail.children.length ? (
                  <span className="flex flex-wrap gap-1.5">
                    {detail.limited ? detail.children.map((c) => (
                      <span key={c.id} className="rounded-full bg-lilac-100 px-2.5 py-0.5 text-sm font-medium text-lilac-700">
                        {c.name}
                      </span>
                    )) : detail.children.map((c) => (
                      <Link key={c.id} href={`/children/${c.id}`} className="rounded-full bg-lilac-100 px-2.5 py-0.5 text-sm font-medium text-lilac-700 hover:underline" title={c.roomThen ? `In ${c.roomThen} when tagged` : undefined}>
                        {c.name}
                      </Link>
                    ))}
                  </span>
                ) : detail.noChildren ? (
                  <span className="text-charcoal/70">No children in this photo</span>
                ) : (
                  <span className="text-status-attention">Not tagged yet</span>
                )}
              </dd>
              <dt className="text-charcoal/60">Room</dt>
              <dd>{[...roomNames, ...(detail.centreWide ? ["Centre-wide"] : [])].join(", ") || "Not set"}</dd>
{!detail.limited && (
                <>
                              <dt className="text-charcoal/60">Albums</dt>
              <dd>
                {detail.albums.length ? (
                  <span className="flex flex-wrap gap-x-2">
                    {detail.albums.map((a) => (
                      <Link key={a.id} href={`/photos/albums/${a.id}`} className="text-lilac-700 hover:underline">
                        {a.title}
                      </Link>
                    ))}
                  </span>
                ) : (
                  "None"
                )}
              </dd>
                </>
              )}
              <dt className="text-charcoal/60">Uploaded by</dt>
              <dd>
                {detail.uploadedBy} · {new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "Pacific/Auckland" }).format(new Date(detail.uploadedAt))}
              </dd>
            </dl>
            {detail && !detail.limited && <PhotoUsePanel noChildren={detail.noChildren} children={detail.uses ?? []} />}
            {detail && !detail.limited && detail.usage !== undefined && (
              <section className="flex flex-col gap-2" aria-label="Where it's been used" data-viewer-usage>
                <h3 className="text-sm font-semibold text-charcoal">Where it&apos;s been used</h3>
                <UsageList items={detail.usage} empty="Not used in any email, newsletter, notice or post yet." />
              </section>
            )}
            {notice && <p className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-status-action">{notice}</p>}
            <div className="flex flex-wrap gap-2">
              {!deleted && detail.limited && detail.canDownload && (
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={pending}
                  onClick={() => run(() => downloadPhoto(detail.id).then((r) => { if (r.ok) window.location.assign(r.url); return r; }), () => {})}
                  data-viewer-download
                >
                  Download
                </button>
              )}
              {!deleted && !detail.limited && (
                <>
                  <button type="button" className="btn-secondary" onClick={() => setEditing(true)} data-viewer-edit>
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={pending}
                    onClick={() => run(() => downloadPhoto(detail.id).then((r) => { if (r.ok) window.location.assign(r.url); return r; }), () => {})}
                    data-viewer-download
                  >
                    Download
                  </button>
                  <button type="button" className="btn-ghost text-status-action" disabled={pending} onClick={() => run(() => archivePhotos([detail.id]), () => onRemoved(detail.id))} data-viewer-archive>
                    Delete
                  </button>
                </>
              )}
              {deleted && !detail.limited && (
                <>
                  <button type="button" className="btn-primary" disabled={pending} onClick={() => run(() => restorePhotos([detail.id]), () => onRemoved(detail.id))} data-viewer-restore>
                    Restore
                  </button>
                  <div className="w-full rounded-xl border border-status-action/30 p-3 text-sm">
                    <p className="text-charcoal/80">In Recently deleted since {new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short" }).format(new Date(detail.deletedAt!))}. Kept {RECENTLY_DELETED_DAYS} days unless you delete it for good now.</p>
                    <label className="label mt-2" htmlFor="confirm-delete">
                      Type DELETE to delete it for good
                    </label>
                    <div className="flex gap-2">
                      <input id="confirm-delete" className="input" value={confirmDelete} onChange={(e) => setConfirmDelete(e.target.value)} autoComplete="off" />
                      <button type="button" className="btn-primary bg-status-action" disabled={pending || confirmDelete !== "DELETE"} onClick={() => run(() => deletePhotosForever([detail.id], confirmDelete), () => onRemoved(detail.id))} data-viewer-delete-forever>
                        Delete
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
            {!detail.limited && detail.history.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-charcoal/60">History</summary>
                <ul className="mt-1 space-y-0.5 text-charcoal/70">
                  {detail.history.map((h, i) => (
                    <li key={i}>
                      {ACTION_LABEL[h.action] ?? h.action} · {h.who} · {new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Pacific/Auckland" }).format(new Date(h.at))}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
        {detail && editing && (
          <EditForm
            detail={detail}
            ctx={ctx}
            onCancel={() => setEditing(false)}
            onSaved={(count) => {
              setEditing(false);
              onTagged(detail.id, count);
              load(detail.id);
            }}
          />
        )}
      </aside>
    </div>
  );
}

function EditForm({ detail, ctx, onCancel, onSaved }: { detail: PhotoDetail; ctx: PhotoContext; onCancel: () => void; onSaved: (tagCount: number) => void }) {
  const [activity, setActivity] = useState(detail.activity ?? "");
  const [caption, setCaption] = useState(detail.caption ?? "");
  const [takenOn, setTakenOn] = useState(detail.takenOn);
  const [rooms, setRooms] = useState<string[]>([...detail.rooms, ...(detail.centreWide ? [CENTRE_WIDE] : [])]);
  const [childIds, setChildIds] = useState(detail.children.map((c) => c.id));
  const [noChildren, setNoChildren] = useState(detail.noChildren);
  const [albumToAdd, setAlbumToAdd] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toggleRoom = (id: string) => setRooms((r) => (r.includes(id) ? r.filter((x) => x !== id) : [...r, id]));
  const save = () =>
    start(async () => {
      setError(null);
      const r = await updatePhoto(detail.id, {
        activity,
        caption,
        takenOn,
        roomIds: rooms.filter((x) => x !== CENTRE_WIDE),
        centreWide: rooms.includes(CENTRE_WIDE),
        childIds,
        noChildren: noChildren && childIds.length === 0,
      });
      if (!r.ok) return setError(r.error);
      if (albumToAdd) await addToAlbum(albumToAdd, [detail.id]);
      onSaved(childIds.length);
    });
  return (
    <form
      className="flex flex-col gap-4 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      data-viewer-edit-form
    >
      <h2 className="text-base font-semibold text-charcoal">Edit photo</h2>
      <ChildPicker children={ctx.children} rooms={ctx.rooms} value={childIds} onChange={setChildIds} id="viewer-children" includeLeft />
      <label className="flex items-center gap-2 text-sm text-charcoal">
        <input type="checkbox" className="h-4 w-4 accent-charcoal" checked={noChildren && childIds.length === 0} disabled={childIds.length > 0} onChange={(e) => setNoChildren(e.target.checked)} data-no-children />
        No children in this photo
      </label>
      <fieldset>
        <legend className="label">Room</legend>
        <div className="flex flex-wrap gap-1.5">
          {[...ctx.rooms.map((r) => ({ id: r.id, name: r.name })), { id: CENTRE_WIDE, name: "Centre-wide" }].map((r) => (
            <label key={r.id} className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${rooms.includes(r.id) ? "border-charcoal bg-charcoal text-white" : "border-charcoal/20 text-charcoal"}`}>
              <input type="checkbox" className="sr-only" checked={rooms.includes(r.id)} onChange={() => toggleRoom(r.id)} />
              {r.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor="edit-date">
          Date taken
        </label>
        <input id="edit-date" type="date" className="input" value={takenOn} onChange={(e) => setTakenOn(e.target.value)} />
      </div>
      <div>
        <label className="label" htmlFor="edit-activity">
          Activity
        </label>
        <input id="edit-activity" className="input" value={activity} maxLength={120} onChange={(e) => setActivity(e.target.value)} placeholder="e.g. Water play" />
      </div>
      <div>
        <label className="label" htmlFor="edit-caption">
          Caption
        </label>
        <textarea id="edit-caption" className="input min-h-[80px]" value={caption} maxLength={2000} onChange={(e) => setCaption(e.target.value)} />
      </div>
      <div>
        <p className="label">Albums</p>
        {detail.albums.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-1.5">
            {detail.albums.map((a) => (
              <li key={a.id} className="flex items-center gap-1 rounded-full bg-sand-100 px-2.5 py-0.5 text-sm">
                {a.title}
                <button type="button" className="text-charcoal/50 hover:text-charcoal" aria-label={`Remove from ${a.title}`} onClick={() => start(async () => { await removeFromAlbum(a.id, [detail.id]); onSaved(childIds.length); })}>
                  <CloseIcon className="h-3 w-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <select className="input" value={albumToAdd} onChange={(e) => setAlbumToAdd(e.target.value)} aria-label="Add to an album">
          <option value="">Add to an album…</option>
          {ctx.albums.filter((a) => !detail.albums.some((x) => x.id === a.id)).map((a) => (
            <option key={a.id} value={a.id}>
              {a.title}
            </option>
          ))}
        </select>
      </div>
      {error && <p className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-status-action">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={pending} data-viewer-save>
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
