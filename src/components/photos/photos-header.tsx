// Photos: the page heading and tabs, shared by the gallery pages.
import Link from "next/link";
import { LockIcon } from "@/components/icons";
import { PHOTO_VIEWS, PHOTO_VIEW_LABEL, type PhotoView } from "@/lib/photos/rules";

export function PhotosHeader({ active, counts, upload = true }: { active: PhotoView | null; counts?: { untagged: number; deleted: number }; upload?: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-charcoal">Photos</h1>
          <span className="flex items-center gap-1 rounded-full bg-sand-100 px-2 py-0.5 text-xs font-medium text-charcoal/70" title="Only admin logins can see these photos.">
            <LockIcon className="h-3 w-3" /> Private
          </span>
        </div>
        {upload && (
          <Link href="/photos/upload" className="btn-primary" data-upload-link>
            Upload photos
          </Link>
        )}
      </div>
      <nav className="-mx-1 flex gap-1 overflow-x-auto border-b border-charcoal/10" aria-label="Photo views">
        {PHOTO_VIEWS.map((v) => {
          const on = active === v;
          const n = v === "untagged" ? counts?.untagged : v === "deleted" ? counts?.deleted : undefined;
          return (
            <Link
              key={v}
              href={v === "all" ? "/photos" : `/photos?view=${v}`}
              aria-current={on ? "page" : undefined}
              className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium ${on ? "border-charcoal text-charcoal" : "border-transparent text-charcoal/55 hover:text-charcoal"}`}
              data-photo-tab={v}
            >
              {PHOTO_VIEW_LABEL[v]}
              {n ? <span className="ml-1.5 rounded-full bg-sand-200 px-1.5 text-xs text-charcoal/70">{n}</span> : null}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
