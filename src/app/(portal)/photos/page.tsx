import Link from "next/link";
import { PhotosHeader } from "@/components/photos/photos-header";
import { PhotoGallery } from "@/components/photos/photo-gallery";
import { AlbumForm } from "@/components/photos/album-form";
import { ChildDirectory } from "@/components/photos/child-directory";
import { getPhotoContext, getPhotoSummary, listPhotos } from "@/lib/data/photos";
import { getPhotoAccess } from "@/lib/data/photo-access";
import { getArchivedMoments, getFeed, getMyMoments, getReviewQueue } from "@/lib/data/moments";
import { anyPhotoAccess, roomAllowed, type PhotoAccess } from "@/lib/photos/access";
import { isUuid } from "@/lib/photos/rules";
import { MomentFeed } from "@/components/moments/moment-feed";
import { createClient } from "@/lib/supabase/server";
import { CENTRE_WIDE, formatBytes, parseFilters } from "@/lib/photos/rules";

export const metadata = { title: "Photos" };
export const dynamic = "force-dynamic";

/** Photos: the centre's private photo gallery (managers) and the Moments
 * feed (staff given photo access, stage 3). Nothing here goes to families. */
export default async function PhotosPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const access = await getPhotoAccess();
  if (!anyPhotoAccess(access)) {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
        <h1 className="text-2xl font-bold tracking-tight text-charcoal">Photos</h1>
        <p className="card p-5 text-sm text-charcoal/70" data-photos-refused>
          Your login doesn&apos;t have photo access. An admin can switch it on in Photos → Settings.
        </p>
      </div>
    );
  }
  const f = parseFilters(searchParams);
  // Staff without "Manage all photos" see the Moments feed only.
  if (f.view === "feed" || !access.manage) return await feedPage(searchParams, access);
  const [ctx, summary] = await Promise.all([getPhotoContext(), getPhotoSummary()]);
  if (!ctx || !summary) {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
        <PhotosHeader active={f.view} upload={false} share={false} />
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
      <PhotosHeader active={f.view === "all" && (f.child || f.room) ? null : f.view} counts={counts} settings={access.isAdmin} usage />
      {body}
      <p className="text-xs text-charcoal/50" data-photo-storage>
        {summary.active} photo{summary.active === 1 ? "" : "s"} · {formatBytes(summary.bytes)} stored, privately. Only staff given photo access can see them.
      </p>
    </div>
  );
}

/** The Moments feed (stage 3). */
async function feedPage(searchParams: Record<string, string | undefined>, access: PhotoAccess) {
  if (!access.ready) {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
        <PhotosHeader active="feed" upload={false} share={false} tabs={access.manage} />
        <p className="card p-5 text-sm text-charcoal/70" data-moments-not-ready>
          Moments need the latest database update (migration 0125) to be run in Supabase first.
        </p>
      </div>
    );
  }
  const room = isUuid(searchParams.room) ? searchParams.room : null;
  const activity = isUuid(searchParams.activity) ? searchParams.activity : null;
  const supabase = createClient();
  const [feed, mine, review, archived, { data: rooms }, { data: acts }] = await Promise.all([
    getFeed({ room, activity }).catch(() => ({ posts: [], next: null })),
    getMyMoments(),
    getReviewQueue(),
    getArchivedMoments(),
    supabase.from("roster_rooms").select("id, name, sort_order").order("sort_order"),
    (supabase.from("photo_activities") as any).select("id, name, sort_order").eq("active", true).order("sort_order"),
  ]);
  const shared = searchParams.shared === "published" ? "Shared. Your moment is in the feed." : searchParams.shared === "submitted" ? "Sent for review. A manager will publish it." : null;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 lg:max-w-3xl">
      <PhotosHeader active="feed" upload={access.manage} share={false} tabs={access.manage} settings={access.isAdmin} usage={access.manage} counts={{ untagged: 0, deleted: 0, review: review.length }} />
      <MomentFeed
        initial={feed}
        composeHref="/photos/new"
        basePath="/photos?view=feed"
        rooms={((rooms ?? []) as any[]).filter((r) => roomAllowed(access, r.id) && String(r.name).toLowerCase() !== "float").map((r) => ({ id: r.id, name: r.name }))}
        activities={((acts ?? []) as any[]).map((a) => ({ id: a.id, name: a.name }))}
        filter={{ room, activity }}
        mine={mine}
        review={review}
        archived={access.manage ? archived : null}
        canShare={access.upload}
        notice={shared}
      />
    </div>
  );
}

