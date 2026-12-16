// Photos (stage 2): "Moments" on Home — recent uploads grouped into the
// sessions they were uploaded in. Pure and client-safe.
import { nzDate } from "@/lib/photos/rules";

export type MomentRow = {
  id: string;
  uploaded_at: string;
  uploaded_by: string | null;
  upload_batch: string | null;
  taken_at: string;
  activity_title: string | null;
  caption: string | null;
};

export type MomentGroup = {
  key: string;
  uploadedAt: string;
  uploadedBy: string | null;
  activity: string | null;
  caption: string | null;
  /** Photo ids in the order they were taken. */
  photoIds: string[];
  /** The earliest upload time in the group (the cursor for the next page). */
  oldestUpload: string;
};

/** Groups photos (newest upload first) into moments: one upload session
 * each. Photos uploaded before sessions were recorded are grouped by who
 * uploaded them, the NZ day and the activity. */
export function groupMoments(rows: MomentRow[]): MomentGroup[] {
  const byKey = new Map<string, MomentRow[]>();
  const order: string[] = [];
  for (const r of rows) {
    const key = r.upload_batch ? `b:${r.upload_batch}` : `d:${r.uploaded_by ?? "?"}|${nzDate(r.uploaded_at)}|${(r.activity_title ?? "").trim().toLowerCase()}`;
    if (!byKey.has(key)) {
      byKey.set(key, []);
      order.push(key);
    }
    byKey.get(key)!.push(r);
  }
  return order.map((key) => {
    const list = byKey.get(key)!;
    const latest = list.reduce((a, b) => (b.uploaded_at > a.uploaded_at ? b : a));
    const oldest = list.reduce((a, b) => (b.uploaded_at < a.uploaded_at ? b : a));
    return {
      key,
      uploadedAt: latest.uploaded_at,
      uploadedBy: latest.uploaded_by,
      activity: mostCommon(list.map((r) => r.activity_title?.trim() || null)),
      caption: list.map((r) => r.caption?.trim() || null).find(Boolean) ?? null,
      photoIds: list
        .slice()
        .sort((a, b) => (a.taken_at === b.taken_at ? a.id.localeCompare(b.id) : a.taken_at < b.taken_at ? -1 : 1))
        .map((r) => r.id),
      oldestUpload: oldest.uploaded_at,
    };
  });
}

function mostCommon(values: Array<string | null>): string | null {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | null = null;
  for (const [v, n] of Array.from(counts.entries())) if (best === null || n > counts.get(best)!) best = v;
  return best;
}

/** Takes whole moments from one page of rows. When the page was full, the
 * last moment may continue on the next page, so it's left for then (unless
 * it's the only one). */
export function takeMoments(rows: MomentRow[], pageWasFull: boolean, limit: number): { moments: MomentGroup[]; more: boolean } {
  let groups = groupMoments(rows);
  let more = pageWasFull;
  if (pageWasFull && groups.length > 1) groups = groups.slice(0, -1);
  if (groups.length > limit) {
    groups = groups.slice(0, limit);
    more = true;
  }
  return { moments: groups, more };
}

export type MosaicLayout = "one" | "two" | "three" | "four" | "many";

/** How a moment's photos are laid out: one large, two side by side, one
 * large with two stacked, a two-by-two grid, or one large with four small
 * (the last showing +N for the rest). */
export function mosaicLayout(count: number): { layout: MosaicLayout; shown: number; extra: number } {
  if (count <= 1) return { layout: "one", shown: Math.max(0, count), extra: 0 };
  if (count === 2) return { layout: "two", shown: 2, extra: 0 };
  if (count === 3) return { layout: "three", shown: 3, extra: 0 };
  if (count === 4) return { layout: "four", shown: 4, extra: 0 };
  return { layout: "many", shown: 5, extra: count - 5 };
}

const timeFmt = new Intl.DateTimeFormat("en-NZ", { hour: "numeric", minute: "2-digit", timeZone: "Pacific/Auckland" });
const dayFmt = new Intl.DateTimeFormat("en-NZ", { weekday: "short", day: "numeric", month: "short", timeZone: "Pacific/Auckland" });
const yearFmt = new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "Pacific/Auckland" });

/** "Today, 10:42 am", "Yesterday, 3:05 pm", "Mon 14 Dec, 9:10 am". */
export function momentWhen(iso: string, now: Date = new Date()): string {
  const d = nzDate(iso);
  const today = nzDate(now.toISOString());
  const y = new Date(`${today}T00:00:00Z`);
  y.setUTCDate(y.getUTCDate() - 1);
  const yesterday = y.toISOString().slice(0, 10);
  const time = timeFmt.format(new Date(iso)).replace(/\s?([ap])\.?m\.?$/i, (_m, p: string) => ` ${p.toLowerCase()}m`);
  if (d === today) return `Today, ${time}`;
  if (d === yesterday) return `Yesterday, ${time}`;
  if (d.slice(0, 4) !== today.slice(0, 4)) return `${yearFmt.format(new Date(iso))}, ${time}`;
  return `${dayFmt.format(new Date(iso)).replace(",", "")}, ${time}`;
}
