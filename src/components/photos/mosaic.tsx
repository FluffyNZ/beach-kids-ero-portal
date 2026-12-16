"use client";

// Photos (stage 2): a moment's photos as an editorial layout. One photo is
// shown large; two side by side; three as one large and two stacked; four
// as a two-by-two grid; five or more as one large and four small, the last
// showing +N for the rest. Every photo opens the viewer.
import { mosaicLayout } from "@/lib/photos/moments";
import type { MomentPhoto } from "@/lib/data/photos";
import { cn } from "@/lib/utils";

export function Mosaic({ photos, label, onOpen }: { photos: MomentPhoto[]; label: string; onOpen: (index: number) => void }) {
  const { layout, shown, extra } = mosaicLayout(photos.length);
  const list = photos.slice(0, shown);
  const grid: Record<string, string> = {
    one: "grid-cols-1",
    two: "grid-cols-2",
    three: "grid-cols-3 grid-rows-2",
    four: "grid-cols-2 grid-rows-2",
    many: "grid-cols-4 grid-rows-3 sm:grid-rows-2",
  };
  const box: Record<string, string> = {
    one: "aspect-[16/10]",
    two: "aspect-[2/1] sm:aspect-[5/2]",
    three: "aspect-[3/2] sm:aspect-[2/1]",
    four: "aspect-square sm:aspect-[2/1]",
    many: "aspect-[4/3] sm:aspect-[2/1]",
  };
  const tile = (i: number) =>
    layout === "three" ? (i === 0 ? "col-span-2 row-span-2" : "") : layout === "many" ? (i === 0 ? "col-span-4 row-span-2 sm:col-span-2" : "") : "";
  return (
    <div className={cn("grid gap-1.5 overflow-hidden rounded-2xl", grid[layout], box[layout])} data-mosaic={layout}>
      {list.map((p, i) => {
        const last = i === shown - 1 && extra > 0;
        const src = p.featureUrl ?? p.thumbUrl;
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => onOpen(i)}
            className={cn("group relative min-h-0 overflow-hidden bg-sand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lilac-700", tile(i))}
            aria-label={last ? `Open photo ${i + 1} of ${photos.length} from ${label} (${extra} more)` : `Open photo ${i + 1} of ${photos.length} from ${label}`}
            data-moment-photo={p.id}
          >
            {src && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={src} alt="" loading={i === 0 ? "eager" : "lazy"} decoding="async" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
            )}
            {last && (
              <span className="absolute inset-0 flex items-center justify-center bg-charcoal/55 text-2xl font-semibold text-white" data-more-photos={extra}>
                +{extra}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
