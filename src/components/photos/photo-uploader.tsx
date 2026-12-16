"use client";

// Photos: upload several photos at once. Pick or drop them, then (if you
// like) set the room, children, activity, caption and album for all of
// them, adjusting any one photo on its own. Or upload straight away and tag
// them later from Untagged. Each photo is prepared in this browser first
// (orientation, sizes, camera data removed) and checked for duplicates.
import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChildPicker } from "@/components/photos/child-picker";
import { newId, preparePhoto, uploadPrepared, type PreparedPhoto } from "@/components/photos/prepare";
import { checkPhotoDuplicates, recordPhoto, saveAlbum } from "@/lib/actions/photos";
import { CENTRE_WIDE, formatBytes, nzDate } from "@/lib/photos/rules";
import type { PhotoContext } from "@/lib/data/photos";

type Status = "preparing" | "ready" | "duplicate" | "uploading" | "done" | "failed" | "unreadable";
type Item = { key: string; file: File; status: Status; prepared: PreparedPhoto | null; error: string | null; childIds: string[]; takenOn: string | null; open: boolean };

const STATUS_LABEL: Record<Status, string> = {
  preparing: "Getting ready…",
  ready: "Ready",
  duplicate: "Already in the gallery",
  uploading: "Uploading…",
  done: "Uploaded",
  failed: "Didn't upload",
  unreadable: "Can't read this file",
};

