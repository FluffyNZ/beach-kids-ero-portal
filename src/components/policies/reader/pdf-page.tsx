"use client";

import { memo, useEffect, useRef, useState } from "react";
import { safeExternalHref } from "@/lib/policies/reader";
import type { PdfJs, PdfPageProxy } from "./pdfjs";
import type { PageSize } from "./use-pdf";


export type PageMark = { item: number; from: number; to: number; selected: boolean };

type LinkBox = { key: string; left: number; top: number; width: number; height: number; href: string | null; dest: any };

/** The most pixels one page is drawn with, so a zoomed page on a phone can't run the browser out of memory. */
const MAX_CANVAS_PIXELS = 5_000_000;

/**
 * One page of the PDF: the drawn page, its real text laid invisibly on top
 * (so it can be selected, copied and searched) and its links. It is only
 * drawn while it is on or near the screen.
 */
export const PdfPage = memo(function PdfPage({
  pdfjs,
  page,
  index,
  pageCount,
  size,
  cssWidth,
  draw,
  textContent,
  marks,
  onInternalLink,
}: {
  pdfjs: PdfJs;
  page: PdfPageProxy | null;
  index: number;
  pageCount: number;
  size: PageSize;
  cssWidth: number;
  draw: boolean;
  textContent: any | null;
  marks: PageMark[];
  onInternalLink: (dest: any) => void;
}) {
  const canvasHost = useRef<HTMLDivElement>(null);
  const textHost = useRef<HTMLDivElement>(null);
  const layer = useRef<{ divs: HTMLElement[]; strs: string[]; marked: Set<number> } | null>(null);
  const marksRef = useRef(marks);
  marksRef.current = marks;
  const textRef = useRef(textContent);
  textRef.current = textContent;
  const [links, setLinks] = useState<LinkBox[]>([]);
  const [failed, setFailed] = useState(false);
  const cssHeight = (cssWidth * size.h) / size.w;
  const scale = cssWidth / size.w;

  function applyMarks() {
    const l = layer.current;
    if (!l) return;
    for (const i of l.marked) if (l.divs[i]) l.divs[i].textContent = l.strs[i];
    l.marked = new Set();
    const byItem = new Map<number, PageMark[]>();
    for (const m of marksRef.current) byItem.set(m.item, [...(byItem.get(m.item) ?? []), m]);
    byItem.forEach((list, item) => {
      const div = l.divs[item];
      const str = l.strs[item];
      if (!div || str === undefined) return;
      list.sort((a, b) => a.from - b.from);
      div.textContent = "";
      let at = 0;
      for (const m of list) {
        if (m.from > at) div.append(document.createTextNode(str.slice(at, m.from)));
        const mark = document.createElement("mark");
        mark.className = m.selected ? "pr-hit pr-hit-on" : "pr-hit";
        mark.textContent = str.slice(m.from, m.to);
        div.append(mark);
        at = m.to;
      }
      if (at < str.length) div.append(document.createTextNode(str.slice(at)));
      l.marked.add(item);
    });
  }

  // Draw the page, then lay its text and links over it.
  useEffect(() => {
    const cHost = canvasHost.current;
    const tHost = textHost.current;
    if (!cHost || !tHost) return;
    if (!draw || !page || cssWidth < 40) return;
    let cancelled = false;
    let renderTask: any = null;
    let textLayer: any = null;
    setFailed(false);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const fit = Math.sqrt(MAX_CANVAS_PIXELS / (cssWidth * cssHeight));
    const out = Math.max(0.5, Math.min(dpr, fit));
    const viewport = page.getViewport({ scale: scale * out });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    canvas.style.cssText = "display:block;width:100%;height:100%";
    canvas.setAttribute("aria-hidden", "true");
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) {
      setFailed(true);
      return;
    }
    renderTask = page.render({ canvasContext: ctx, viewport });
    renderTask.promise
      .then(() => {
        if (cancelled) return;
        cHost.replaceChildren(canvas);
      })
      .catch((e: any) => {
        if (!cancelled && e?.name !== "RenderingCancelledException") setFailed(true);
      });

    (async () => {
      try {
        const tc = textRef.current ?? (await page.getTextContent());
        if (cancelled) return;
        const holder = document.createElement("div");
        holder.className = "textLayer";
        textLayer = new pdfjs.TextLayer({ textContentSource: tc, container: holder, viewport: page.getViewport({ scale }) });
        await textLayer.render();
        if (cancelled) return;
        tHost.replaceChildren(holder);
        layer.current = { divs: textLayer.textDivs as HTMLElement[], strs: (textLayer.textContentItemsStr as string[]).slice(), marked: new Set() };
        applyMarks();
      } catch {
        // The drawn page still shows; only selecting and highlighting are missing.
      }
    })();

    (async () => {
      try {
        const annots: any[] = await page.getAnnotations({ intent: "display" });
        if (cancelled) return;
        const vp = page.getViewport({ scale: 1 });
        const boxes: LinkBox[] = [];
        annots.forEach((a, i) => {
          if (a.subtype !== "Link" || !Array.isArray(a.rect)) return;
          const href = safeExternalHref(a.url ?? a.unsafeUrl);
          if (!href && !a.dest) return;
          const [x1, y1, x2, y2] = vp.convertToViewportRectangle(a.rect);
          const left = Math.min(x1, x2);
          const top = Math.min(y1, y2);
          boxes.push({ key: `${i}`, left: (left / vp.width) * 100, top: (top / vp.height) * 100, width: (Math.abs(x2 - x1) / vp.width) * 100, height: (Math.abs(y2 - y1) / vp.height) * 100, href, dest: href ? null : a.dest });
        });
        setLinks(boxes);
      } catch {
        setLinks([]);
      }
    })();

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // finished already
      }
      try {
        textLayer?.cancel();
      } catch {
        // finished already
      }
      // Give the memory back straight away: phones keep very few large canvases.
      canvas.width = 0;
      canvas.height = 0;
      cHost.replaceChildren();
      tHost.replaceChildren();
      layer.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, draw, cssWidth, cssHeight, pdfjs]);

  useEffect(() => {
    applyMarks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marks]);

  return (
    <div
      data-pr-page={index}
      role="group"
      aria-label={`Page ${index + 1} of ${pageCount}`}
      className="pr-page relative mx-auto bg-white"
      style={{ width: cssWidth, height: cssHeight, ["--scale-factor" as any]: scale }}
    >
      <div ref={canvasHost} className="absolute inset-0" />
      <div ref={textHost} className="absolute inset-0" />
      {draw &&
        links.map((l) =>
          l.href ? (
            <a key={l.key} href={l.href} target="_blank" rel="noopener noreferrer nofollow" className="pr-link absolute z-[2]" style={{ left: `${l.left}%`, top: `${l.top}%`, width: `${l.width}%`, height: `${l.height}%` }} aria-label={`Link: ${l.href}`} />
          ) : (
            <button key={l.key} type="button" className="pr-link absolute z-[2]" style={{ left: `${l.left}%`, top: `${l.top}%`, width: `${l.width}%`, height: `${l.height}%` }} aria-label="Go to the linked place in this document" onClick={() => onInternalLink(l.dest)} />
          )
        )}
      {failed && <p className="absolute inset-x-0 top-10 px-6 text-center text-sm text-charcoal/70">This page couldn’t be drawn. Open the original PDF to read it.</p>}
    </div>
  );
});
