"use client";

// Photos: create or edit an album (title, date, description), or delete it.
// Deleting an album never deletes its photos.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteAlbum, saveAlbum } from "@/lib/actions/photos";

export function AlbumForm({ album = null, onDone }: { album?: { id: string; title: string; description: string | null; albumDate: string | null } | null; onDone?: () => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(album?.title ?? "");
  const [date, setDate] = useState(album?.albumDate ?? "");
  const [description, setDescription] = useState(album?.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, start] = useTransition();
  if (!open)
    return (
      <button type="button" className={album ? "btn-secondary" : "btn-primary"} onClick={() => setOpen(true)} data-album-open>
        {album ? "Edit album" : "New album"}
      </button>
    );
  return (
    <form
      className="flex w-full flex-col gap-3 rounded-2xl border border-charcoal/10 bg-white p-4 sm:w-[28rem]"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await saveAlbum(album?.id ?? null, { title, albumDate: date || null, description });
          if (!r.ok) return setError(r.error);
          setOpen(false);
          onDone?.();
          if (!album) router.push(`/photos/albums/${r.id}`);
          else router.refresh();
        });
      }}
      data-album-form
    >
      <div>
        <label className="label" htmlFor="album-title">
          Title
        </label>
        <input id="album-title" className="input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Matariki 2027" required />
      </div>
      <div>
        <label className="label" htmlFor="album-date">
          Date (optional)
        </label>
        <input id="album-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <div>
        <label className="label" htmlFor="album-description">
          Description (optional)
        </label>
        <textarea id="album-description" className="input min-h-[70px]" value={description} maxLength={1000} onChange={(e) => setDescription(e.target.value)} />
      </div>
      {error && <p className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-status-action">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {album ? (
          confirmDelete ? (
            <span className="flex items-center gap-2 text-sm">
              Delete the album? Its photos stay in the gallery.
              <button type="button" className="btn-ghost text-status-action" disabled={pending} onClick={() => start(async () => { const r = await deleteAlbum(album.id); if (r.ok) router.push("/photos?view=albums"); else setError(r.error); })} data-album-delete-confirm>
                Delete
              </button>
            </span>
          ) : (
            <button type="button" className="btn-ghost text-status-action" onClick={() => setConfirmDelete(true)} data-album-delete>
              Delete album
            </button>
          )
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={pending} data-album-save>
            {pending ? "Saving…" : album ? "Save" : "Create album"}
          </button>
        </div>
      </div>
    </form>
  );
}
