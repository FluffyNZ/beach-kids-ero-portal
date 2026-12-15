// Pay history import plan (0119). Pure and client-safe. Works out, before
// anything is saved, which pay lines would be imported for which teacher and
// what needs a look. Matching is exact: a Smartly employee code already
// linked to a profile, or the same name (spaces and capitals aside, and
// "Surname First" order allowed). No fuzzy matching, and a match never gives
// anyone a login. Nothing already imported is replaced.
import type { PayLine } from "./pay-history";

export type PlanStaff = { id: string; fullName: string; status: string };
export type PlanLink = { staffId: string; code: string };
export type ImportedRow = { staffId: string; periodEnd: string; rowKey: string };

export type LineStatus = "new" | "already" | "held";
export type PlannedLine = PayLine & { rowKey: string; status: LineStatus; notes: string[] };

export type PlannedPerson = {
  fileName: string;
  staffId: string | null;
  profileName: string | null;
  /** matched: a tracked teacher; untracked: matched but not tracked (skipped); unmatched/ambiguous: skipped. */
  match: "code" | "name" | "unmatched" | "ambiguous" | "untracked";
  lines: PlannedLine[];
  notes: string[];
  newCount: number;
  newHours: number;
};

export type ImportPlan = {
  people: PlannedPerson[];
  periodFrom: string | null;
  periodTo: string | null;
  counts: { lines: number; new: number; already: number; held: number; skippedPeople: number };
};

const key = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
const r2 = (n: number) => Math.round(n * 100) / 100;

/** The same name in either order: "Michelle Baker" and "Baker Michelle". */
export function nameForms(name: string): string[] {
  const k = key(name.replace(/,/g, " "));
  const parts = k.split(" ").filter(Boolean);
  if (parts.length < 2) return [k];
  const lastFirst = [parts[parts.length - 1], ...parts.slice(0, -1)].join(" ");
  const firstLast = [...parts.slice(1), parts[0]].join(" ");
  return Array.from(new Set([k, lastFirst, firstLast]));
}

export const lineHours = (l: { hoursPaid: number | null; leaveHours: number | null }) => r2((l.hoursPaid ?? 0) + (l.leaveHours ?? 0));

