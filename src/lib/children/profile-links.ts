// One place that builds links into a child's profile, so the week being
// looked at, the tab, and the exact editor to open always travel together.
// Nothing about the child (name, health, money) is ever put in the address.

export type ChildTab = "overview" | "bookings" | "fees" | "whanau" | "health" | "more";
export type ChildEdit = "days" | "absence" | "agreement" | "ece" | "winz" | "waive" | "family";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Only an address inside Earlydesk is ever used as a way back. */
export function safeReturn(value: string | null | undefined): string | null {
  if (!value || typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.length > 400) return null;
  return value;
}

export function childHref(
  childId: string,
  o: { tab?: ChildTab; week?: string | null; edit?: ChildEdit | null; anchor?: string | null; back?: string | null; day?: string | null } = {}
): string {
  const q = new URLSearchParams();
  if (o.tab && o.tab !== "overview") q.set("tab", o.tab);
  if (o.week && DATE.test(o.week)) q.set("feeWeek", o.week);
  if (o.edit) q.set("edit", o.edit);
  if (o.day && DATE.test(o.day)) q.set("day", o.day);
  const back = safeReturn(o.back);
  if (back) q.set("back", back);
  const s = q.toString();
  return `/children/${childId}${s ? `?${s}` : ""}${o.anchor ? `#${o.anchor}` : ""}`;
}

/** Where "Back to …" goes, and what to call it. */
export function returnLabel(back: string): string {
  if (back.startsWith("/finances/fees/review")) return "Back to the review";
  if (back.startsWith("/finances/fees")) return "Back to Weekly fees";
  if (back.startsWith("/finances/clients")) return "Back to the family account";
  if (back.startsWith("/finances/invoices")) return "Back to Invoices";
  if (back.startsWith("/children/hours")) return "Back to Attendance";
  if (back.startsWith("/children")) return "Back to Children";
  return "Back";
}
