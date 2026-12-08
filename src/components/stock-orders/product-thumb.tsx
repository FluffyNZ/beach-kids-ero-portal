"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/** A small square product photo, or a plain placeholder when there isn't one (or it can't load). */
export function ProductThumb({ src, alt = "", size = "sm", className }: { src?: string | null; alt?: string; size?: "xs" | "sm" | "md" | "lg"; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const dim = { xs: "h-8 w-8", sm: "h-11 w-11", md: "h-16 w-16", lg: "h-28 w-28" }[size];
  if (src && failed !== src) {
    // eslint-disable-next-line @next/next/no-img-element -- signed Supabase Storage link or a local preview
    return <img src={src} alt={alt} onError={() => setFailed(src)} data-thumb="photo" className={cn("shrink-0 rounded-lg border border-charcoal/10 bg-white object-contain", dim, className)} />;
  }
  return (
    <span aria-hidden={alt ? undefined : true} role={alt ? "img" : undefined} aria-label={alt || undefined} data-thumb="none" className={cn("flex shrink-0 items-center justify-center rounded-lg border border-dashed border-charcoal/15 bg-charcoal/[0.03] text-charcoal/30", dim, className)}>
      <svg viewBox="0 0 24 24" className="h-1/2 w-1/2" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9Z" />
        <path d="m3 7.5 9 4.5 9-4.5M12 12v9" />
      </svg>
    </span>
  );
}
