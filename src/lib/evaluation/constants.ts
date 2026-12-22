// Internal evaluation (0157): the words, steps and starter used across the
// management workspace, the lead view and My day. Pure and client-safe.

export const IE_STAGES = [
  { key: "question", label: "Our question", chip: "Setting our question" },
  { key: "notice", label: "Notice", chip: "Gathering examples" },
  { key: "make_sense", label: "Make sense", chip: "Making sense together" },
  { key: "try", label: "Try a change", chip: "Trying a change" },
  { key: "impact", label: "Check impact", chip: "Checking the difference" },
] as const;
export type IeStage = (typeof IE_STAGES)[number]["key"];
export const stageIndex = (s: string) => Math.max(0, IE_STAGES.findIndex((x) => x.key === s));
export const stageLabel = (s: string) => IE_STAGES.find((x) => x.key === s)?.label ?? "Our question";
export const stageChip = (s: string, status: string) =>
  status === "draft" ? "Draft, not shared yet" : status === "completed" ? "Completed" : status === "archived" ? "Archived" : IE_STAGES.find((x) => x.key === s)?.chip ?? "In progress";

export const IE_SOURCES = [
  { key: "observation", label: "Observation" },
  { key: "reflection", label: "Kaiako reflection" },
  { key: "child_words", label: "Child's words or choices" },
  { key: "whanau", label: "Whānau kōrero" },
  { key: "learning_story", label: "Learning story" },
  { key: "teaching_change", label: "Teaching change" },
  { key: "team_discussion", label: "Team discussion" },
  { key: "supporting", label: "Supporting material" },
] as const;
export type IeSource = (typeof IE_SOURCES)[number]["key"];
export const sourceLabel = (s: string | null | undefined) => IE_SOURCES.find((x) => x.key === s)?.label ?? "Example";

export const IE_RESULTS = [
  { key: "improvement", label: "Improvement" },
  { key: "mixed", label: "Mixed" },
  { key: "no_change", label: "No clear change" },
  { key: "unintended", label: "Unintended effect" },
  { key: "insufficient", label: "Not enough evidence yet" },
] as const;
export const resultLabel = (s: string | null | undefined) => IE_RESULTS.find((x) => x.key === s)?.label ?? "Not recorded";

export const IE_DECISIONS = [
  { key: "keep", label: "Keep", hint: "Make it part of how we teach." },
  { key: "adapt", label: "Adapt", hint: "Change it and try again. Starts a linked trial." },
  { key: "stop", label: "Stop", hint: "It didn't help, or caused problems." },
  { key: "gather_more", label: "Gather more evidence", hint: "Back to Notice. Earlier work is kept." },
] as const;
export const decisionLabel = (s: string | null | undefined) => IE_DECISIONS.find((x) => x.key === s)?.label ?? "";

export const IE_CHANNELS = [
  { key: "in_person", label: "In person" },
  { key: "phone", label: "Phone" },
  { key: "email", label: "Email" },
  { key: "app", label: "Whānau app message" },
  { key: "hui", label: "Hui or event" },
  { key: "other", label: "Other" },
] as const;
export const channelLabel = (s: string | null | undefined) => IE_CHANNELS.find((x) => x.key === s)?.label ?? "";

export const NOTE_KINDS = [
  { key: "implementation", label: "What we did" },
  { key: "barrier", label: "What got in the way" },
  { key: "change", label: "A change to the plan" },
  { key: "follow_up", label: "Follow-up" },
] as const;

export const WHANAU_PROMPT =
  "How does your child let you know they want to join in or have a break? Is there something you do at home that we could try here?";

export const WHAKATAUKI = { reo: "Mā te ahurei o te tamaiti e ārahi i ā tātou mahi.", en: "Let the uniqueness of the child guide our work." };

/** The Beach Kids 2026 plan, as an editable starting point. Nothing here is
 * saved until management saves it, and nothing is shared until it's opened. */
export const STARTER_2026 = {
  starter: "beach_kids_2026",
  themeTitle: "Every tamaiti, every opportunity",
  fullQuestion:
    "How well do our teaching practices recognise and respond to the individual identities, strengths, needs and ways of learning of our tamariki, and what difference does this make to their equitable opportunities to participate, belong and learn?",
  shortQuestion: "How do tamariki show us they want to join in, watch or take a break?",
  whyMatters: "",
  alreadyWorking: "",
  progressSigns: "",
  shapedBy: "",
  checkBack: "",
  whariki: "Mana Tangata | Contribution",
  planYear: 2026,
};

