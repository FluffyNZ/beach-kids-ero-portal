// Photos (stage 4): using gallery photos elsewhere in Earlydesk — emails,
// newsletters, centre notices, marketing posts, and (when they're switched
// on) learning stories and planning. Pure and client-safe.
//
// One rule everywhere: a photo can be used only when EVERY child tagged in
// it has a recorded "Yes" for that use (permissions.ts). A No, a withdrawn
// Yes or nothing recorded holds it back. A photo nobody has tagged hasn't
// been checked: an email may still use it, but only after the sender
// confirms they've checked who's in it (as with an uploaded photo); a
// marketing post never can. A child's own photos going only to their own
// family (a birthday email) don't need their newsletter permission.

import type { ChildUses, PhotoUseKey, UseState } from "@/lib/photos/permissions";

/** Where a photo is being chosen for. */
export type PickerUse = "newsletter" | "notices" | "birthday" | "facebook" | "instagram" | "learning_stories" | "planning";

/** What the usage history calls it (photo_uses.use_kind). */
export type UseKind = "newsletter" | "notice" | "email" | "marketing" | "learning_story" | "planning";

export type PickerUseInfo = {
  label: string;
  /** The permission every tagged child needs (from permissions.ts). */
  permission: PhotoUseKey;
  /** What pick_photos() checks: permission purposes, or "no_children". */
  purposes: string[];
  /** The permission, in the words families saw. */
  permissionLabel: string;
  /** Untagged photos can be chosen, but the sender must confirm who's in them. */
  untaggedAllowed: boolean;
  /** The email is about one child, going to their family. */
  ownChild: boolean;
  kind: UseKind;
  /** Going outside the centre's own families (public). */
  external: boolean;
};

export const PICKER_USES: Record<PickerUse, PickerUseInfo> = {
  newsletter: { label: "Newsletter", permission: "newsletter", purposes: ["image_newsletter"], permissionLabel: "Images in whānau newsletters", untaggedAllowed: true, ownChild: false, kind: "newsletter", external: false },
  notices: { label: "Centre notice", permission: "notices", purposes: ["image_centre_notices"], permissionLabel: "Images in centre notices", untaggedAllowed: true, ownChild: false, kind: "notice", external: false },
  birthday: { label: "Email to their family", permission: "newsletter", purposes: ["image_newsletter"], permissionLabel: "Images in whānau newsletters (for any other child in the photo)", untaggedAllowed: true, ownChild: true, kind: "email", external: false },
  facebook: { label: "Facebook", permission: "facebook", purposes: ["image_facebook"], permissionLabel: "Images on Facebook", untaggedAllowed: false, ownChild: false, kind: "marketing", external: true },
  // No Instagram permission is asked for, so only photos with no children in them.
  instagram: { label: "Instagram", permission: "instagram", purposes: ["no_children"], permissionLabel: "No Instagram permission is recorded, so only photos with no children in them", untaggedAllowed: false, ownChild: false, kind: "marketing", external: true },
  // Not switched on yet. No learning-story permission exists, so until one
  // does only photos with no children in them qualify.
  learning_stories: { label: "Learning story", permission: "learning_stories", purposes: ["no_children"], permissionLabel: "No learning-story permission is set up yet, so only photos with no children in them", untaggedAllowed: false, ownChild: false, kind: "learning_story", external: false },
  planning: { label: "Programme planning", permission: "planning", purposes: ["image_programme_planning"], permissionLabel: "Images for internal programme planning", untaggedAllowed: false, ownChild: false, kind: "planning", external: false },
};

export const PICKER_USE_KEYS = Object.keys(PICKER_USES) as PickerUse[];
export const isPickerUse = (v: unknown): v is PickerUse => typeof v === "string" && (PICKER_USE_KEYS as string[]).includes(v);

/** Every purpose the chosen uses need (for pick_photos). */
export function purposesFor(uses: PickerUse[]): string[] {
  return Array.from(new Set(uses.flatMap((u) => PICKER_USES[u].purposes)));
}

export type PickState = "allowed" | "check" | "blocked";
export type PickChild = { id: string; name: string; state: UseState | "own"; withdrawn?: boolean; left?: boolean };
export type PickVerdict = { state: PickState; text: string; children: PickChild[] };

const STATE_WORD: Record<UseState, string> = { approved: "Yes", declined: "No", not_recorded: "Not recorded", not_set_up: "Not set up" };

