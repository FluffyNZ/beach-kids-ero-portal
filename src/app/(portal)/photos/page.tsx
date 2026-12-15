import Link from "next/link";
import { PhotosHeader } from "@/components/photos/photos-header";
import { PhotoGallery } from "@/components/photos/photo-gallery";
import { AlbumForm } from "@/components/photos/album-form";
import { ChildDirectory } from "@/components/photos/child-directory";
import { canManagePhotos, getPhotoContext, getPhotoSummary, listPhotos } from "@/lib/data/photos";
import { CENTRE_WIDE, formatBytes, parseFilters } from "@/lib/photos/rules";

export const metadata = { title: "Photos" };
export const dynamic = "force-dynamic";

/** Photos (0123): the centre's private photo gallery. Admin logins only. */
export default async function PhotosPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  if (!(await canManagePhotos())) {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
        <h1 className="text-2xl font-bold tracking-tight text-charcoal">Photos</h1>
        <p className="card p-5 text-sm text-charcoal/70" data-photos-refused>
          Photos are only for admin logins for now.
        </p>
      </div>
    );
  }
  const f = parseFilters(searchParams);
  const [ctx, summary] = await Promise.all([getPhotoContext(), getPhotoSummary()]);
  if (!ctx || !summary) {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
        <PhotosHeader active={f.view} upload={false} />
        <p className="card p-5 text-sm text-charcoal/70" data-photos-not-ready>
          Photos need the latest database update (migration 0123) to be run in Supabase first.
        </p>
      </div>
    );
  }
  const counts = { untagged: summary.untagged, deleted: summary.deleted };
  const roomName = new Map(ctx.rooms.map((r) => [r.id, r.name]));
  const childName = new Map(ctx.children.map((c) => [c.id, c.name]));

  let body: React.ReactNode;
  if (f.view === "albums") {
    body = (
      <div className="flex flex-col gap-4">
        <div className="flex justify-end">
          <AlbumForm />
        </div>
        {ctx.albums.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-charcoal/15 px-6 py-12 text-center text-sm text-charcoal/60">No albums yet. Make one for an event, a theme or a time of year, then add photos to it.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {ctx.albums.map((a) => (
              <li key={a.id}>
                <Link href={`/photos/albums/${a.id}`} className="group block" data-album-tile={a.title}>
                  <div className="aspect-square overflow-hidden rounded-2xl bg-sand-100">
                    {a.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.coverUrl} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-sm text-charcoal/40">Empty</div>
                    )}
                  </div>
                  <p className="mt-2 truncate text-sm font-semibold text-charcoal">{a.title}</p>
                  <p className="text-xs text-charcoal/60">
                    {a.count} photo{a.count === 1 ? "" : "s"}
                    {a.albumDate ? ` · ${new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${a.albumDate}T00:00:00Z`))}` : ""}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  } else if (f.view === "rooms") {
    const tiles = [
      ...ctx.rooms.map((r) => ({ key: r.id, name: r.name, ...(summary.rooms.find((x) => x.roomId === r.id) ?? { count: 0, latestUrl: null }) })),
      { key: CENTRE_WIDE, name: "Centre-wide", count: summary.centreWide, latestUrl: null as string | null },
    ];
    body = (
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <li key={t.key}>
            <Link href={`/photos?room=${t.key}`} className="group block" data-room-tile={t.name}>
              <div className="aspect-[4/3] overflow-hidden rounded-2xl bg-sand-100">
                {t.latestUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={t.latestUrl} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]" />
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-charcoal/40">{t.count ? "" : "No photos yet"}</div>
                )}
              </div>
              <p className="mt-2 text-sm font-semibold text-charcoal">{t.name}</p>
              <p className="text-xs text-charcoal/60">
                {t.count} photo{t.count === 1 ? "" : "s"}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    );
  } else if (f.view === "children") {
    const stat = new Map(summary.children.map((c) => [c.childId, c]));
    body = (
      <ChildDirectory
        rows={ctx.children.map((c) => ({ id: c.id, name: c.name, room: c.roomId ? roomName.get(c.roomId) ?? null : null, left: c.status !== "active", count: stat.get(c.id)?.count ?? 0, photoUrl: c.photoUrl, latestUrl: stat.get(c.id)?.latestUrl ?? null }))}
      />
    );
  } else {
    const initial = await listPhotos(f);
    const scope = [f.child ? childName.get(f.child) ?? "A child" : null, f.room ? (f.room === CENTRE_WIDE ? "Centre-wide" : roomName.get(f.room) ?? "A room") : null].filter(Boolean).join(" · ");
    body = (
      <div className="flex flex-col gap-3">
        {f.view === "untagged" && <p className="text-sm text-charcoal/70">Photos with no children tagged and not marked as having no children in them. Select some to tag them together.</p>}
        {f.view === "deleted" && <p className="text-sm text-charcoal/70">Deleted photos stay here for 30 days. Restore them, or delete them for good.</p>}
        {scope && (
          <p className="text-sm text-charcoal" data-photo-scope>
            Showing <span className="font-semibold">{scope}</span>
            {f.child && (
              <>
                {" · "}
                <Link href={`/children/${f.child}`} className="text-lilac-700 hover:underline">
                  Open profile
                </Link>
              </>
            )}
          </p>
        )}
        <PhotoGallery
          key={JSON.stringify(f)}
          initial={initial}
          filters={f}
          ctx={ctx}
          emptyText={
            f.view === "deleted"
              ? "Nothing in Recently deleted."
              : f.view === "untagged"
                ? "Every photo is tagged."
                : summary.active === 0
                  ? "No photos yet. Upload some to start the gallery."
                  : "No photos match these filters."
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
      <PhotosHeader active={f.view === "all" && (f.child || f.room) ? null : f.view} counts={counts} />
      {body}
      <p className="text-xs text-charcoal/50" data-photo-storage>
        {summary.active} photo{summary.active === 1 ? "" : "s"} · {formatBytes(summary.bytes)} stored, privately. Only admin logins can see them.
      </p>
    </div>
  );
}
