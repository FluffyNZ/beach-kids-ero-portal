import type { MarketingPlatform } from "@/lib/types";

// Readable NZ dates and Pacific/Auckland times for Marketing — "Fri 21 Nov,
// 9:00am" — shared by server and client components.

const TZ = "Pacific/Auckland";

function parts(d: Date, opts: Intl.DateTimeFormatOptions) {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-NZ", { timeZone: TZ, ...opts }).formatToParts(d)) out[p.type] = p.value;
  return out;
}

function currentNzYear() {
  return parts(new Date(), { year: "numeric" }).year;
}

/** "9:00am" */
export function nzTime(iso: string): string {
  const p = parts(new Date(iso), { hour: "numeric", minute: "2-digit", hour12: true });
  return `${p.hour}:${p.minute}${(p.dayPeriod ?? "").toLowerCase().replace(/\./g, "")}`;
}

/** "Fri 21 Nov" (adds the year when it isn't this year) for a YYYY-MM-DD NZ date. */
export function nzDay(date: string, opts: { weekday?: boolean } = {}): string {
  const d = new Date(`${date}T12:00:00Z`);
  const p = new Intl.DateTimeFormat("en-NZ", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" }).formatToParts(d);
  const m: Record<string, string> = {};
  for (const x of p) m[x.type] = x.value;
  const base = `${opts.weekday === false ? "" : `${m.weekday} `}${m.day} ${m.month}`;
  return m.year === currentNzYear() ? base : `${base} ${m.year}`;
}

/** The NZ calendar date (YYYY-MM-DD) of an instant. */
export function nzDateOfInstant(iso: string): string {
  const p = parts(new Date(iso), { year: "numeric", month: "2-digit", day: "2-digit" });
  return `${p.year}-${p.month}-${p.day}`;
}

/** "Fri 21 Nov, 9:00am" */
export function nzDayTime(iso: string): string {
  return `${nzDay(nzDateOfInstant(iso))}, ${nzTime(iso)}`;
}

/** "Fri 21 Nov, 9:00–10:00am" for a publishing window. */
export function nzWindow(startIso: string, endIso: string): string {
  const a = nzTime(startIso);
  const b = nzTime(endIso);
  const sameHalf = a.slice(-2) === b.slice(-2);
  return `${nzDay(nzDateOfInstant(startIso))}, ${sameHalf ? a.slice(0, -2) : a}–${b}`;
}

export const PLATFORM_LABEL: Record<MarketingPlatform, string> = { facebook: "Facebook", instagram: "Instagram" };

export function platformsLabel(platforms: MarketingPlatform[]): string {
  const sorted = (["facebook", "instagram"] as const).filter((p) => platforms.includes(p));
  if (sorted.length === 0) return "No accounts chosen";
  return sorted.map((p) => PLATFORM_LABEL[p]).join(" and ");
}

/** First `max` characters of a caption on one line, cut at a word. */
export function excerpt(text: string, max = 110): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > max * 0.6 ? lastSpace : max).trimEnd()}…`;
}

export function fileSizeLabel(bytes: number | null): string | null {
  if (bytes === null) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
