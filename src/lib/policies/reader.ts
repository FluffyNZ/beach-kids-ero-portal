import type { PolicyRow, PolicyVersionView } from "./status";

// The policy reader (p214): which version a person is reading, how it is
// labelled, and the text search. Everything here is plain calculation, so
// the same rules run on the server (choosing the version) and in the
// browser (searching it). Nothing here approves, reviews or changes a policy.

export type ReaderTab = "read" | "review" | "details";

export const READER_TABS: { key: ReaderTab; label: string }[] = [
  { key: "read", label: "Read policy" },
  { key: "review", label: "Review & history" },
  { key: "details", label: "Details" },
];

export function isReaderTab(v: string | null | undefined): v is ReaderTab {
  return v === "read" || v === "review" || v === "details";
}

export type VersionRole = "approved" | "draft_pending" | "replaced" | "draft_old";

export type SelectedVersion = {
  version: PolicyVersionView;
  role: VersionRole;
  /** True when this is what the page opens on with no version asked for. */
  isDefault: boolean;
};

export function roleOf(policy: Pick<PolicyRow, "approved" | "pendingDraft">, v: PolicyVersionView): VersionRole {
  if (policy.approved?.id === v.id) return "approved";
  if (policy.pendingDraft?.id === v.id) return "draft_pending";
  return v.status === "approved" ? "replaced" : "draft_old";
}

/**
 * The version to show. With nothing asked for: the approved copy, or, when
 * nothing is approved yet, the draft awaiting approval. A version asked for
 * by id is used only when it belongs to this policy; anything else falls
 * back to the default, so a hand-made link can never reach another policy's
 * file through this page.
 */
export function chooseVersion(policy: Pick<PolicyRow, "approved" | "pendingDraft">, versions: PolicyVersionView[], requestedId?: string | null): SelectedVersion | null {
  const fallback = policy.approved ?? policy.pendingDraft ?? null;
  const asked = requestedId ? versions.find((v) => v.id === requestedId) ?? null : null;
  const version = asked ?? fallback;
  if (!version) return null;
  return { version, role: roleOf(policy, version), isDefault: version.id === fallback?.id };
}

export function versionTag(sel: Pick<SelectedVersion, "version" | "role">): { label: string; tone: "approved" | "draft" | "old" } {
  const n = sel.version.versionNumber;
  switch (sel.role) {
    case "approved":
      return { label: `Approved · Version ${n}`, tone: "approved" };
    case "draft_pending":
      return { label: `Draft · Version ${n}`, tone: "draft" };
    case "replaced":
      return { label: `Replaced · Version ${n}`, tone: "old" };
    case "draft_old":
      return { label: `Old draft · Version ${n}`, tone: "old" };
  }
}

/** The short line beside the tag: what this copy is, in plain words. */
export function versionNotice(sel: Pick<SelectedVersion, "role">, policy: Pick<PolicyRow, "approved">): string {
  switch (sel.role) {
    case "approved":
      return "";
    case "draft_pending":
      return policy.approved ? "Awaiting approval. Not the copy staff use" : "Awaiting approval";
    case "replaced":
      return "Older copy, no longer in use";
    case "draft_old":
      return "Never approved";
  }
}

export type FileKind = "pdf" | "image" | "other";

export function fileKindOf(v: Pick<PolicyVersionView, "originalFilename"> & { mimeType?: string | null }): FileKind {
  const mime = (v.mimeType ?? "").toLowerCase();
  const ext = (v.originalFilename.match(/\.([a-z0-9]+)$/i)?.[1] ?? "").toLowerCase();
  if (mime === "application/pdf" || (!mime && ext === "pdf")) return "pdf";
  if (mime === "image/png" || mime === "image/jpeg" || mime === "image/jpg" || (!mime && ["png", "jpg", "jpeg"].includes(ext))) return "image";
  return "other";
}

/** Where the browser asks for a version's file. The server checks the login, the policy and the version every time. */
export function policyFileHref(policyId: string, versionId: string, download = false): string {
  return `/policies/${policyId}/file/${versionId}${download ? "?download=1" : ""}`;
}

