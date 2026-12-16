"use client";
import { UsageList, type UsageItem } from "@/components/photos/usage-list";

// A child's Photos tab (Photos stage 2): every photo they're tagged in, by
// their tags (nothing is copied). Loads when the tab is opened. The latest
// few up top, then the whole gallery, newest first, with filters by month,
// room and album; select several to download or change them together.
import { useEffect, useState } from "react";
import Link from "next/link";
import { PhotoGallery, type ChildMode } from "@/components/photos/photo-gallery";
import { ChildUseStrip } from "@/components/photos/photo-permissions";
import { LazyPhotoViewer } from "@/components/photos/lazy-viewer";
import { loadChildPhotoTab } from "@/lib/actions/photos";
import type { GridPhoto, PhotoContext, PhotoCursor } from "@/lib/data/photos";
import type { PhotoFilters } from "@/lib/photos/rules";
import type { UseCell } from "@/lib/photos/permissions";

export function ChildPhotosTab({
  childId,
  firstName,
  left,
  total,
  childMode,
  search,
  uses,
}: {
  childId: string;
  firstName: string;
  left: boolean;
  total: number;
  childMode: Omit<ChildMode, "extraQuery">;
  search: { room: string | null; from: string | null; to: string | null; album: string | null };
  uses: Record<string, UseCell> | null;
}) {
  const [state, setState] = useState<{ initial: { items: GridPhoto[]; next: PhotoCursor }; ctx: PhotoContext; usage: UsageItem[] | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const key = JSON.stringify(search);
  useEffect(() => {
    let live = true;
    setError(null);
    const q: Record<string, string> = { child: childId };
    for (const [k, v] of Object.entries(search)) if (v) q[k] = v;
    loadChildPhotoTab(childId, q).then((r) => {
      if (!live) return;
      if (r.ok) setState({ initial: r.initial, ctx: r.ctx, usage: r.usage });
      else setError(r.error);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [childId, key]);
  const filters: PhotoFilters = { view: "all", child: childId, room: search.room, from: search.from, to: search.to, uploader: null, album: search.album };
  const filtered = Boolean(search.room || search.from || search.to || search.album);
  const latest = !filtered && state && total > 6 ? state.initial.items.slice(0, 6) : [];

  return (
    <div className="flex flex-col gap-5" data-child-photos>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-lg font-semibold text-charcoal" data-child-photo-total={total}>
            {total} photo{total === 1 ? "" : "s"} of {firstName}
          </p>
          <p className="text-sm text-charcoal/60">
            {left
              ? `${firstName} has left. Their photos stay linked to their record; nothing is deleted automatically.`
              : "Every photo they're tagged in, whichever room they were in at the time."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/photos/upload?child=${childId}`} className="btn-primary" data-child-upload>
            Upload photos
          </Link>
          <Link href={`/photos?child=${childId}`} className="btn-secondary">
            Open in Photos
          </Link>
        </div>
      </div>

      {uses && <ChildUseStrip uses={uses} name={firstName} />}

      {state && (state.usage === null || state.usage.length > 0) && (
        <section aria-labelledby="child-photo-usage" className="flex flex-col gap-2" data-child-usage>
          <h3 id="child-photo-usage" className="text-sm font-semibold text-charcoal">
            Where {firstName}&apos;s photos have been used
            {state.usage && state.usage.some((u) => u.concerns.length) ? <span className="ml-2 rounded-full bg-status-actionBg px-2 py-0.5 text-xs text-status-action">{state.usage.filter((u) => u.concerns.length).length} affected by a permission change</span> : null}
          </h3>
          <UsageList items={state.usage} showThumbs />
        </section>
      )}

      {error && (
        <p role="alert" className="rounded-2xl bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          {error}
        </p>
      )}
      {!state && !error && (
        <div className="flex flex-col gap-2" aria-busy="true">
          <span className="sr-only">Loading photos…</span>
          <span className="h-24 animate-pulse rounded-2xl bg-charcoal/[0.06]" />
        </div>
      )}

      {latest.length > 0 && (
        <section aria-labelledby="latest-photos" data-latest-photos>
          <h3 id="latest-photos" className="mb-2 text-sm font-semibold text-charcoal">
            Latest photos
          </h3>
          <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {latest.map((p, i) => (
              <li key={p.id}>
                <button type="button" onClick={() => setViewing(i)} className="group block aspect-square w-full overflow-hidden rounded-xl bg-sand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700" aria-label={`Open photo ${i + 1} of ${latest.length}`} data-latest-photo={p.id}>
                  {p.thumbUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.thumbUrl} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]" />
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {state && (
        <section aria-labelledby="all-child-photos" className="flex flex-col gap-2">
          <h3 id="all-child-photos" className="text-sm font-semibold text-charcoal">
            All photos
          </h3>
          <PhotoGallery
            key={key}
            initial={state.initial}
            filters={filters}
            ctx={state.ctx}
            basePath={`/children/${childId}`}
            childMode={{ ...childMode, extraQuery: { tab: "photos" } }}
            emptyText={total === 0 ? `No photos of ${firstName} yet. Upload some, or tag ${firstName} in photos already in the gallery.` : "No photos match these filters."}
          />
        </section>
      )}
      {viewing !== null && latest[viewing] && <LazyPhotoViewer photos={latest} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

/** The small card on the child's Overview: their latest photos and a View all. */
export function RecentPhotosCard({ total, items, viewAll }: { total: number; items: GridPhoto[]; viewAll: React.ReactNode }) {
  const [viewing, setViewing] = useState<number | null>(null);
  const shown = items.slice(0, 6);
  return (
    <section className="rounded-2xl border border-charcoal/10 bg-white" aria-labelledby="recent-photos-heading" data-recent-photos>
      <header className="flex items-center justify-between gap-2 px-5 pb-3 pt-4">
        <h2 id="recent-photos-heading" className="flex items-center gap-2 text-base font-semibold text-charcoal">
          Recent photos
          {total > 0 && <span className="rounded-full bg-lilac-100 px-2 py-0.5 text-xs font-semibold text-charcoal">{total}</span>}
        </h2>
        {viewAll}
      </header>
      <div className="px-5 pb-5">
        {shown.length === 0 ? (
          <p className="text-sm text-charcoal/60">No photos yet.</p>
        ) : (
          <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {shown.map((p, i) => (
              <li key={p.id}>
                <button type="button" onClick={() => setViewing(i)} className="group block aspect-square w-full overflow-hidden rounded-xl bg-sand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700" aria-label={`Open photo ${i + 1} of ${shown.length}`} data-recent-photo={p.id}>
                  {p.thumbUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.thumbUrl} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]" />
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {viewing !== null && shown[viewing] && <LazyPhotoViewer photos={shown} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />}
    </section>
  );
}
