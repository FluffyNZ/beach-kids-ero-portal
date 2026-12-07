"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { IG_MAX_RATIO, IG_MIN_RATIO } from "@/lib/marketing/media-validation";
import type { MarketingPlatform, MarketingPostMedia } from "@/lib/types";

type PreviewMedia = Pick<MarketingPostMedia, "url" | "mediaType" | "width" | "height">;

/** Approximate Facebook and Instagram previews. Images are never cropped
 * here unless the platform itself would crop them, so a portrait poster
 * shows its whole design. Where Instagram would refuse the shape, the
 * preview says so instead of quietly trimming it. */
export function PostPreview({
  platforms,
  captions,
  accountNames,
  media,
}: {
  platforms: MarketingPlatform[];
  captions: Record<MarketingPlatform, string>;
  accountNames: Record<MarketingPlatform, string | null>;
  media: PreviewMedia | null;
}) {
  const available = (["facebook", "instagram"] as const).filter((p) => platforms.includes(p));
  const [chosen, setChosen] = useState<MarketingPlatform>(available[0] ?? "facebook");
  const active = available.includes(chosen as never) ? chosen : available[0];

  if (!active) {
    return <p className="px-5 pb-5 text-sm text-charcoal/70">Choose Facebook or Instagram to see a preview.</p>;
  }

  return (
    <div className="flex flex-col gap-3 px-5 pb-5">
      {available.length > 1 && (
        <div role="tablist" aria-label="Preview" className="inline-flex self-start rounded-xl border border-charcoal/10 bg-canvas p-1">
          {available.map((p) => (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={active === p}
              onClick={() => setChosen(p)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal",
                active === p ? "bg-white text-charcoal shadow-sm ring-1 ring-charcoal/10" : "text-charcoal/70 hover:text-charcoal"
              )}
            >
              {p === "facebook" ? "Facebook" : "Instagram"}
            </button>
          ))}
        </div>
      )}
      {active === "facebook" ? (
        <FacebookCard name={accountNames.facebook} caption={captions.facebook} media={media} />
      ) : (
        <InstagramCard name={accountNames.instagram} caption={captions.instagram} media={media} />
      )}
      <p className="text-xs text-charcoal/70">An approximate preview. Each app lays posts out slightly differently on phones and computers.</p>
    </div>
  );
}

function Avatar() {
  return (
    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-lilac-100 text-xs font-semibold text-charcoal">
      BK
    </span>
  );
}

function Caption({ text, lines, lead }: { text: string; lines: number; lead?: string }) {
  const [open, setOpen] = useState(false);
  if (!text.trim()) return <p className="text-sm italic text-charcoal/60">No caption yet</p>;
  const long = text.split("\n").length > lines || text.length > lines * 60;
  return (
    <div className="text-sm text-charcoal">
      <p className={cn("whitespace-pre-wrap break-words", !open && long && (lines === 2 ? "line-clamp-2" : "line-clamp-5"))}>
        {lead && <span className="mr-1 font-semibold">{lead}</span>}
        {text}
      </p>
      {long && (
        <button type="button" className="text-sm text-charcoal/60 hover:text-charcoal" onClick={() => setOpen((v) => !v)}>
          {open ? "Show less" : lines === 2 ? "more" : "See more"}
        </button>
      )}
    </div>
  );
}

function FacebookCard({ name, caption, media }: { name: string | null; caption: string; media: PreviewMedia | null }) {
  return (
    <article aria-label="Facebook preview" className="overflow-hidden rounded-xl border border-charcoal/10 bg-white">
      <header className="flex items-center gap-2.5 px-3.5 pt-3">
        <Avatar />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-charcoal">{name ?? "Beach Kids"}</p>
          <p className="text-xs text-charcoal/60">Public</p>
        </div>
      </header>
      <div className="px-3.5 py-2.5">
        <Caption text={caption} lines={5} />
      </div>
      {media &&
        (media.mediaType === "image" ? (
          <div className="flex justify-center bg-charcoal/[0.04]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={media.url} alt="" className="max-h-[36rem] w-auto max-w-full object-contain" />
          </div>
        ) : (
          <video src={media.url} controls className="max-h-[36rem] w-full bg-charcoal object-contain" />
        ))}
      <footer className="flex justify-around border-t border-charcoal/10 py-2 text-xs font-medium text-charcoal/60">
        <span>Like</span>
        <span>Comment</span>
        <span>Share</span>
      </footer>
    </article>
  );
}

function InstagramCard({ name, caption, media }: { name: string | null; caption: string; media: PreviewMedia | null }) {
  const handle = name ?? "beachkids";
  const ratio = media && media.width && media.height ? media.width / media.height : null;
  const accepted = ratio === null || (ratio >= IG_MIN_RATIO - 0.005 && ratio <= IG_MAX_RATIO + 0.005);
  return (
    <article aria-label="Instagram preview" className="overflow-hidden rounded-xl border border-charcoal/10 bg-white">
      <header className="flex items-center gap-2.5 px-3.5 py-2.5">
        <Avatar />
        <p className="truncate text-sm font-semibold text-charcoal">{handle}</p>
      </header>
      {media ? (
        media.mediaType === "image" ? (
          accepted ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={media.url} alt="" className="block w-full" style={ratio ? { aspectRatio: String(ratio) } : undefined} />
          ) : (
            <div className="relative flex aspect-[4/5] w-full items-center justify-center bg-charcoal/[0.06]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={media.url} alt="" className="h-full w-full object-contain opacity-60" />
              <p className="absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-xl bg-white/95 px-3 py-2.5 text-center text-sm text-charcoal shadow-sm ring-1 ring-charcoal/10">
                <span className="font-semibold">Instagram won&apos;t accept this shape.</span> See the photo section for ways to fix it.
              </p>
            </div>
          )
        ) : (
          <div className="relative bg-charcoal">
            <video src={media.url} controls className="mx-auto max-h-[36rem] w-full object-contain" />
            <span className="absolute left-2 top-2 rounded-md bg-white/90 px-1.5 py-0.5 text-xs font-medium text-charcoal">Reel</span>
          </div>
        )
      ) : (
        <div className="flex aspect-square w-full items-center justify-center bg-charcoal/[0.04] px-6 text-center text-sm text-charcoal/70">
          Instagram posts need a photo or video.
        </div>
      )}
      <div className="px-3.5 py-2.5">
        <Caption text={caption} lines={2} lead={handle} />
      </div>
    </article>
  );
}
