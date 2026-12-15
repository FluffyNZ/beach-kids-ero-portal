import Link from "next/link";
import { PhotoGallery } from "@/components/photos/photo-gallery";
import { AlbumForm } from "@/components/photos/album-form";
import { canManagePhotos, getPhotoContext, listPhotos } from "@/lib/data/photos";
import { isUuid, parseFilters } from "@/lib/photos/rules";

export const metadata = { title: "Album" };
export const dynamic = "force-dynamic";

export default async function AlbumPage({ params, searchParams }: { params: { id: string }; searchParams: Record<string, string | undefined> }) {
  const ctx = (await canManagePhotos()) ? await getPhotoContext() : null;
  if (!ctx) return <p className="card mx-auto max-w-6xl p-5 text-sm text-charcoal/70" data-photos-refused>Photos are only for admin logins for now.</p>;
  const album = isUuid(params.id) ? ctx.albums.find((a) => a.id === params.id) : null;
  if (!album) return <p className="card mx-auto max-w-6xl p-5 text-sm text-charcoal/70">Album not found. It may have been deleted.</p>;
  const f = { ...parseFilters(searchParams), view: "all" as const, album: album.id };
  const initial = await listPhotos(f);
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
      <nav aria-label="Breadcrumb" className="text-sm text-charcoal/70">
        <Link href="/photos?view=albums" className="hover:underline">
          Albums
        </Link>{" "}
        › <span className="font-medium text-charcoal">{album.title}</span>
      </nav>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-bold tracking-tight text-charcoal" data-album-title>
            {album.title}
          </h1>
          <p className="text-sm text-charcoal/60">
            {album.count} photo{album.count === 1 ? "" : "s"}
            {album.albumDate ? ` · ${new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${album.albumDate}T00:00:00Z`))}` : ""}
          </p>
          {album.description && <p className="mt-1 max-w-2xl whitespace-pre-line text-sm text-charcoal/80">{album.description}</p>}
        </div>
        <AlbumForm album={album} />
      </div>
      <PhotoGallery key={JSON.stringify(f)} initial={initial} filters={f} ctx={ctx} basePath={`/photos/albums/${album.id}`} albumId={album.id} emptyText="No photos in this album yet. Select photos in the gallery and choose Add to album, or pick this album when uploading." />
    </div>
  );
}