export const SHEET_PROMPTS = [
  { room: "Tainui", prompt: "A pēpi turns away from a loud noise. What might they be telling us?" },
  { room: "Ohinemuri", prompt: "A child watches the water tray for a while before joining. What helps them step in?" },
  { room: "Pukewa", prompt: "A child asks to watch a game first. How do we make room for that choice?" },
];
export const SHEET_NOTICING = ["What did the child do, say or choose, in their own way?", "What did we do next, and what happened then?"];

/** Possible links, kept apart from official wording and never treated as a
 * verified mapping. Nothing here marks a criterion as met. */
export const POSSIBLE_CONNECTIONS = [
  { code: "Regulation 43 / C102", note: "Curriculum evaluation. Kept separate from operational self-review." },
  { code: "C105, C106, C107, C111, C112", note: "Possible curriculum links, to be checked by management." },
  { code: "C110, C112, C113", note: "Their own processes stay separate." },
  { code: "GMA102, GMA103, GMA104, GMA110, Regulation 47", note: "Governance and management. Historical GMA6 is not treated as GMA104." },
  { code: "ELFI 1.2, 5.1, 7.2", note: "Only after checking the current guidance." },
];

export function ieDate(d: string | null | undefined, opts: { weekday?: boolean; year?: boolean } = {}): string {
  if (!d || !/^\d{4}-\d{2}-\d{2}/.test(d)) return "";
  return new Intl.DateTimeFormat("en-NZ", { weekday: opts.weekday ? "short" : undefined, day: "numeric", month: "short", year: opts.year === false ? undefined : "numeric", timeZone: "UTC" }).format(new Date(`${d.slice(0, 10)}T00:00:00Z`));
}

export function ieDateTime(ts: string | null | undefined): string {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Pacific/Auckland" }).format(d);
}

export function ieTime(t: string | null | undefined): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
}

function addDays(d: string, n: number): string {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

/** A six-week rhythm, only offered once a start date is chosen. A suggestion:
 * management confirms the actual dates. */
export function suggestSchedule(start: string | null | undefined) {
  if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return null;
  return {
    firstHui: start,
    noticeFrom: start,
    noticeTo: addDays(start, 13),
    discussion: addDays(start, 14),
    trialFrom: addDays(start, 21),
    trialTo: addDays(start, 34),
    followUp: addDays(start, 35),
  };
}
export const SCHEDULE_ROWS: Array<{ key: string; label: string; to?: string }> = [
  { key: "firstHui", label: "First hui" },
  { key: "noticeFrom", label: "Notice, weeks 1–2", to: "noticeTo" },
  { key: "discussion", label: "Discussion, week 3" },
  { key: "trialFrom", label: "Trial, weeks 4–5", to: "trialTo" },
  { key: "followUp", label: "Follow-up from week 6" },
];

export const KORERO_GUIDE = [
  { mins: "0–4", label: "What did the child do? How did we respond?" },
  { mins: "4–9", label: "How would another room explain it? What did whānau say? Whose view is missing?" },
  { mins: "9–15", label: "What will we try, and why? Who will try it? What will we look for?" },
];
export const HUI_NOTE_FIELDS = [
  { key: "themes", label: "Themes" },
  { key: "strengths", label: "Strengths" },
  { key: "barriers", label: "Barriers" },
  { key: "interpretations", label: "Different interpretations" },
  { key: "missing", label: "Missing voices" },
  { key: "questions", label: "Open questions" },
  { key: "voiceImpact", label: "How tamariki and whānau input shaped this" },
] as const;

export const IMPACT_FIELDS = [
  { key: "individual", label: "For individual tamariki" },
  { key: "group", label: "For groups" },
  { key: "setting", label: "Differences between rooms or times" },
  { key: "feedback", label: "What tamariki and whānau told us" },
  { key: "missing", label: "Evidence that's missing" },
  { key: "other", label: "Other explanations" },
] as const;

export const SETUP_MESSAGE = "Internal evaluation needs a database update (0157) before it can be used. Nothing else in Earlydesk is affected.";
export const LOAD_FAILED = "Internal evaluation couldn't be loaded just now. Nothing has been lost — try again in a moment.";
