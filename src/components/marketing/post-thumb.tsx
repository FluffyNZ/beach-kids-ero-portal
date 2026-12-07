import { cn } from "@/lib/utils";

/** A small square thumbnail for lists. Shows the whole image (letterboxed)
 * so a portrait poster is still recognisable. */
export function PostThumb({ media, className }: { media: { url: string; mediaType: "image" | "video" } | null | undefined; className?: string }) {
  return (
    <span className={cn("flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-charcoal/10 bg-lilac-50", className)} aria-hidden="true">
      {media ? (
        media.mediaType === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={media.url} alt="" loading="lazy" className="h-full w-full object-contain" />
        ) : (
          <span className="relative flex h-full w-full items-center justify-center bg-charcoal/80">
            <svg viewBox="0 0 16 16" className="h-5 w-5 text-white" fill="currentColor">
              <path d="M5 3.5v9l7-4.5z" />
            </svg>
          </span>
        )
      ) : (
        <svg viewBox="0 0 24 24" className="h-5 w-5 text-lilac-600" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M5 5h14v14H5z" strokeLinejoin="round" />
          <path d="M8 9h8M8 12.5h8M8 16h5" strokeLinecap="round" />
        </svg>
      )}
    </span>
  );
}
