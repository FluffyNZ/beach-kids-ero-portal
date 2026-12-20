// Statements due under each family's own setting (Billing & payment → Statements: weekly,
// fortnightly or monthly). Pure: worked out when Home or the list is opened; nothing is
// stored, scheduled or sent. "Only when I send one" and "Off" are never due.
import { addDays, addMonths, mondayOfDateString } from "@/lib/utils";

export type StatementFamily = { id: string; name: string; email: string | null; frequency: string; lastSent: string | null };
export type StatementDue = { id: string; name: string; email: string | null; frequency: "weekly" | "fortnightly" | "monthly"; from: string; to: string; lastSent: string | null; noEmail: boolean };

/** The statement period for a frequency, as of today: last week, the last two weeks, or last month. */
export function statementPeriod(frequency: StatementDue["frequency"], today: string): { from: string; to: string; dueFrom: string } {
  const monday = mondayOfDateString(today);
  if (frequency === "weekly") return { from: addDays(monday, -7), to: addDays(monday, -1), dueFrom: monday };
  if (frequency === "fortnightly") return { from: addDays(monday, -14), to: addDays(monday, -1), dueFrom: addDays(monday, -7) };
  const first = `${today.slice(0, 7)}-01`;
  return { from: addMonths(first, -1), to: addDays(first, -1), dueFrom: first };
}

/** Which families are due a statement today (no statement sent since it fell due). */
export function statementsDue(families: StatementFamily[], today: string): StatementDue[] {
  const out: StatementDue[] = [];
  for (const f of families) {
    if (f.frequency !== "weekly" && f.frequency !== "fortnightly" && f.frequency !== "monthly") continue;
    const p = statementPeriod(f.frequency, today);
    if (f.lastSent && f.lastSent >= p.dueFrom) continue;
    out.push({ id: f.id, name: f.name, email: f.email, frequency: f.frequency, from: p.from, to: p.to, lastSent: f.lastSent, noEmail: !f.email });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
