import "server-only";
import { getPublishedHandbook } from "@/lib/data/handbook-public";
import { handbookDocument, unavailableDocument } from "@/lib/handbook/document";

// The public handbook's answer to a request: one complete page, or a plain
// "not available" page. Either way the browser is told (Content-Security-
// Policy) that this page may load only its own pictures and fonts, run only
// the one script written into it, and connect to nothing: not Earlydesk's
// data, not any other site. There is no sign-in link and no Earlydesk menu.

function headers(nonce: string): HeadersInit {
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": [
      "default-src 'none'",
      `script-src 'nonce-${nonce}'`,
      "style-src 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'none'",
      "form-action 'none'",
      "base-uri 'none'",
      "frame-ancestors 'self'",
    ].join("; "),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    // Not launched publicly yet: reachable by link or QR code, but search
    // engines are asked not to list it.
    "X-Robots-Tag": "noindex, nofollow",
    // Always check for the newest published copy (and notice a take-down).
    "Cache-Control": "no-store",
  };
}

function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** `slug` null = the plain /handbook address; "" or anything that isn't a
 * real address simply isn't available. */
export async function handbookResponse(slug: string | null): Promise<Response> {
  const nonce = newNonce();
  const content = await getPublishedHandbook(slug);
  if (!content) return new Response(unavailableDocument(nonce), { status: 404, headers: headers(nonce) });
  return new Response(handbookDocument(content, nonce), { status: 200, headers: headers(nonce) });
}

export function handbookUnavailable(): Response {
  const nonce = newNonce();
  return new Response(unavailableDocument(nonce), { status: 404, headers: headers(nonce) });
}