/** The policy page for one version and tab, keeping the way back to the register. */
export function policyHref(policyId: string, opts: { versionId?: string | null; tab?: ReaderTab; back?: string | null } = {}): string {
  const p = new URLSearchParams();
  if (opts.versionId) p.set("v", opts.versionId);
  if (opts.tab && opts.tab !== "read") p.set("tab", opts.tab);
  if (opts.back) p.set("back", opts.back);
  const q = p.toString();
  return `/policies/${policyId}${q ? `?${q}` : ""}`;
}

// ---------------------------------------------------------------------------
// Find in policy
// ---------------------------------------------------------------------------
// Matching ignores case, macrons and other accents, the style of quote marks
// and how the words were spaced or broken across lines in the file. The text
// on screen is never changed: a match is a range of the original characters.

const QUOTES: Record<string, string> = { "‘": "'", "’": "'", "‚": "'", "“": '"', "”": '"', "„": '"', "–": "-", "—": "-", "‐": "-", "‑": "-" };

function foldChar(ch: string): string {
  const q = QUOTES[ch];
  if (q) return q;
  return ch.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export type Folded = { text: string; /** For each folded character, the index of the original character it came from. */ map: number[] };

export function foldText(original: string): Folded {
  let text = "";
  const map: number[] = [];
  let lastSpace = true; // leading whitespace is dropped
  for (let i = 0; i < original.length; ) {
    const cp = original.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    if (/\s/.test(ch) || ch === "\u00a0") {
      if (!lastSpace) {
        text += " ";
        map.push(i);
        lastSpace = true;
      }
    } else {
      const f = foldChar(ch);
      for (const c of f) {
        text += c;
        map.push(i);
      }
      if (f) lastSpace = false;
    }
    i += ch.length;
  }
  return { text, map };
}

export function foldQuery(q: string): string {
  return foldText(q).text.trim();
}

export type TextRange = { start: number; end: number };

/** Every place `query` appears in `original`, as ranges of the original text. Matches don't overlap. */
export function findInText(original: string, query: string, folded?: Folded): TextRange[] {
  const q = foldQuery(query);
  if (!q) return [];
  const f = folded ?? foldText(original);
  const out: TextRange[] = [];
  let from = 0;
  for (;;) {
    const at = f.text.indexOf(q, from);
    if (at === -1) break;
    const last = at + q.length - 1;
    const startOrig = f.map[at];
    const lastOrig = f.map[last];
    const lastLen = String.fromCodePoint(original.codePointAt(lastOrig)!).length;
    out.push({ start: startOrig, end: lastOrig + lastLen });
    from = at + q.length;
  }
  return out;
}

/** A page's text as the reader holds it: the pieces the file is made of, and where each starts in the joined text. */
export type PageText = { text: string; starts: number[]; lengths: number[]; folded: Folded };

/** Joins a page's pieces of text. A piece that ends a line is followed by a space so words on two lines don't run together. */
export function buildPageText(items: { str: string; hasEOL?: boolean }[]): PageText {
  let text = "";
  const starts: number[] = [];
  const lengths: number[] = [];
  for (const it of items) {
    starts.push(text.length);
    lengths.push(it.str.length);
    text += it.str;
    if (it.hasEOL) text += " ";
  }
  return { text, starts, lengths, folded: foldText(text) };
}

export type Match = { page: number; start: number; end: number };

export function findMatches(pages: (PageText | null)[], query: string): Match[] {
  const out: Match[] = [];
  pages.forEach((p, page) => {
    if (!p) return;
    for (const r of findInText(p.text, query, p.folded)) out.push({ page, start: r.start, end: r.end });
  });
  return out;
}

/** Splits a match into the pieces of text it covers: for each piece, the part of it to highlight. */
export function matchPieces(p: PageText, m: TextRange): { item: number; from: number; to: number }[] {
  const out: { item: number; from: number; to: number }[] = [];
  for (let i = 0; i < p.starts.length; i++) {
    const s = p.starts[i];
    const e = s + p.lengths[i];
    if (e <= m.start) continue;
    if (s >= m.end) break;
    const from = Math.max(m.start, s) - s;
    const to = Math.min(m.end, e) - s;
    if (to > from) out.push({ item: i, from, to });
  }
  return out;
}

// ---------------------------------------------------------------------------
// In this policy (contents)
// ---------------------------------------------------------------------------

export type ContentsEntry = { title: string; page: number; /** Distance down the page, 0 (top) to 1 (bottom). */ top: number; level: number };

export type Heading = { level: number; title: string; page: number; top: number };

/**
 * Chooses the contents list from the file's own headings. The highest level
 * of heading that appears at least twice is the list; when that gives fewer
 * than three entries, the level beneath is shown too. With no usable
 * headings the answer is empty and the reader lists pages instead.
 */
export function contentsFromHeadings(headings: Heading[]): ContentsEntry[] {
  const clean = headings
    .map((h) => ({ ...h, title: h.title.replace(/\s+/g, " ").trim() }))
    .filter((h) => h.title.length > 0 && h.title.length <= 140 && /[\p{L}\p{N}]/u.test(h.title));
  if (clean.length < 2) return [];
  const levels = [...new Set(clean.map((h) => h.level))].sort((a, b) => a - b);
  const counts = new Map(levels.map((l) => [l, clean.filter((h) => h.level === l).length] as [number, number]));
  const primary = levels.find((l) => (counts.get(l) ?? 0) >= 2);
  if (primary === undefined) return [];
  const next = levels.find((l) => l > primary);
  const keep = new Set<number>([primary]);
  if ((counts.get(primary) ?? 0) < 3 && next !== undefined) keep.add(next);
  return clean
    .filter((h) => keep.has(h.level))
    .sort((a, b) => a.page - b.page || a.top - b.top)
    .map((h) => ({ title: h.title, page: h.page, top: h.top, level: h.level === primary ? 0 : 1 }));
}

export function contentsFromPages(pageCount: number): ContentsEntry[] {
  return Array.from({ length: pageCount }, (_, i) => ({ title: `Page ${i + 1}`, page: i, top: 0, level: 0 }));
}

/** The entry being read: the last one that starts at or above the reading line. */
export function activeEntry(entries: ContentsEntry[], page: number, top: number): number {
  let active = -1;
  entries.forEach((e, i) => {
    if (e.page < page || (e.page === page && e.top <= top + 0.0001)) active = i;
  });
  return active === -1 && entries.length > 0 ? 0 : active;
}

/** Only ordinary web, email and phone links from a file are made clickable. */
export function safeExternalHref(url: string | null | undefined): string | null {
  if (!url) return null;
  const t = url.trim();
  if (/^(https?:\/\/|mailto:|tel:)/i.test(t) && !/[\u0000-\u001f\s]/.test(t)) return t;
  return null;
}

/** "fit" shows the whole page across; "text" trims the page's empty margins so the words are as large as the screen allows; a number enlarges the whole page. */
export type ReaderZoom = "fit" | "text" | number;

export const ZOOM_STEPS: ReaderZoom[] = ["fit", "text", 1.25, 1.5, 2, 3];

export function zoomLabel(z: ReaderZoom): string {
  return z === "fit" ? "Whole page width" : z === "text" ? "Larger text (trim margins)" : `${Math.round(z * 100)}%`;
}

/** Where the words sit across the page, as fractions of its width. */
export type TextBounds = { left: number; right: number };

/** How much wider than the screen the page is drawn for a size setting. */
export function zoomFactor(z: ReaderZoom, bounds: TextBounds | null): number {
  if (z === "fit") return 1;
  if (z === "text") return bounds ? 1 / (bounds.right - bounds.left) : 1;
  return z;
}

/** The union of where text sits on every page, padded a little. Null when trimming would gain nothing or would be unsafe. */
export function textBoundsOf(spans: { left: number; right: number }[]): TextBounds | null {
  if (spans.length === 0) return null;
  const left = Math.max(0, Math.min(...spans.map((s) => s.left)) - 0.02);
  const right = Math.min(1, Math.max(...spans.map((s) => s.right)) + 0.02);
  const width = right - left;
  if (!(width > 0.45) || width > 0.94) return null;
  return { left, right };
}
