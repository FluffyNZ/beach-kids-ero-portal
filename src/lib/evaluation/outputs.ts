// Starting drafts for the whānau update and the ERO summary, built only from
// reviewed material: cleared excerpts, published or confirmed findings,
// trials and confirmed impact decisions. Never from an original example.
// Everything here is a draft for a person to edit and approve.

import type { IeOk } from "./types";
import { decisionLabel, ieDate, resultLabel, sourceLabel } from "./constants";

export type WhanauUpdate = { youToldUs: string; weTried: string; weNoticed: string; whatNext: string };
export type EroSummary = {
  focus: string;
  question: string;
  period: string;
  evidence: string;
  gaps: string;
  contributions: string;
  decisions: string;
  tried: string;
  impact: string;
  nextSteps: string;
  reviewDates: string;
};

const lines = (xs: Array<string | null | undefined>) => xs.filter((x) => x && x.trim()).map((x) => `• ${x!.trim()}`).join("\n");

export function draftWhanauUpdate(s: IeOk): WhanauUpdate {
  const whanauExcerpts = s.excerpts.filter((x) => x.source === "whanau");
  const published = s.findings.filter((f) => f.status === "published");
  const confirmed = s.impacts.filter((i) => i.confirmed_at);
  return {
    youToldUs: whanauExcerpts.length ? lines(whanauExcerpts.map((x) => x.excerpt)) : "",
    weTried: lines(s.actions.filter((a) => a.status !== "cancelled").map((a) => a.decision)),
    weNoticed: lines([...published.map((f) => f.team_summary), ...confirmed.map((i) => i.difference ?? null)]),
    whatNext: lines(confirmed.map((i) => `${decisionLabel(i.decision)}${i.decision_reason ? `: ${i.decision_reason}` : ""}`)),
  };
}

export function draftEroSummary(s: IeOk): EroSummary {
  const e = s.evaluation!;
  const sched = e.schedule ?? {};
  const roomName = (id: string | null) => s.rooms.find((r) => r.id === id)?.name ?? "No room";
  const bySource = new Map<string, number>();
  for (const x of s.excerpts) bySource.set(x.source, (bySource.get(x.source) ?? 0) + 1);
  const gaps = s.gaps;
  const gapLines: string[] = [];
  if (gaps) {
    for (const r of gaps.rooms) if (r.count === 0) gapLines.push(`No shared examples yet from ${r.name}.`);
    if (gaps.whanau === 0) gapLines.push("No whānau kōrero recorded yet.");
    if (gaps.childVoice === 0) gapLines.push("No examples of children's own words or choices yet.");
    if (gaps.followUps === 0) gapLines.push("No follow-up examples after the change yet.");
  }
  const confirmedFindings = s.findings.filter((f) => f.status === "confirmed" || f.status === "published");
  const confirmed = s.impacts.filter((i) => i.confirmed_at);
  return {
    focus: e.theme_title,
    question: e.full_question || e.short_question,
    period: [e.start_date ? `From ${ieDate(e.start_date)}` : null, sched.followUp ? `follow-up from ${ieDate(sched.followUp)}` : null].filter(Boolean).join(", ") || `Plan year ${e.plan_year ?? ""}`.trim(),
    evidence: lines([...bySource.entries()].map(([k, n]) => `${sourceLabel(k)}: ${n} reviewed excerpt${n === 1 ? "" : "s"}`)) || "No reviewed excerpts yet.",
    gaps: lines(gapLines) || "No gaps noted.",
    contributions: gaps ? `${gaps.shared} shared example${gaps.shared === 1 ? "" : "s"} across ${gaps.rooms.filter((r) => r.count > 0).length} room${gaps.rooms.filter((r) => r.count > 0).length === 1 ? "" : "s"}.` : "",
    decisions: lines(confirmedFindings.map((f) => f.draft_text ?? f.team_summary)),
    tried: lines(s.actions.map((a) => `${a.decision}${a.reason ? ` (why: ${a.reason})` : ""}${a.roomIds.length ? ` · ${a.roomIds.map(roomName).join(", ")}` : ""}`)),
    impact: lines(confirmed.map((i) => `${resultLabel(i.result)}. ${i.difference ?? ""}${i.detail?.individual ? ` Individuals: ${i.detail.individual}` : ""}${i.detail?.group ? ` Groups: ${i.detail.group}` : ""}`)),
    nextSteps: lines(confirmed.map((i) => `${decisionLabel(i.decision)}: ${i.decision_reason ?? ""}`)),
    reviewDates: lines([...s.actions.filter((a) => a.revisitDate && a.status === "active").map((a) => `Trial review ${ieDate(a.revisitDate)}`), ...confirmed.filter((i) => i.next_review_date).map((i) => `Next review ${ieDate(i.next_review_date)}`)]),
  };
}

export const WHANAU_FIELDS: Array<{ key: keyof WhanauUpdate; label: string }> = [
  { key: "youToldUs", label: "You told us" },
  { key: "weTried", label: "We tried" },
  { key: "weNoticed", label: "We noticed" },
  { key: "whatNext", label: "What next?" },
];

export const ERO_FIELDS: Array<{ key: keyof EroSummary; label: string }> = [
  { key: "focus", label: "Focus" },
  { key: "question", label: "Evaluation question" },
  { key: "period", label: "Period" },
  { key: "evidence", label: "Evidence" },
  { key: "gaps", label: "Gaps in the evidence" },
  { key: "contributions", label: "Contributions" },
  { key: "decisions", label: "What we decided, and why" },
  { key: "tried", label: "What we tried" },
  { key: "impact", label: "Impact for individuals and groups" },
  { key: "nextSteps", label: "Next steps" },
  { key: "reviewDates", label: "Review dates" },
];
