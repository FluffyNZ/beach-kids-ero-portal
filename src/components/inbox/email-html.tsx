"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { prepareEmailHtml } from "@/lib/inbox/view";

/** An email's HTML in a sandboxed iframe: no scripts can run (no
 * allow-scripts), forms can't submit, links open in a new tab, and remote
 * images stay blocked until "Show images" is chosen — so opening an email
 * doesn't tell the sender it was read. */
export function EmailHtml({ html, remoteImages }: { html: string; remoteImages: boolean }) {
  const [showImages, setShowImages] = useState(false);
  const [height, setHeight] = useState(120);
  const frame = useRef<HTMLIFrameElement>(null);
  // The site's own address, so pictures built into the email can load from
  // Earlydesk's attachment address (and nowhere else on the site).
  const [origin, setOrigin] = useState<string | undefined>(undefined);
  useEffect(() => setOrigin(window.location.origin), []);
  const doc = useMemo(() => prepareEmailHtml(html, { showImages, origin }), [html, showImages, origin]);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    let observer: ResizeObserver | null = null;
    const measure = () => {
      const body = el.contentDocument?.body;
      if (!body) return;
      // The body's own height (not the document's, which is never less than
      // the frame itself and so would only ever grow).
      setHeight(Math.min(Math.max(Math.ceil(body.getBoundingClientRect().height), body.scrollHeight, 40) + 8, 20000));
      if (!observer && typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(measure);
        observer.observe(body);
      }
    };
    el.addEventListener("load", measure);
    measure();
    return () => {
      el.removeEventListener("load", measure);
      observer?.disconnect();
    };
  }, [doc]);

  return (
    <div>
      {remoteImages && !showImages && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-canvas px-3 py-2 text-xs text-charcoal/80">
          <span>Images from the internet are hidden.</span>
          <button type="button" onClick={() => setShowImages(true)} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
            Show images
          </button>
        </div>
      )}
      <iframe
        ref={frame}
        title="Email message"
        srcDoc={doc}
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer"
        className="block w-full border-0 bg-white"
        style={{ height }}
      />
    </div>
  );
}
