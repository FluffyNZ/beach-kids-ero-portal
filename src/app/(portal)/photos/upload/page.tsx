import Link from "next/link";
import { PhotoUploader } from "@/components/photos/photo-uploader";
import { canManagePhotos, getPhotoContext } from "@/lib/data/photos";
import { isUuid } from "@/lib/photos/rules";

export const metadata = { title: "Upload photos" };
export const dynamic = "force-dynamic";

export default async function UploadPhotosPage({ searchParams = {} }: { searchParams?: Record<string, string | undefined> }) {
  const ctx = (await canManagePhotos()) ? await getPhotoContext() : null;
  // From a child's profile (?child=…): suggest that child as a tag.
  const child = ctx && isUuid(searchParams.child) ? ctx.children.find((c) => c.id === searchParams.child) ?? null : null;
  const suggest = child ? { childId: child.id, name: child.name.split(" (")[0].split(" ")[0], returnHref: `/children/${child.id}?tab=photos` } : null;
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
      <nav aria-label="Breadcrumb" className="text-sm text-charcoal/70">
        {child ? (
          <Link href={`/children/${child.id}?tab=photos`} className="hover:underline">
            {child.name}
          </Link>
        ) : (
          <Link href="/photos" className="hover:underline">
            Photos
          </Link>
        )}{" "}
        › <span className="font-medium text-charcoal">Upload</span>
      </nav>
      <h1 className="text-2xl font-bold tracking-tight text-charcoal">Upload photos</h1>
      {ctx ? <PhotoUploader ctx={ctx} suggest={suggest} /> : <p className="card p-5 text-sm text-charcoal/70" data-photos-refused>Photos are only for admin logins for now.</p>}
    </div>
  );
}
