"use client";

import { useEffect, useState } from "react";
import { buildPageText, contentsFromHeadings, contentsFromPages, textBoundsOf, type ContentsEntry, type Heading, type PageText, type TextBounds } from "@/lib/policies/reader";
import { STANDARD_FONTS_URL, loadPdfJs, type PdfDocument, type PdfJs, type PdfPageProxy } from "./pdfjs";


export type LoadProblem = "failed" | "expired" | "notfound" | "invalid" | "locked";

export type PageSize = { w: number; h: number };

export type LoadedPdf = {
  pdfjs: PdfJs;
  doc: PdfDocument;
  pageCount: number;
  /** Each page's size in PDF points. Pages not read yet borrow the first page's size. */
  sizes: PageSize[];
  pages: (PdfPageProxy | null)[];
  /** The text of each page as the file holds it, for drawing the selectable layer. */
  textContents: (any | null)[];
  /** The same text joined up for Find in policy. */
  texts: (PageText | null)[];
  /** True once every page's text has been read. */
  textReady: boolean;
  /** False when the whole file has no text at all (a scan). Only meaningful once textReady. */
  hasText: boolean;
  /** Where the words sit across the pages, for the "larger text" size. Null until known, or when there is nothing to gain. */
  textBounds: TextBounds | null;
  contents: ContentsEntry[];
  contentsFrom: "bookmarks" | "headings" | "pages";
};

export type PdfLoad = { status: "loading" } | { status: "problem"; problem: LoadProblem } | ({ status: "ready" } & LoadedPdf);

function sizeOf(page: PdfPageProxy): PageSize {
  const vp = page.getViewport({ scale: 1 });
  return { w: vp.width, h: vp.height };
}

/** How far down the page a point is, 0 (top) to 1 (bottom). */
function topOf(page: PdfPageProxy, x: number, y: number): number {
  const vp = page.getViewport({ scale: 1 });
  const [, vy] = vp.convertToViewportPoint(x, y);
  return Math.min(1, Math.max(0, vy / vp.height));
}

async function headingsFromBookmarks(doc: PdfDocument, getPage: (i: number) => Promise<PdfPageProxy>): Promise<Heading[]> {
  const outline = await doc.getOutline().catch(() => null);
  if (!outline || outline.length === 0) return [];
  const out: Heading[] = [];
  async function walk(items: any[], level: number) {
    for (const it of items) {
      try {
        const dest = typeof it.dest === "string" ? await doc.getDestination(it.dest) : it.dest;
        if (Array.isArray(dest) && dest.length > 0) {
          const ref = dest[0];
          const index = typeof ref === "number" ? ref : await doc.getPageIndex(ref);
          const page = await getPage(index);
          const kind = dest[1]?.name;
          const y = kind === "XYZ" ? dest[3] : kind === "FitH" || kind === "FitBH" ? dest[2] : null;
          out.push({ level, title: String(it.title ?? ""), page: index, top: typeof y === "number" ? topOf(page, 0, y) : 0 });
        }
      } catch {
        // A bookmark that points nowhere is left out.
      }
      if (level < 2 && Array.isArray(it.items) && it.items.length > 0) await walk(it.items, level + 1);
    }
  }
  await walk(outline, 1);
  return out;
}

/** Headings the file itself marks as headings (a "tagged" PDF), with where each sits on its page. */
async function headingsFromTags(page: PdfPageProxy, index: number): Promise<Heading[]> {
  const tree = await page.getStructTree().catch(() => null);
  if (!tree) return [];
  const found: { level: number; ids: string[] }[] = [];
  const collect = (node: any, into: string[]) => {
    if (!node) return;
    if (node.type === "content" && typeof node.id === "string") into.push(node.id);
    for (const c of node.children ?? []) collect(c, into);
  };
  const walk = (node: any) => {
    if (!node) return;
    const m = typeof node.role === "string" ? /^H([1-6])?$/.exec(node.role) : null;
    if (m) {
      const ids: string[] = [];
      collect(node, ids);
      found.push({ level: m[1] ? Number(m[1]) : 1, ids });
      return;
    }
    for (const c of node.children ?? []) walk(c);
  };
  walk(tree);
  if (found.length === 0) return [];
  const marked = await page.getTextContent({ includeMarkedContent: true }).catch(() => null);
  if (!marked) return [];
  const byId = new Map<string, { text: string; top: number | null }>();
  const open: string[] = [];
  for (const it of marked.items as any[]) {
    if (it.str === undefined) {
      if (it.type === "beginMarkedContentProps" || it.type === "beginMarkedContent") open.push(typeof it.id === "string" ? it.id : "");
      else if (it.type === "endMarkedContent") open.pop();
      continue;
    }
    for (const id of open) {
      if (!id) continue;
      const cur = byId.get(id) ?? { text: "", top: null };
      cur.text += it.str + (it.hasEOL ? " " : "");
      if (cur.top === null && it.str.trim()) cur.top = topOf(page, it.transform[4], it.transform[5] + (it.height || 0));
      byId.set(id, cur);
    }
  }
  return found.map((f) => {
    const parts = f.ids.map((id) => byId.get(id)).filter(Boolean) as { text: string; top: number | null }[];
    return { level: f.level, title: parts.map((p) => p.text).join(" "), page: index, top: parts.find((p) => p.top !== null)?.top ?? 0 };
  });
}

