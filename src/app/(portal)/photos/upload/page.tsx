import Link from "next/link";
import { PhotoUploader } from "@/components/photos/photo-uploader";
import { canManagePhotos, getPhotoContext } from "@/lib/data/photos";

export const metadata = { title: "Upload photos" };
export const dynamic = "force-dynamic";

export default async function UploadPhotosPage() {
  const ctx = (await canManagePhotos()) ? await getPhotoContext() : null;
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
      <nav aria-label="Breadcrumb" className="text-sm text-charcoal/70">
        <Link href="/photos" className="hover:underline">
          Photos
        </Link>{" "}
        › <span className="font-medium text-charcoal">Upload</span>
      </nav>
      <h1 className="text-2xl font-bold tracking-tight text-charcoal">Upload photos</h1>
      {ctx ? <PhotoUploader ctx={ctx} /> : <p className="card p-5 text-sm text-charcoal/70" data-photos-refused>Photos are only for admin logins for now.</p>}
    </div>
  );
}
