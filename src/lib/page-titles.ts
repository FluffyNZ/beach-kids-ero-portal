// Browser tab titles for record pages with tabs. The tab shown is in
// ?tab=…, so the title names the section — never the child's or staff
// member's name, which would end up in browser history.
// Root layout adds " · Earlydesk".

export const CHILD_TAB_TITLES: Record<string, string> = {
  overview: "Child profile",
  contacts: "Child contacts",
  bookings: "Child bookings",
  health: "Child health",
  permissions: "Child permissions",
  photos: "Child photos",
  invoices: "Fee settings",
  notes: "Child notes",
};

export const STAFF_TAB_TITLES: Record<string, string> = {
  overview: "Staff profile",
  employment: "Staff employment",
  pay: "Staff pay and payroll",
  leave: "Staff leave",
  roster: "Staff roster history",
  qualifications: "Staff qualifications",
  documents: "Staff documents",
  safety: "Staff safety checking",
  growth: "Professional growth",
  notes: "Staff notes",
};

export const TITLE_SUFFIX = " · Earlydesk";

export function tabTitle(map: Record<string, string>, tab: string | undefined, fallbackTab: string): string {
  return map[tab ?? ""] ?? map[fallbackTab];
}