/**
 * Loads one version's PDF and reads it for the reader: page sizes, the text
 * of every page (for Find in policy, including pages not on screen) and a
 * contents list from the file's own bookmarks or headings. Changing the
 * address, retrying or leaving the page cancels whatever was in flight and
 * throws the previous document away.
 */
export function usePdf(fileUrl: string | null, attempt: number): PdfLoad {
  const [state, setState] = useState<PdfLoad>({ status: "loading" });

  useEffect(() => {
    if (!fileUrl) return;
    let cancelled = false;
    const live = () => !cancelled;
    const ctrl = new AbortController();
    let task: any = null;
    setState({ status: "loading" });

    (async () => {
      let pdfjs: PdfJs;
      let res: Response;
      try {
        [pdfjs, res] = await Promise.all([loadPdfJs(), fetch(fileUrl, { signal: ctrl.signal, credentials: "same-origin", cache: "no-store" })]);
      } catch {
        if (live()) setState({ status: "problem", problem: "failed" });
        return;
      }
      if (!live()) return;
      const type = (res.headers.get("Content-Type") ?? "").toLowerCase();
      // Signed out: the sign-in page comes back instead of the file.
      if (res.status === 401 || (res.ok && type.startsWith("text/html"))) return setState({ status: "problem", problem: "expired" });
      if (res.status === 404 || res.status === 403) return setState({ status: "problem", problem: "notfound" });
      if (!res.ok) return setState({ status: "problem", problem: "failed" });

      let doc: PdfDocument;
      try {
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (!live()) return;
        task = pdfjs.getDocument({ data: bytes, standardFontDataUrl: STANDARD_FONTS_URL, isEvalSupported: false, enableXfa: false, stopAtErrors: false });
        doc = await task.promise;
      } catch (e: any) {
        if (!live()) return;
        const name = String(e?.name ?? "");
        return setState({ status: "problem", problem: name === "PasswordException" ? "locked" : name === "InvalidPDFException" || name === "MissingPDFException" ? "invalid" : "failed" });
      }
      if (!live()) return;

      const pageCount: number = doc.numPages;
      const pages: (PdfPageProxy | null)[] = Array(pageCount).fill(null);
      const getPage = async (i: number) => (pages[i] ??= await doc.getPage(i + 1));
      let first: PdfPageProxy;
      try {
        first = await getPage(0);
      } catch {
        if (live()) setState({ status: "problem", problem: "invalid" });
        return;
      }
      if (!live()) return;
      const firstSize = sizeOf(first);
      const loaded: LoadedPdf = {
        pdfjs,
        doc,
        pageCount,
        sizes: Array(pageCount).fill(firstSize),
        pages,
        textContents: Array(pageCount).fill(null),
        texts: Array(pageCount).fill(null),
        textReady: false,
        hasText: true,
        textBounds: null,
        contents: contentsFromPages(pageCount),
        contentsFrom: "pages",
      };
      const publish = () => live() && setState({ status: "ready", ...loaded, sizes: loaded.sizes.slice(), pages: loaded.pages.slice(), textContents: loaded.textContents.slice(), texts: loaded.texts.slice() });
      publish();

      // Every page's size and text, a few at a time so the first page shows straight away.
      const spans: { left: number; right: number }[] = [];
      for (let i = 0; i < pageCount; i++) {
        try {
          const page = await getPage(i);
          if (!live()) return;
          loaded.sizes[i] = sizeOf(page);
          const tc = await page.getTextContent();
          if (!live()) return;
          loaded.textContents[i] = tc;
          loaded.texts[i] = buildPageText((tc.items as any[]).filter((it) => it.str !== undefined));
          const vp = page.getViewport({ scale: 1 });
          let left = Infinity;
          let right = -Infinity;
          for (const it of tc.items as any[]) {
            if (it.str === undefined || !it.str.trim() || !(it.width > 0)) continue;
            const [x1] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
            const [x2] = vp.convertToViewportPoint(it.transform[4] + it.width, it.transform[5]);
            left = Math.min(left, x1, x2);
            right = Math.max(right, x1, x2);
          }
          if (right > left) spans.push({ left: left / vp.width, right: right / vp.width });
        } catch {
          loaded.texts[i] = buildPageText([]);
        }
        if (i === 0 || i % 4 === 3) publish();
      }
      loaded.textReady = true;
      loaded.hasText = loaded.texts.some((t) => t && t.text.trim().length > 0);
      // Only when every page is the same width, so one trim suits them all.
      loaded.textBounds = loaded.sizes.every((s) => Math.abs(s.w - loaded.sizes[0].w) < 1) ? textBoundsOf(spans) : null;
      publish();

      // Contents: the file's bookmarks, else its own headings, else its pages.
      try {
        let headings = await headingsFromBookmarks(doc, getPage);
        let from: LoadedPdf["contentsFrom"] = "bookmarks";
        let entries = contentsFromHeadings(headings);
        if (entries.length === 0) {
          headings = [];
          for (let i = 0; i < pageCount; i++) {
            headings.push(...(await headingsFromTags(await getPage(i), i)));
            if (!live()) return;
          }
          entries = contentsFromHeadings(headings);
          from = "headings";
        }
        if (entries.length > 0) {
          loaded.contents = entries;
          loaded.contentsFrom = from;
          publish();
        }
      } catch {
        // The page list stays.
      }
    })();

    return () => {
      cancelled = true;
      ctrl.abort();
      try {
        task?.destroy();
      } catch {
        // already gone
      }
    };
  }, [fileUrl, attempt]);

  return state;
}
