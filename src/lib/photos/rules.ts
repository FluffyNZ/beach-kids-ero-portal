// Photos (0123): rules shared by the gallery, the uploader and the server.
// Pure and client-safe.

export const PHOTO_BUCKET = "centre-photos";
/** Longest side of each stored version (px). */
export const PHOTO_SIZES = { original: 4096, display: 1600, thumb: 480 } as const;
/** The biggest file we'll try to read (a 48 MP phone photo is ~25 MB). */
export const PHOTO_MAX_SOURCE_BYTES = 60 * 1024 * 1024;
export const PHOTO_PAGE_SIZE = 60;
/** Archived photos are kept this long before they can be deleted for good. */
export const RECENTLY_DELETED_DAYS = 30;
/** Signed links last this long (seconds). */
export const SIGNED_URL_SECONDS = 60 * 60;

export const PHOTO_VIEWS = ["feed", "all", "albums", "rooms", "children", "untagged", "deleted"] as const;
export type PhotoView = (typeof PHOTO_VIEWS)[number];
export const PHOTO_VIEW_LABEL: Record<PhotoView, string> = {
  feed: "Feed",
  all: "Grid",
  albums: "Albums",
  rooms: "By room",
  children: "By child",
  untagged: "Untagged",
  deleted: "Recently deleted",
};

/** Room filter value for photos marked Centre-wide. */
export const CENTRE_WIDE = "centre";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown): s is string => typeof s === "string" && UUID.test(s);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (s: unknown): s is string => typeof s === "string" && DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

export type PhotoFilters = {
  view: PhotoView;
  child: string | null;
  room: string | null; // a room id, or CENTRE_WIDE
  from: string | null;
  to: string | null;
  uploader: string | null;
  album: string | null;
};

export function parseFilters(sp: Record<string, string | undefined>): PhotoFilters {
  const view = (PHOTO_VIEWS as readonly string[]).includes(sp.view ?? "") ? (sp.view as PhotoView) : "all";
  return {
    view,
    child: isUuid(sp.child) ? sp.child : null,
    room: sp.room === CENTRE_WIDE ? CENTRE_WIDE : isUuid(sp.room) ? sp.room : null,
    from: isDate(sp.from) ? sp.from : null,
    to: isDate(sp.to) ? sp.to : null,
    uploader: isUuid(sp.by) ? sp.by : null,
    album: isUuid(sp.album) ? sp.album : null,
  };
}

export function filtersQuery(f: Partial<PhotoFilters>, extra: Record<string, string | null | undefined> = {}): string {
  const p = new URLSearchParams();
  if (f.view && f.view !== "all") p.set("view", f.view);
  if (f.child) p.set("child", f.child);
  if (f.room) p.set("room", f.room);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (f.uploader) p.set("by", f.uploader);
  if (f.album) p.set("album", f.album);
  for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** Storage paths for a photo: photos/<yyyy>/<mm>/<id>/… The display and
 * thumbnail are WebP where the browser can make it, else JPEG. */
export function photoPaths(id: string, takenOn: string, ext: "webp" | "jpg" = "webp") {
  const [y, m] = takenOn.split("-");
  const base = `photos/${y}/${m}/${id}`;
  return { original: `${base}/original.jpg`, display: `${base}/display.${ext}`, thumb: `${base}/thumb.${ext}`, base };
}

/** Paths the server accepts for a photo id: one folder, our file names only. */
export function pathsMatch(id: string, p: { original: string; display: string; thumb: string }): boolean {
  const m = new RegExp(`^(photos/\\d{4}/\\d{2}/${id})/original\\.jpg$`).exec(p.original);
  if (!m) return false;
  return new RegExp(`^${m[1]}/display\\.(webp|jpg)$`).test(p.display) && new RegExp(`^${m[1]}/thumb\\.(webp|jpg)$`).test(p.thumb);
}

// ---- Dates -------------------------------------------------------------------

/** The date in New Zealand for an instant ("2027-03-01"). */
export function nzDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

/** "Monday 1 March" (adds the year when it isn't this year). */
export function dayHeading(date: string, today: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (date === today) return "Today";
  const y = new Date(`${today}T00:00:00Z`);
  y.setUTCDate(y.getUTCDate() - 1);
  if (date === y.toISOString().slice(0, 10)) return "Yesterday";
  const opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" };
  if (date.slice(0, 4) !== today.slice(0, 4)) opts.year = "numeric";
  return new Intl.DateTimeFormat("en-NZ", opts).format(d);
}

/** Photos grouped by the day they were taken, newest first, keeping order. */
export function groupByDay<T extends { taken_on: string }>(photos: T[]): Array<{ date: string; photos: T[] }> {
  const out: Array<{ date: string; photos: T[] }> = [];
  for (const p of photos) {
    const last = out[out.length - 1];
    if (last && last.date === p.taken_on) last.photos.push(p);
    else out.push({ date: p.taken_on, photos: [p] });
  }
  return out;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

// ---- Permissions ----------------------------------------------------------------

export type InternalPermission = "unknown" | "granted" | "refused";
export type ChildPermission = { childId: string; name: string; internal: InternalPermission; marketing: boolean | null };

/** What a photo's tagged children allow. Untagged is never treated as safe
 * to share: nobody has checked who's in it. Internal storage permission and
 * marketing consent are separate. */
export function sharingStatus(input: { noChildren: boolean; children: ChildPermission[] }): {
  storage: "ok" | "check" | "refused";
  marketing: "ok" | "not_cleared";
  lines: string[];
} {
  const lines: string[] = [];
  if (!input.children.length) {
    lines.push(input.noChildren ? "Marked as having no children in it. Check it before sharing outside the centre." : "No children tagged yet, so who's in it hasn't been checked.");
    return { storage: "check", marketing: "not_cleared", lines };
  }
  const refused = input.children.filter((c) => c.internal === "refused");
  const unknown = input.children.filter((c) => c.internal === "unknown");
  if (refused.length) lines.push(`${refused.map((c) => c.name).join(", ")}: family hasn't agreed to photos being kept.`);
  if (unknown.length) lines.push(`${unknown.map((c) => c.name).join(", ")}: permission to keep photos not recorded.`);
  const noMarketing = input.children.filter((c) => c.marketing !== true);
  if (noMarketing.length) lines.push(`Not cleared for marketing or sharing: ${noMarketing.map((c) => `${c.name} (${c.marketing === false ? "no consent" : "consent not recorded"})`).join(", ")}.`);
  return {
    storage: refused.length ? "refused" : unknown.length ? "check" : "ok",
    marketing: noMarketing.length ? "not_cleared" : "ok",
    lines: lines.length ? lines : ["Every child tagged has photo permission and marketing consent recorded. Check nobody untagged is in it before sharing."],
  };
}