/** Can this photo be used for these uses (all of them)? */
export function pickVerdict(input: { uses: PickerUse[]; noChildren: boolean; childIds: string[]; perms: ChildUses[]; ownChildId?: string | null; names?: Map<string, string> }): PickVerdict {
  const uses = input.uses.length ? input.uses : (["newsletter"] as PickerUse[]);
  const own = uses.every((u) => PICKER_USES[u].ownChild) ? input.ownChildId ?? null : null;
  const children: PickChild[] = input.childIds.map((id) => {
    const p = input.perms.find((x) => x.childId === id);
    const name = p?.name ?? input.names?.get(id) ?? "A child";
    if (own && id === own) return { id, name, state: "own" };
    // The strictest answer across the uses.
    let state: UseState = "approved";
    let withdrawn = false;
    for (const u of uses) {
      const cell = p?.uses[PICKER_USES[u].permission] ?? { state: "not_recorded" as UseState };
      if (cell.state === "declined") {
        state = "declined";
        withdrawn = withdrawn || Boolean(cell.withdrawn);
      } else if (state !== "declined" && cell.state !== "approved") state = cell.state;
    }
    return { id, name, state, withdrawn, left: p?.left };
  });
  if (children.length === 0) {
    if (input.noChildren) return { state: "allowed", text: "No children in it", children };
    if (uses.every((u) => PICKER_USES[u].untaggedAllowed)) return { state: "check", text: "Nobody tagged: check who's in it", children };
    return { state: "blocked", text: "Nobody tagged yet. Tag who's in it in Photos first.", children };
  }
  const holding = children.filter((c) => c.state !== "approved" && c.state !== "own");
  if (holding.length === 0) return { state: "allowed", text: children.some((c) => c.state === "own") && children.length === 1 ? "Their own photo" : "Everyone has said yes", children };
  const first = holding[0];
  const why = first.withdrawn ? "withdrawn" : STATE_WORD[first.state as UseState].toLowerCase();
  const more = holding.length > 1 ? ` and ${holding.length - 1} more` : "";
  return { state: "blocked", text: `${first.name}: ${why}${more}`, children };
}

/** The people an email photo starts with, from the gallery's tags. */
export function peopleFromGallery(noChildren: boolean, childIds: string[]): { status: "none" } | { status: "unknown" } | { status: "tagged"; childIds: string[] } {
  if (childIds.length) return { status: "tagged", childIds: Array.from(new Set(childIds)).slice(0, 40) };
  return noChildren ? { status: "none" } : { status: "unknown" };
}

// ---- Usage history ----------------------------------------------------------------------

export type UseStatus = "draft" | "scheduled" | "sent" | "published" | "failed";

export const USE_KIND_LABEL: Record<UseKind, string> = {
  newsletter: "Newsletter",
  notice: "Centre notice",
  email: "Email",
  marketing: "Marketing post",
  learning_story: "Learning story",
  planning: "Planning",
};

export const USE_STATUS_LABEL: Record<UseStatus, string> = {
  draft: "Draft",
  scheduled: "Scheduled",
  sent: "Sent",
  published: "Published",
  failed: "Not posted",
};

export const PERMISSION_USE_LABEL: Partial<Record<PhotoUseKey, string>> = {
  newsletter: "Newsletters",
  notices: "Centre notices",
  facebook: "Facebook",
  instagram: "Instagram",
  learning_stories: "Learning stories",
  planning: "Programme planning",
};

export type PhotoUsage = {
  id: string;
  photoId: string;
  kind: UseKind;
  status: UseStatus;
  permissionUse: PhotoUseKey | null;
  label: string | null;
  link: string | null;
  audience: string | null;
  childIds: string[];
  ownChildId: string | null;
  usedAt: string | null;
  usedBy: string | null;
  createdAt: string;
  createdBy: string | null;
  /** Children (then or now) who no longer have a Yes for this use. */
  concerns: Array<{ childId: string; name: string; why: string }>;
};

/** Which children in a use no longer have permission for it. */
export function usageConcerns(input: { permissionUse: PhotoUseKey | null; childIds: string[]; ownChildId: string | null; perms: ChildUses[] }): Array<{ childId: string; name: string; why: string }> {
  if (!input.permissionUse) return [];
  const out: Array<{ childId: string; name: string; why: string }> = [];
  for (const id of Array.from(new Set(input.childIds))) {
    if (id === input.ownChildId) continue;
    const p = input.perms.find((x) => x.childId === id);
    const cell = p?.uses[input.permissionUse];
    if (cell?.state === "approved") continue;
    const why = !cell ? "Not recorded" : cell.withdrawn ? "Permission withdrawn" : cell.state === "declined" ? "Permission declined" : cell.state === "not_set_up" ? "Not set up" : "Not recorded";
    out.push({ childId: id, name: p?.name ?? "A child", why });
  }
  return out;
}