export function rowKeyFor(staffId: string, l: Pick<PayLine, "periodEnd" | "hoursPaid" | "leaveHours" | "daysPaid" | "normalPay" | "grossPay">): string {
  const f = (n: number | null) => (n === null ? "" : n.toFixed(2));
  return [staffId, l.periodEnd, f(l.hoursPaid), f(l.leaveHours), f(l.daysPaid), f(l.normalPay), f(l.grossPay)].join("|");
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

function lineNotes(l: PayLine, today: string): { notes: string[]; hold: boolean } {
  const notes: string[] = [];
  let hold = false;
  const hours = lineHours(l);
  if (l.periodEnd > today) {
    notes.push("The pay period ends in the future.");
    hold = true;
  }
  if (l.hoursPaid < 0 || l.leaveHours < 0) {
    notes.push("Negative hours (a reversal?) — not imported; check it in Smartly.");
    hold = true;
  }
  if (hours === 0 && (l.grossPay ?? 0) > 0) notes.push("Pay with no hours paid or leave hours — counted as 0 hours.");
  if (hours > 0 && (l.normalPay ?? 0) === 0 && (l.grossPay ?? 0) === 0) notes.push("Hours with no pay.");
  if (hours > 60) notes.push(`${hours} hours in one week — check this line.`);
  return { notes, hold };
}

export function planPayImport(
  lines: PayLine[],
  ctx: { staff: PlanStaff[]; links: PlanLink[]; trackedIds: string[]; imported: ImportedRow[]; today: string },
): ImportPlan {
  const tracked = new Set(ctx.trackedIds);
  const byCode = new Map(ctx.links.map((l) => [l.code.toLowerCase(), l.staffId]));
  const staffById = new Map(ctx.staff.map((s) => [s.id, s]));
  const importedKeys = new Set(ctx.imported.map((r) => r.rowKey));
  const importedWeeks = new Set(ctx.imported.map((r) => `${r.staffId}|${r.periodEnd}`));

  // Group the file's lines by employee as written.
  const groups = new Map<string, PayLine[]>();
  for (const l of lines) {
    const g = `${key(l.name)}|${l.code ?? ""}`;
    groups.set(g, [...(groups.get(g) ?? []), l]);
  }

  const people: PlannedPerson[] = [];
  for (const group of Array.from(groups.values())) {
    const first = group[0];
    let staffId: string | null = null;
    let match: PlannedPerson["match"] = "unmatched";
    const notes: string[] = [];
    if (first.code && byCode.has(first.code.toLowerCase())) {
      staffId = byCode.get(first.code.toLowerCase())!;
      match = "code";
    } else {
      const forms = new Set(nameForms(first.name));
      const hits = ctx.staff.filter((s) => nameForms(s.fullName).some((f) => forms.has(f)));
      const active = hits.filter((s) => s.status === "active");
      const pick = active.length === 1 ? active : hits.length === 1 ? hits : [];
      if (pick.length === 1) {
        staffId = pick[0].id;
        match = "name";
      } else if (hits.length > 1) {
        match = "ambiguous";
        notes.push(`More than one profile has this name (${hits.length}). Not imported.`);
      } else notes.push("No profile has this exact name. Not imported.");
    }
    if (staffId && !tracked.has(staffId)) {
      match = "untracked";
      notes.push("Not a tracked teacher. Not imported.");
    }
    const live = staffId !== null && match !== "untracked";

    const seenInFile = new Set<string>();
    const planned: PlannedLine[] = group
      .slice()
      .sort((a, b) => a.periodEnd.localeCompare(b.periodEnd) || a.line - b.line)
      .map((l) => {
        const rowKey = rowKeyFor(staffId ?? "?", l);
        if (!live) return { ...l, rowKey, status: "held" as const, notes: [] };
        const { notes: n, hold } = lineNotes(l, ctx.today);
        if (importedKeys.has(rowKey)) return { ...l, rowKey, status: "already" as const, notes: [] };
        if (seenInFile.has(rowKey)) return { ...l, rowKey, status: "already" as const, notes: ["The same line appears twice in this file — counted once."] };
        seenInFile.add(rowKey);
        if (importedWeeks.has(`${staffId}|${l.periodEnd}`)) {
          return { ...l, rowKey, status: "held" as const, notes: [...n, "A different line for this week is already imported. Nothing is replaced — check Smartly and undo the older import if it was wrong."] };
        }
        return { ...l, rowKey, status: hold ? ("held" as const) : ("new" as const), notes: n };
      });

    if (live) {
      const byWeek = new Map<string, number>();
      planned.filter((l) => l.status === "new").forEach((l) => byWeek.set(l.periodEnd, (byWeek.get(l.periodEnd) ?? 0) + 1));
      Array.from(byWeek.entries())
        .filter(([, n]) => n > 1)
        .forEach(([w]) => notes.push(`More than one pay line for the week ending ${w} — all are counted. Check it isn't a second Smartly record.`));
      const weeks = Array.from(new Set(planned.filter((l) => l.status !== "held").map((l) => l.periodEnd))).sort();
      const gaps: string[] = [];
      for (let i = 1; i < weeks.length; i++) {
        for (let w = addDays(weeks[i - 1], 7); w < weeks[i]; w = addDays(w, 7)) gaps.push(w);
      }
      if (gaps.length) notes.push(`No pay line for ${gaps.length === 1 ? "the week ending " + gaps[0] : `${gaps.length} weeks (first ${gaps[0]})`} — unpaid leave, or missing from the export?`);
    }
    const fresh = planned.filter((l) => l.status === "new");
    people.push({
      fileName: first.name,
      staffId,
      profileName: staffId ? staffById.get(staffId)?.fullName ?? null : null,
      match,
      lines: planned,
      notes,
      newCount: fresh.length,
      newHours: r2(fresh.reduce((s, l) => s + lineHours(l), 0)),
    });
  }
  people.sort((a, b) => Number(b.match === "code" || b.match === "name") - Number(a.match === "code" || a.match === "name") || a.fileName.localeCompare(b.fileName));
  const all = people.flatMap((p) => p.lines);
  const dates = lines.map((l) => l.periodEnd).sort();
  return {
    people,
    periodFrom: dates[0] ?? null,
    periodTo: dates[dates.length - 1] ?? null,
    counts: {
      lines: all.length,
      new: all.filter((l) => l.status === "new").length,
      already: all.filter((l) => l.status === "already").length,
      held: people.filter((p) => p.match === "code" || p.match === "name").flatMap((p) => p.lines).filter((l) => l.status === "held").length,
      skippedPeople: people.filter((p) => !(p.match === "code" || p.match === "name")).length,
    },
  };
}
