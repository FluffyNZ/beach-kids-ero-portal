"use client";

// Home (Photos stage 2): "Moments at <centre>" — the latest photo uploads,
// one card per upload session, newest first. Only shown to logins that can
// see photos (the page checks; the database does too). Photos open in the
// existing viewer.
import { useState } from "react";
import Link from "next/link";
import { Panel } from "@/components/ui/panel";
import { StaffAvatar } from "@/components/staff/staff-avatar";
import { Mosaic } from "@/components/photos/mosaic";
import { LazyPhotoViewer } from "@/components/photos/lazy-viewer";
import { loadMoments } from "@/lib/actions/photos";
import { momentWhen } from "@/lib/photos/moments";
import type { Moment, MomentsPage } from "@/lib/data/photos";

export function MomentsSection({ centreName, initial }: { centreName: string; initial: MomentsPage }) {
  const [moments, setMoments] = useState<Moment[]>(initial.moments);
  const [next, setNext] = useState<string | null>(initial.next);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{ moment: number; index: number } | null>(null);
  const more = async () => {
    if (!next || loading) return;
    setLoading(true);
    setError(null);
    const r = await loadMoments(next);
    setLoading(false);
    if (!r.ok) return setError(r.error);
    setMoments((m) => [...m, ...r.moments.filter((x) => !m.some((y) => y.key === x.key))]);
    setNext(r.next);
  };
  const current = open ? moments[open.moment] : null;

  return (
    <Panel
      id="moments"
      title={`Moments at ${centreName}`}
      description="Recent photos from around the centre. Private to the centre."
      headerAction={
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Link href="/photos/upload" className="btn-primary px-3 py-1.5 text-sm" data-moments-upload>
            Upload photos
          </Link>
          <Link href="/photos" className="btn-secondary px-3 py-1.5 text-sm" data-moments-all>
            View all photos
          </Link>
        </div>
      }
      bodyClassName="border-t border-charcoal/10"
    >
      <div data-moments>
        {moments.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-charcoal/60" data-moments-empty>
            No photos yet. Upload some and they&apos;ll appear here.
          </p>
        ) : (
          <ul className="divide-y divide-charcoal/10">
            {moments.map((m, mi) => {
              const title = m.activity ?? (m.count === 1 ? "A photo" : "Photos");
              return (
                <li key={m.key} className="flex flex-col gap-3 px-5 py-4" data-moment={m.key}>
                  <div className="flex items-start gap-3">
                    <StaffAvatar fullName={m.uploader.name} photoUrl={m.uploader.photoUrl} size="row" decorative />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                        <span className="font-semibold text-charcoal" data-moment-uploader>
                          {m.uploader.name}
                        </span>
                        <span className="text-charcoal/60" data-moment-when>
                          {momentWhen(m.uploadedAt)}
                        </span>
                      </p>
                      {m.rooms.length > 0 && (
                        <p className="mt-0.5 flex flex-wrap gap-1" data-moment-rooms>
                          {m.rooms.map((r) => (
                            <span key={r} className="rounded-full bg-lilac-50 px-2 py-0.5 text-xs font-medium text-charcoal/80">
                              {r}
                            </span>
                          ))}
                        </p>
                      )}
                    </div>
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-charcoal" data-moment-title>
                      {title}
                    </h3>
                    {m.caption && (
                      <p className="mt-0.5 line-clamp-3 whitespace-pre-line text-sm text-charcoal/80" data-moment-caption>
                        {m.caption}
                      </p>
                    )}
                  </div>
                  <Mosaic photos={m.photos} label={title} onOpen={(index) => setOpen({ moment: mi, index })} />
                  <p className="text-xs text-charcoal/60" data-moment-counts>
                    {m.count} photo{m.count === 1 ? "" : "s"} · {m.childCount === 0 ? "No children tagged" : `${m.childCount} ${m.childCount === 1 ? "child" : "children"} tagged`}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
        {error && (
          <p role="alert" className="mx-5 mb-3 rounded-xl bg-status-actionBg px-3 py-2 text-sm text-status-action">
            {error}
          </p>
        )}
        {next && (
          <div className="border-t border-charcoal/10 px-5 py-3 text-center">
            <button type="button" className="btn-ghost text-sm" onClick={more} disabled={loading} data-moments-more>
              {loading ? "Loading…" : "Show more moments"}
            </button>
          </div>
        )}
      </div>
      {open && current && (
        <LazyPhotoViewer photos={current.photos} index={open.index} onIndex={(index) => setOpen({ moment: open.moment, index })} onClose={() => setOpen(null)} />
      )}
    </Panel>
  );
}
