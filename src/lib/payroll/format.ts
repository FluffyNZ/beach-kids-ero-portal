// How Smartly leave figures are shown (0113). As printed: two decimal
// places, the unit always named, never recalculated.

const two = (n: number) => n.toLocaleString("en-NZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const fmtWeeks = (n: number | null) => (n === null ? "—" : `${two(n)} ${Math.abs(n) === 1 ? "week" : "weeks"}`);
export const fmtHours = (n: number | null) => (n === null ? "—" : `${two(n)} ${Math.abs(n) === 1 ? "hour" : "hours"}`);
export const fmtDays = (n: number | null) => (n === null ? "—" : `${two(n)} ${Math.abs(n) === 1 ? "day" : "days"}`);

/** "6 Dec 2026" from "2026-12-06". */
export function fmtPayDate(iso: string | null): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** The label every balance carries: which pay period the figures are to. */
export const periodLabel = (periodEnd: string) => `Smartly figures to ${fmtPayDate(periodEnd)}`;
