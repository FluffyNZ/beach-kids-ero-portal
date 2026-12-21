"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

const KEY = "earlydesk:origin";

/** Remembers the page a conversation (or draft) was opened from, so Back can
 * return to it with its scroll position. Session only; just the address. */
export function markOrigin() {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ path: location.pathname, at: Date.now() }));
  } catch {
    // Back still works as an ordinary link.
  }
}

/** A link that remembers where it was followed from (see BackLink). */
export function OriginLink(props: React.ComponentProps<typeof Link>) {
  const { onClick, ...rest } = props;
  return (
    <Link
      {...rest}
      onClick={(e: React.MouseEvent<HTMLAnchorElement>) => {
        markOrigin();
        onClick?.(e);
      }}
    />
  );
}

/** Back to where you came from. When this tab came here from that page, it
 * goes back in history (so the page's place is kept); otherwise it's an
 * ordinary link. */
export function BackLink({ href, label }: { href: string; label: string }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      onClick={(e: React.MouseEvent<HTMLAnchorElement>) => {
        try {
          const o = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { path: string; at: number } | null;
          const target = new URL(href, location.origin).pathname;
          if (o && o.path === target && Date.now() - o.at < 30 * 60_000 && window.history.length > 1) {
            e.preventDefault();
            sessionStorage.removeItem(KEY);
            router.back();
          }
        } catch {
          // Follow the link.
        }
      }}
      className="inline-flex min-h-[44px] items-center self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline md:min-h-0"
      data-back-link
    >
      ← {label}
    </Link>
  );
}
