// The staff profile's navigation (redesign stage 1). Every existing ?tab=
// value still opens the same content: the tabs are now grouped into six
// sections, and a section with more than one part shows them as a switch.

export type ProfileLeaf = "overview" | "roster" | "leave" | "documents" | "qualifications" | "employment" | "pay" | "growth" | "notes";
export type ProfileGroupKey = "overview" | "schedule" | "documents" | "qualifications" | "employment" | "more";

export type ProfileGroup = { key: ProfileGroupKey; label: string; leaves: { key: ProfileLeaf; label: string }[] };

export const PROFILE_GROUPS: ProfileGroup[] = [
  { key: "overview", label: "Overview", leaves: [{ key: "overview", label: "Overview" }] },
  { key: "schedule", label: "Schedule & availability", leaves: [{ key: "roster", label: "Roster & availability" }, { key: "leave", label: "Leave" }] },
  { key: "documents", label: "Documents", leaves: [{ key: "documents", label: "Documents" }] },
  { key: "qualifications", label: "Qualifications", leaves: [{ key: "qualifications", label: "Qualifications" }] },
  { key: "employment", label: "Employment", leaves: [{ key: "employment", label: "Employment details" }, { key: "pay", label: "Pay & payroll" }] },
  { key: "more", label: "More", leaves: [{ key: "growth", label: "Professional growth" }, { key: "notes", label: "Notes" }] },
];

/** Older and friendlier ?tab= values that land on a part of a section. */
export const TAB_ALIASES: Record<string, ProfileLeaf> = { schedule: "roster", availability: "roster", more: "growth", payroll: "pay", contact: "employment" };

/** The groups this login can see, keeping only the parts it has (e.g. no Leave without access). */
export function visibleGroups(available: ProfileLeaf[]): ProfileGroup[] {
  return PROFILE_GROUPS.map((g) => ({ ...g, leaves: g.leaves.filter((l) => available.includes(l.key)) })).filter((g) => g.leaves.length > 0);
}

export function groupOf(leaf: string, groups: ProfileGroup[] = PROFILE_GROUPS): ProfileGroup | undefined {
  return groups.find((g) => g.leaves.some((l) => l.key === leaf));
}

/** Which part to open for a ?tab= value (an alias, a part, or the first part). */
export function resolveLeaf(tab: string | undefined, available: ProfileLeaf[]): ProfileLeaf {
  const t = (tab && TAB_ALIASES[tab]) || tab;
  return (available as string[]).includes(t ?? "") ? (t as ProfileLeaf) : available[0];
}
