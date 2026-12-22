// Stage 5: what existing records can be linked to a piece of work. Pure, so
// both the enabled and paused states of each source can be tested. A link
// stores only a reference and the person's own note — never the original's
// content, children, photos, signed links or family media.

export type LinkSource = {
  kind: "growth_entry" | "first_aid_booking" | "checkin" | "learning_story";
  id: string;
  title: string;
  detail: string;
  workType: string;
  workDate: string | null;
  /** What's stored on the new work as the reference's name. */
  label: string;
};

export type SourceInput = {
  cards: Array<{ id: string; title: string; typeLabel: string; workType: string; workDate: string; kind: string; archived?: boolean }>;
  checkins: Array<{ id: string; scheduledOn: string; status: string; purpose: string | null }>;
  firstAid: Array<{ id: string; provider: string; courseType: string; courseDate: string; cancelled: boolean }>;
  stories: Array<{ id: string; title: string; storyDate: string }>;
  /** Learning Stories is a feature switch (lib/features.ts). Off: stories are never offered. */
  storiesOn: boolean;
};

const monthDay = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-NZ", { day: "numeric", month: "long", timeZone: "UTC" });
};

export function buildLinkSources(input: SourceInput): LinkSource[] {
  const out: LinkSource[] = [];
  for (const c of input.cards) {
    if (c.archived || c.workType === "follow_up") continue;
    out.push({
      kind: "growth_entry",
      id: c.id,
      title: c.title,
      detail: c.workType === "professional_learning" ? "Professional learning · Course" : `${c.typeLabel} · ${c.kind === "file" ? "File reference" : c.kind === "link" ? "Link" : "Note"}`,
      workType: c.workType,
      workDate: c.workDate,
      label: c.title,
    });
  }
  for (const f of input.firstAid) {
    if (f.cancelled) continue;
    out.push({
      kind: "first_aid_booking",
      id: f.id,
      title: f.courseType === "full" ? "First aid course" : "First aid recertification",
      detail: `${f.provider} · Booking only`,
      workType: "professional_learning",
      workDate: f.courseDate,
      label: `First aid ${f.courseType === "full" ? "course" : "recertification"} booking (${f.provider})`,
    });
  }
  for (const k of input.checkins) {
    if (k.status === "cancelled") continue;
    out.push({ kind: "checkin", id: k.id, title: k.purpose?.trim() || "Growth kōrero", detail: `Check-in · ${monthDay(k.scheduledOn)}`, workType: "reflection", workDate: k.scheduledOn, label: `Check-in on ${monthDay(k.scheduledOn)}` });
  }
  if (input.storiesOn) {
    for (const s of input.stories) out.push({ kind: "learning_story", id: s.id, title: s.title || "Learning story", detail: `Learning story · ${monthDay(s.storyDate)}`, workType: "learning_story", workDate: s.storyDate, label: s.title || "Learning story" });
  }
  return out;
}
