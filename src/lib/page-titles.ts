// Browser tab titles for record pages with tabs. The tab shown is in
// ?tab=…, so the title names the section — never the child's or staff
// member's name, which would end up in browser history.
// Root layout adds " · Earlydesk".

export const CHILD_TAB_TITLES: Record<string, string> = {
  overview: "Child profile",
  bookings: "Child bookings",
  fees: "Child fees",
  whanau: "Child whānau",
  health: "Child health and permissions",
  more: "Child notes and more",
  // Older links still open the right place (see CHILD_TAB_ALIASES).
  contacts: "Child whānau",
  permissions: "Child health and permissions",
  photos: "Child notes and more",
  invoices: "Child fees",
  notes: "Child notes and more",
};

/** Tab names used before the profile was reorganised (p213), and where each one lands now. */
export const CHILD_TAB_ALIASES: Record<string, string> = { contacts: "whanau", permissions: "health", invoices: "fees", notes: "more", photos: "more" };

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
