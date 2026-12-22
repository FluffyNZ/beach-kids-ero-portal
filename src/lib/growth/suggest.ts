// Optional tag suggestions for a piece of work (stage 5). Worked out here,
// from the words already on the page — nothing is sent anywhere, nothing is
// applied until the person ticks it, and a rejected suggestion stays rejected.
import { STANDARDS_2026, STRANDS, WORK_TYPE_LABEL } from "@/lib/growth/constants";

export type Suggestion = { key: string; kind: "strand" | "standard"; value: string; label: string; reason: string };

const STRAND_WORDS: Record<string, string[]> = {
  mana_reo: ["word", "words", "gesture", "gestures", "language", "languages", "talk", "talking", "conversation", "kōrero", "korero", "reo", "story", "stories", "sign", "signs", "listen", "listening", "respond", "pointed", "song", "waiata"],
  mana_atua: ["wellbeing", "safe", "safety", "sleep", "rest", "kai", "calm", "settle", "settling", "care", "comfort", "hauora"],
  mana_whenua: ["belong", "belonging", "whānau", "whanau", "family", "families", "home", "culture", "tikanga", "place", "marae", "pepeha"],
  mana_tangata: ["turn", "turns", "share", "sharing", "friend", "friends", "together", "contribute", "fair", "group", "helping", "tuakana", "teina"],
  mana_aoturoa: ["explore", "exploring", "exploration", "water", "sand", "discover", "curious", "investigate", "investigating", "science", "experiment", "nature"],
};

const STANDARD_WORDS: Record<number, string[]> = {
  1: ["tiriti", "te tiriti", "partnership", "te reo", "tikanga"],
  6: ["feedback", "assess", "assessment", "report", "documentation"],
  7: ["professional learning", "course", "workshop", "pld", "training", "reading"],
  8: ["colleague", "colleagues", "team", "whānau", "whanau", "relationship", "relationships"],
};

const WORK_TYPE_STANDARD: Record<string, number> = { professional_learning: 7, te_reo: 1, planning: 4, internal_evaluation: 6, team_contribution: 8, whanau_feedback: 8 };

function found(text: string, words: string[]): string[] {
  const t = ` ${text.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}\s]/gu, " ")} `;
  const hits: string[] = [];
  for (const w of words) if (t.includes(` ${w} `) && !hits.includes(w)) hits.push(w);
  return hits;
}

const quoteWords = (w: string[]) => (w.length === 1 ? w[0] : `${w.slice(0, -1).slice(0, 2).join(", ")} and ${w[Math.min(w.length - 1, 2)]}`);

export function suggestTags(input: {
  text: string;
  workType: string;
  goalText?: string | null;
  strands: string[];
  standards: number[];
  /** suggestion keys already accepted or rejected for this work */
  decided?: string[];
}): Suggestion[] {
  const out: Suggestion[] = [];
  const decided = new Set(input.decided ?? []);
  for (const s of STRANDS) {
    const key = `strand:${s.key}`;
    if (input.strands.includes(s.key) || decided.has(key)) continue;
    const hits = found(input.text, STRAND_WORDS[s.key] ?? []);
    if (hits.length) out.push({ key, kind: "strand", value: s.key, label: `${s.maori} · ${s.english}`, reason: `Your note mentions ${quoteWords(hits)}.` });
  }
  const seen = new Set<number>();
  const addStandard = (n: number, reason: string) => {
    const key = `standard:${n}`;
    if (seen.has(n) || input.standards.includes(n) || decided.has(key)) return;
    seen.add(n);
    out.push({ key, kind: "standard", value: String(n), label: `Standard ${n} · ${STANDARDS_2026[n - 1]}`, reason });
  };
  const byType = WORK_TYPE_STANDARD[input.workType];
  if (byType) addStandard(byType, `You chose ${WORK_TYPE_LABEL[input.workType] ?? "this type of work"}.`);
  if (input.goalText) {
    for (const [n, words] of Object.entries(STANDARD_WORDS)) {
      const hits = found(input.goalText, words);
      if (hits.length) addStandard(Number(n), `You linked a goal that mentions ${quoteWords(hits)}.`);
    }
  }
  for (const [n, words] of Object.entries(STANDARD_WORDS)) {
    const hits = found(input.text, words);
    if (hits.length) addStandard(Number(n), `Your note mentions ${quoteWords(hits)}.`);
  }
  return out.slice(0, 5);
}
