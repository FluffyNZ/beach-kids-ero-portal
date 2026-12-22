// Professional growth (0156): the fixed lists, labels and limits. Client-safe.

export const WORK_TYPES = [
  { key: "planning", label: "Planning" },
  { key: "teaching_note", label: "Teaching note" },
  { key: "observation", label: "Observation" },
  { key: "learning_story", label: "Learning story reference" },
  { key: "professional_learning", label: "Professional learning" },
  { key: "reflection", label: "Reflection" },
  { key: "whanau_feedback", label: "Whānau feedback" },
  { key: "te_reo", label: "Te reo Māori and tikanga" },
  { key: "internal_evaluation", label: "Internal evaluation" },
  { key: "team_contribution", label: "Team contribution" },
  { key: "leadership", label: "Leadership" },
  { key: "other", label: "Other" },
] as const;
export type WorkType = (typeof WORK_TYPES)[number]["key"] | "follow_up";
export const WORK_TYPE_LABEL: Record<string, string> = { ...Object.fromEntries(WORK_TYPES.map((w) => [w.key, w.label])), follow_up: "Follow-up" };
export const isWorkType = (v: unknown): v is WorkType => typeof v === "string" && (v in WORK_TYPE_LABEL);

// Te Whāriki strands. The same names as the centre's Te Whāriki tag set
// (learning_tags, 0030), kept here so they work while Learning Stories is
// paused and for logins that can't read the tag tables.
export const STRANDS = [
  { key: "mana_atua", maori: "Mana atua", english: "Wellbeing" },
  { key: "mana_whenua", maori: "Mana whenua", english: "Belonging" },
  { key: "mana_tangata", maori: "Mana tangata", english: "Contribution" },
  { key: "mana_reo", maori: "Mana reo", english: "Communication" },
  { key: "mana_aoturoa", maori: "Mana aotūroa", english: "Exploration" },
] as const;
export type StrandKey = (typeof STRANDS)[number]["key"];
export const strandLabel = (k: string) => {
  const s = STRANDS.find((x) => x.key === k);
  return s ? `${s.maori} · ${s.english}` : k;
};

// The 2026 Standards for the Teaching Profession, by their short titles.
// The full official wording isn't copied here: the reference panel links to
// the Teaching Council's own page (see ISSUES I-14).
export const STANDARDS_2026 = [
  "Te Tiriti o Waitangi partnership",
  "Know the content and how to teach it",
  "Know the learner and the learning process",
  "Plan for and implement effective teaching and learning",
  "Create and maintain supportive and safe learning environments",
  "Assess, provide feedback, and report on learning",
  "Engage in professional learning",
  "Engage in productive professional relationships",
] as const;
export const standardLabel = (n: number) => `Standard ${n} · ${STANDARDS_2026[n - 1] ?? ""}`;
export const STANDARDS_SOURCE = "https://teachingcouncil.nz/professional-practice/our-code-our-standards/";

export const CAPABILITIES = [
  { key: "work", label: "Add work", detail: "Can add work to their cycle and see work shared with them." },
  { key: "coach", label: "Coach", detail: "Sees work shared with them, replies, observes and plans check-ins." },
  { key: "mentor", label: "Mentor", detail: "Tōmua induction mentor: mentoring meetings and feedback." },
  { key: "review", label: "Reviewer", detail: "Can write and issue the annual statement. Confirm eligibility and conflicts outside Earlydesk." },
] as const;
export type Capability = (typeof CAPABILITIES)[number]["key"];
export const CAPABILITY_LABEL: Record<string, string> = Object.fromEntries(CAPABILITIES.map((c) => [c.key, c.label]));
export const isCapability = (v: unknown): v is Capability => CAPABILITIES.some((c) => c.key === v);

export const PARTICIPATION = [
  { key: "participated", label: "Participated" },
  { key: "partly", label: "Participated in part" },
  { key: "did_not", label: "Did not participate" },
] as const;
export const JUDGEMENTS = [
  { key: "meets", label: "Meets the Standards" },
  { key: "meets_with_support", label: "Meets the Standards with support" },
  { key: "unresolved", label: "Concerns not yet resolved (support and a review date)" },
  { key: "not_applicable", label: "Not applicable this year" },
] as const;
export const CERTIFICATES = [
  { key: "tuturu", label: "Tūturu", detail: "Considers whether they meet the Standards independently." },
  { key: "pumau", label: "Pūmau", detail: "Considers whether they're likely to meet the Standards." },
  { key: "tomua", label: "Tōmua", detail: "Meeting the Standards with support, through a mentored induction programme." },
] as const;
export const labelOf = (list: ReadonlyArray<{ key: string; label: string }>, k: string | null | undefined) => list.find((x) => x.key === k)?.label ?? "—";

export const ATTENDANCE = [
  { key: "booked", label: "Booked" },
  { key: "attended", label: "Attended" },
  { key: "did_not_attend", label: "Didn't attend" },
] as const;

export const FILE_TYPES = {
  pdf: { mime: "application/pdf", ext: ".pdf", magic: [0x25, 0x50, 0x44, 0x46] },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: ".docx", magic: [0x50, 0x4b, 0x03, 0x04] },
} as const;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const GROWTH_BUCKET = "growth-files";

/** "Ohinemuri room plan.pdf" → "Ohinemuri room plan". */
export function titleFromFileName(name: string): string {
  return name.replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}

/** The first sentence (or the first words) of a note, as a suggested title. */
export function titleFromText(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return "";
  const first = t.split(/(?<=[.!?])\s/)[0];
  const words = first.split(" ");
  return (words.length > 9 ? words.slice(0, 8).join(" ") + "…" : first.replace(/[.!?]$/, "")).slice(0, 200);
}

/** A real https:// address (no spaces, a host). Never fetched by the server. */
export function isHttpsUrl(v: string): boolean {
  if (!/^https:\/\/[^\s/$.?#][^\s]*$/.test(v) || v.length > 2000) return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && Boolean(u.hostname) && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** What a file really is, from its first bytes, or null. */
export function sniffFileType(bytes: Uint8Array, name: string): "pdf" | "docx" | null {
  const starts = (m: readonly number[]) => m.every((b, i) => bytes[i] === b);
  if (starts(FILE_TYPES.pdf.magic) && /\.pdf$/i.test(name)) return "pdf";
  if (starts(FILE_TYPES.docx.magic) && /\.docx$/i.test(name)) return "docx";
  return null;
}

export const fileSizeLabel = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export function nzDateLong(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
export function nzDateShort(iso: string | null | undefined, withYear = true): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-NZ", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });
}
export function nzWeekdayLong(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-NZ", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}
export const firstName = (name: string | null | undefined) => (name ?? "").trim().split(/\s+/)[0] || "them";

/** "Jamie", "Jamie and Rochelle", "Jamie, Ethan and Rochelle". */
export function nameList(names: string[]): string {
  const n = names.filter(Boolean);
  if (n.length <= 1) return n[0] ?? "";
  return `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}
export function nzDayMonth(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-NZ", { day: "numeric", month: "long", timeZone: "UTC" });
}
