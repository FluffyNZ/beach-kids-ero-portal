// Photos (stage 2): what each child's family has agreed to, for each way a
// photo might be used, and what that means for a photo with several
// children in it. Pure and client-safe.
//
// The sources are the centre's existing records, never a copy:
//   - Internal records: child_photo_permissions (0123), "keeping photos of
//     this child at the centre".
//   - Newsletters, centre notices, Facebook, programme planning, study:
//     the child's Permissions (0084), the latest decision for that purpose.
//   - Marketing: children.marketing_photo_consent.
//   - Learning stories and Instagram have no permission recorded anywhere
//     yet, so they show as "Not set up" and are never treated as approved.
//
// Rules: only a recorded Yes counts. Missing is "Not recorded", never
// approval. A withdrawn Yes is a No. A photo is only approved for a use
// when EVERY child tagged in it is approved; any No makes it a No. A photo
// nobody has tagged hasn't been checked, so it's never approved.

export type UseState = "approved" | "declined" | "not_recorded" | "not_set_up";
export type PhotoUseKey = "internal" | "learning_stories" | "newsletter" | "notices" | "facebook" | "instagram" | "marketing" | "planning" | "study";

type Source = { kind: "internal" } | { kind: "purpose"; purpose: string } | { kind: "marketing" } | { kind: "none" };

export const PHOTO_USES: Array<{ key: PhotoUseKey; label: string; source: Source }> = [
  { key: "internal", label: "Internal records", source: { kind: "internal" } },
  { key: "learning_stories", label: "Learning stories", source: { kind: "none" } },
  { key: "newsletter", label: "Newsletters", source: { kind: "purpose", purpose: "image_newsletter" } },
  { key: "notices", label: "Centre notices", source: { kind: "purpose", purpose: "image_centre_notices" } },
  { key: "facebook", label: "Facebook", source: { kind: "purpose", purpose: "image_facebook" } },
  { key: "instagram", label: "Instagram", source: { kind: "none" } },
  { key: "marketing", label: "Marketing", source: { kind: "marketing" } },
  { key: "planning", label: "Programme planning", source: { kind: "purpose", purpose: "image_programme_planning" } },
  { key: "study", label: "Study or training", source: { kind: "purpose", purpose: "image_study_training" } },
];

/** The image purposes read from a child's Permissions. */
export const IMAGE_PURPOSES = PHOTO_USES.flatMap((u) => (u.source.kind === "purpose" ? [u.source.purpose] : []));

export const USE_STATE_LABEL: Record<UseState, string> = {
  approved: "Approved",
  declined: "Declined",
  not_recorded: "Not recorded",
  not_set_up: "Not set up",
};

export type UseCell = { state: UseState; withdrawn?: boolean };
export type ChildUses = { childId: string; name: string; left: boolean; uses: Record<PhotoUseKey, UseCell> };

/** One child's state for every use, from their records. */
export function childUses(input: {
  internal: "unknown" | "granted" | "refused" | null | undefined;
  marketing: boolean | null | undefined;
  /** The latest decision for each purpose (granted / declined / withdrawn). */
  decisions: Map<string, string> | Record<string, string>;
}): Record<PhotoUseKey, UseCell> {
  const get = (p: string) => (input.decisions instanceof Map ? input.decisions.get(p) : input.decisions[p]);
  const out = {} as Record<PhotoUseKey, UseCell>;
  for (const u of PHOTO_USES) {
    if (u.source.kind === "none") out[u.key] = { state: "not_set_up" };
    else if (u.source.kind === "internal") out[u.key] = { state: input.internal === "granted" ? "approved" : input.internal === "refused" ? "declined" : "not_recorded" };
    else if (u.source.kind === "marketing") out[u.key] = { state: input.marketing === true ? "approved" : input.marketing === false ? "declined" : "not_recorded" };
    else {
      const d = get(u.source.purpose);
      out[u.key] = d === "granted" ? { state: "approved" } : d === "withdrawn" ? { state: "declined", withdrawn: true } : d === "declined" ? { state: "declined" } : { state: "not_recorded" };
    }
  }
  return out;
}

/** The latest decision per child and purpose, from Permission entries (by entry order). */
export function latestDecisions(events: Array<{ child_id: string; purpose: string; decision: string; seq?: number | null; entered_at?: string | null }>): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  const sorted = events.slice().sort((a, b) => (Number(a.seq ?? 0) - Number(b.seq ?? 0)) || String(a.entered_at ?? "").localeCompare(String(b.entered_at ?? "")));
  for (const e of sorted) {
    if (!out.has(e.child_id)) out.set(e.child_id, new Map());
    out.get(e.child_id)!.set(e.purpose, e.decision);
  }
  return out;
}

export type PhotoVerdict = {
  key: PhotoUseKey;
  label: string;
  /** "not_checked": nobody is tagged, so who's in it hasn't been checked. "no_children": marked as having no children in it. */
  state: UseState | "not_checked" | "no_children";
  /** The children holding it back (declined or not recorded). */
  who: string[];
};

/** What a photo can be used for, given every child tagged in it. */
export function photoVerdicts(input: { noChildren: boolean; children: ChildUses[] }): PhotoVerdict[] {
  return PHOTO_USES.map((u) => {
    if (!input.children.length) return { key: u.key, label: u.label, state: input.noChildren ? "no_children" : "not_checked", who: [] };
    if (u.source.kind === "none") return { key: u.key, label: u.label, state: "not_set_up", who: [] };
    const declined = input.children.filter((c) => c.uses[u.key].state === "declined");
    if (declined.length) return { key: u.key, label: u.label, state: "declined", who: declined.map((c) => c.name) };
    const missing = input.children.filter((c) => c.uses[u.key].state !== "approved");
    if (missing.length) return { key: u.key, label: u.label, state: "not_recorded", who: missing.map((c) => c.name) };
    return { key: u.key, label: u.label, state: "approved", who: [] };
  });
}

export const VERDICT_LABEL: Record<PhotoVerdict["state"], string> = {
  ...USE_STATE_LABEL,
  not_checked: "Not checked",
  no_children: "No children",
};
