// Small date and time formats shared by the child profile's server cards and
// its client drawers (p213). NZ service weeks run Monday to Friday.
import { addDays } from "@/lib/utils";

const DM = new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", timeZone: "UTC" });
const at = (d: string) => new Date(`${d}T00:00:00Z`);

/** "11–15 Jan 2027", or "28 Dec – 1 Jan 2027" across a month end. */
export function weekLabel(w: string): string {
  const a = at(w);
  const b = at(addDays(w, 4));
  return a.getUTCMonth() === b.getUTCMonth() ? `${a.getUTCDate()}–${DM.format(b)} ${b.getUTCFullYear()}` : `${DM.format(a)} – ${DM.format(b)} ${b.getUTCFullYear()}`;
}

/** "8.30 am" */
export function clock(t: string | null | undefined): string {
  if (!t) return "";
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}.${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/** "Monday 18 January 2027" */
export function longDate(d: string): string {
  return new Intl.DateTimeFormat("en-NZ", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(at(d)).replace(/,/g, "");
}