export function PhotoUploader({ ctx, suggest = null }: { ctx: PhotoContext; suggest?: { childId: string; name: string; returnHref: string } | null }) {
  const [items, setItems] = useState<Item[]>([]);
  const [rooms, setRooms] = useState<string[]>([]);
  // From a child's profile, that child is suggested: tagged in each photo
  // added, and easy to take off any photo they're not in.
  const [shared, setShared] = useState<string[]>(suggest ? [suggest.childId] : []);
  const [activity, setActivity] = useState("");
  const [caption, setCaption] = useState("");
  const [album, setAlbum] = useState("");
  const [newAlbum, setNewAlbum] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const batch = useRef(newId());
  const input = useRef<HTMLInputElement>(null);
  const queue = useRef(Promise.resolve());
  const albumId = useRef<string | null>(null);
  const itemsRef = useRef<Item[]>(items);
  itemsRef.current = items;
  const seen = useRef(new Map<string, string>()); // fingerprint → item, to catch the same photo picked twice
  const update = (key: string, patch: Partial<Item>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  const addFiles = (files: FileList | File[]) => {
    const list = Array.from(files);
    if (!list.length) return;
    const fresh: Item[] = list.map((file) => ({ key: newId(), file, status: "preparing", prepared: null, error: null, childIds: [...shared], takenOn: null, open: false }));
    setItems((x) => [...x, ...fresh]);
    // One at a time, so a phone doesn't run out of memory.
    for (const it of fresh) {
      queue.current = queue.current.then(async () => {
        try {
          const p = await preparePhoto(it.file);
          const firstKey = seen.current.get(p.hash);
          const dup = Boolean(firstKey && firstKey !== it.key && itemsRef.current.some((o) => o.key === firstKey));
          if (!dup) seen.current.set(p.hash, it.key);
          const known = dup ? null : await checkPhotoDuplicates([p.hash]);
          const already = dup || (known?.ok && known.existing.length > 0);
          update(it.key, { prepared: p, status: already ? "duplicate" : "ready", takenOn: nzDate(p.takenAt), error: already ? (dup ? "Picked twice: this one won't be uploaded." : "This photo is already stored, so it won't be uploaded again.") : null });
        } catch (e) {
          update(it.key, { status: "unreadable", error: e instanceof Error ? e.message : "This file couldn't be read." });
        }
      });
    }
  };

  const uploadOne = async (it: Item): Promise<boolean> => {
    const p = it.prepared;
    if (!p) return false;
    update(it.key, { status: "uploading", error: null });
    const takenOn = it.takenOn ?? nzDate(p.takenAt);
    const up = await uploadPrepared(p, takenOn);
    if (!up.ok) {
      update(it.key, { status: "failed", error: up.error });
      return false;
    }
    const changedDate = takenOn !== nzDate(p.takenAt);
    const takenAt = changedDate ? new Date(`${takenOn}T12:00:00+12:00`).toISOString() : p.takenAt;
    const r = await recordPhoto({
      id: p.id,
      paths: up.paths,
      hash: p.hash,
      takenAt,
      takenAtSource: changedDate ? "manual" : p.takenAtSource,
      width: p.width,
      height: p.height,
      sourceType: p.sourceType,
      sourceName: p.name,
      roomIds: rooms.filter((r) => r !== CENTRE_WIDE),
      centreWide: rooms.includes(CENTRE_WIDE),
      childIds: it.childIds,
      noChildren: false,
      activity: activity || null,
      caption: caption || null,
      albumId: albumId.current,
      batch: batch.current,
    });
    if (!r.ok) {
      const dup = "duplicateOf" in r && r.duplicateOf;
      update(it.key, { status: dup ? "duplicate" : "failed", error: r.error });
      return false;
    }
    update(it.key, { status: "done", error: null });
    return true;
  };

  const uploadAll = async (only?: Item[]) => {
    setBusy(true);
    setMessage(null);
    await queue.current;
    if (!albumId.current && (album || newAlbum.trim())) {
      if (album === "__new") {
        const a = await saveAlbum(null, { title: newAlbum, albumDate: null });
        if (!a.ok) {
          setBusy(false);
          return setMessage(a.error);
        }
        albumId.current = a.id;
      } else if (album) albumId.current = album;
    }
    let done = 0;
    const todo = (only ?? itemsRef.current).filter((i) => i.status === "ready" || i.status === "failed");
    for (const it of todo) if (await uploadOne(it)) done++;
    setBusy(false);
    setMessage(done ? `${done} photo${done === 1 ? "" : "s"} uploaded.` : "Nothing new was uploaded.");
  };

  const counts = useMemo(() => {
    const c: Record<Status, number> = { preparing: 0, ready: 0, duplicate: 0, uploading: 0, done: 0, failed: 0, unreadable: 0 };
    for (const i of items) c[i.status]++;
    return c;
  }, [items]);
  const toUpload = counts.ready + counts.failed;
  const total = items.filter((i) => i.status !== "duplicate" && i.status !== "unreadable").length;
  const bytes = items.reduce((n, i) => n + (i.prepared ? i.prepared.original.size + i.prepared.display.size + i.prepared.thumb.size : 0), 0);
  const roomOpts = [...ctx.rooms.map((r) => ({ id: r.id, name: r.name })), { id: CENTRE_WIDE, name: "Centre-wide" }];

  return (
    <div className="flex flex-col gap-5">
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files); }}
        className={`flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-10 text-center ${dragOver ? "border-lilac-700 bg-lilac-50" : "border-charcoal/15 bg-white"}`}
        data-drop-zone
      >
        <p className="text-base font-semibold text-charcoal">Drop photos here</p>
        <p className="text-sm text-charcoal/60">JPEG, PNG, WebP or iPhone HEIC. Location and camera details are removed before anything is stored.</p>
        <button type="button" className="btn-primary mt-2" onClick={() => input.current?.click()} data-choose-photos>
          Choose photos
        </button>
        <input ref={input} type="file" accept="image/*,.heic,.heif" multiple className="sr-only" onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} data-photo-input aria-label="Choose photos" />
      </div>

      {items.length > 0 && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <section aria-labelledby="up-photos" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="up-photos" className="text-base font-semibold text-charcoal">
                {items.length} photo{items.length === 1 ? "" : "s"}
              </h2>
              <p className="text-xs text-charcoal/60" aria-live="polite" data-upload-summary>
                {counts.preparing ? `${counts.preparing} getting ready · ` : ""}
                {counts.done ? `${counts.done} uploaded · ` : ""}
                {counts.duplicate ? `${counts.duplicate} already stored · ` : ""}
                {counts.failed ? `${counts.failed} failed · ` : ""}
                {bytes ? `${formatBytes(bytes)} to store` : ""}
              </p>
            </div>
            {total > 0 && (
              <div className="h-1.5 overflow-hidden rounded-full bg-charcoal/10" role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={counts.done}>
                <div className="h-full bg-status-ready transition-all" style={{ width: `${(counts.done / total) * 100}%` }} />
              </div>
            )}
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {items.map((it) => (
                <li key={it.key} className={`flex flex-col overflow-hidden rounded-xl border bg-white ${it.status === "failed" || it.status === "unreadable" ? "border-status-action/40" : "border-charcoal/10"}`} data-upload-item={it.file.name} data-status={it.status}>
                  <div className="relative aspect-square bg-sand-100">
                    {it.prepared && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={it.prepared.previewUrl} alt="" className={`h-full w-full object-cover ${it.status === "duplicate" ? "opacity-40" : ""}`} />
                    )}
                    <span className={`absolute left-1.5 top-1.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${it.status === "done" ? "bg-status-readyBg text-status-ready" : it.status === "failed" || it.status === "unreadable" ? "bg-status-actionBg text-status-action" : "bg-white/90 text-charcoal"}`}>
                      {STATUS_LABEL[it.status]}
                    </span>
                    {it.status !== "done" && it.status !== "uploading" && (
                      <button type="button" className="absolute right-1.5 top-1.5 rounded-full bg-white/90 px-2 text-xs text-charcoal" onClick={() => setItems((x) => x.filter((o) => o.key !== it.key))} aria-label={`Remove ${it.file.name}`}>
                        ✕
                      </button>
                    )}
                  </div>
                  <div className="flex flex-col gap-1.5 p-2 text-xs">
                    <span className="truncate text-charcoal/70" title={it.file.name}>{it.file.name}</span>
                    {it.error && <span className="text-status-action" data-upload-error>{it.error}</span>}
                    {it.prepared && it.status !== "duplicate" && it.status !== "done" && (
                      <>
                        <label className="flex items-center gap-1 text-charcoal/70">
                          <span className="sr-only">Date taken for {it.file.name}</span>
                          <input type="date" className="input px-2 py-1 text-xs" value={it.takenOn ?? ""} onChange={(e) => update(it.key, { takenOn: e.target.value || nzDate(it.prepared!.takenAt) })} data-item-date />
                        </label>
                        <span className="text-[11px] text-charcoal/50">{it.prepared.takenAtSource === "camera" ? "Date from the camera" : "Date from the file: check it"}</span>
                        <button type="button" className="text-left font-medium text-lilac-700 hover:underline" onClick={() => update(it.key, { open: !it.open })} data-item-children>
                          {it.childIds.length ? `${it.childIds.length} child${it.childIds.length === 1 ? "" : "ren"}` : "No children tagged"} · change
                        </button>
                        {it.open && <ChildPicker children={ctx.children} rooms={ctx.rooms} value={it.childIds} onChange={(v) => update(it.key, { childIds: v })} id={`c-${it.key}`} label="Children in this photo" />}
                      </>
                    )}
                    {it.status === "failed" && (
                      <button type="button" className="btn-secondary px-2 py-1 text-xs" disabled={busy} onClick={() => { setBusy(true); uploadOne(it).finally(() => setBusy(false)); }} data-retry>
                        Retry
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <aside className="flex flex-col gap-4 rounded-2xl border border-charcoal/10 bg-white p-4 lg:sticky lg:top-20 lg:self-start" aria-label="Details for these photos">
            <p className="text-sm text-charcoal/70">
              Everything here is optional: upload now and tag them later from <span className="font-medium">Untagged</span> if you like.
            </p>
            <fieldset>
              <legend className="label">Room</legend>
              <div className="flex flex-wrap gap-1.5">
                {roomOpts.map((r) => (
                  <label key={r.id} className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${rooms.includes(r.id) ? "border-charcoal bg-charcoal text-white" : "border-charcoal/20 text-charcoal"}`} data-upload-room={r.name}>
                    <input type="checkbox" className="sr-only" checked={rooms.includes(r.id)} onChange={() => setRooms((x) => (x.includes(r.id) ? x.filter((y) => y !== r.id) : [...x, r.id]))} />
                    {r.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <div>
              {suggest && shared.includes(suggest.childId) && (
                <p className="mb-2 rounded-lg bg-lilac-50 px-3 py-2 text-xs text-charcoal" data-upload-suggested>
                  Suggested from {suggest.name}&apos;s profile: they&apos;re tagged in each photo you add. Take them off any photo they&apos;re not in with &ldquo;change&rdquo;.
                </p>
              )}
              <ChildPicker children={ctx.children} rooms={ctx.rooms} value={shared} onChange={setShared} label="Children pictured" id="upload-children" />
              <button
                type="button"
                className="btn-secondary mt-2 w-full text-sm"
                disabled={!shared.length}
                onClick={() => setItems((x) => x.map((i) => (i.status === "done" || i.status === "duplicate" ? i : { ...i, childIds: Array.from(new Set([...i.childIds, ...shared])) })))}
                data-apply-children
              >
                Tag {shared.length ? `${shared.length === 1 ? "this child" : "these children"}` : "children"} in all photos
              </button>
              <p className="mt-1 text-xs text-charcoal/60">Then use &ldquo;change&rdquo; under any photo to adjust it on its own.</p>
            </div>
            <div>
              <label className="label" htmlFor="up-activity">
                Activity (optional)
              </label>
              <input id="up-activity" className="input" value={activity} maxLength={120} onChange={(e) => setActivity(e.target.value)} placeholder="e.g. Water play" />
            </div>
            <div>
              <label className="label" htmlFor="up-caption">
                Caption (optional)
              </label>
              <textarea id="up-caption" className="input min-h-[70px]" value={caption} maxLength={2000} onChange={(e) => setCaption(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="up-album">
                Album (optional)
              </label>
              <select id="up-album" className="input" value={album} onChange={(e) => setAlbum(e.target.value)} data-upload-album>
                <option value="">No album</option>
                {ctx.albums.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
                <option value="__new">New album…</option>
              </select>
              {album === "__new" && <input className="input mt-2" value={newAlbum} maxLength={120} onChange={(e) => setNewAlbum(e.target.value)} placeholder="Album title, e.g. Water play" aria-label="New album title" data-new-album />}
            </div>
            <p className="text-xs text-charcoal/60">
              Uploaded by <span className="font-medium text-charcoal">{ctx.me.name}</span>
            </p>
            {message && <p role="status" className="rounded-lg bg-status-readyBg px-3 py-2 text-sm text-charcoal" data-upload-message>{message}</p>}
            <button type="button" className="btn-primary w-full" disabled={busy || toUpload === 0 || counts.preparing > 0 || (album === "__new" && !newAlbum.trim())} onClick={() => uploadAll()} data-upload-all>
              {busy ? "Uploading…" : counts.preparing ? "Getting photos ready…" : `Upload ${toUpload} photo${toUpload === 1 ? "" : "s"}`}
            </button>
            {counts.done > 0 && !busy && (
              <div className="flex flex-wrap gap-3 text-sm">
                {suggest && (
                  <Link href={suggest.returnHref} className="font-medium text-lilac-700 hover:underline" data-upload-back-child>
                    Back to {suggest.name}&apos;s photos
                  </Link>
                )}
                <Link href="/photos" className="font-medium text-lilac-700 hover:underline">
                  See them in the gallery
                </Link>
                <Link href="/photos?view=untagged" className="font-medium text-lilac-700 hover:underline">
                  Tag untagged photos
                </Link>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
