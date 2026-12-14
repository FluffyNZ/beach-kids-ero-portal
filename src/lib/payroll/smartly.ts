// Smartly payroll imports (0113): reading the confirmed staff review file
// and planning what an import would change, shown as a preview first.
//
// Pure and client-safe: no database, no network, nothing logged. The same
// plan is worked out again on the server when the import is approved, and
// the database re-checks every profile before anything is written.
//
// Rules (from Ethan's brief, 14 Dec 2026):
//   • Only profiles named in the file are touched; nobody is added or archived.
//   • Codes are text ("009", "AB12", "42" stay exactly as printed).
//   • A verified code link wins. Without one, a profile is matched only by an
//     exact full name (spaces and capitals aside), the old or the corrected
//     one, and only if exactly one ACTIVE profile has it. Anything unclear
//     is held. No fuzzy matching. A match never gives anyone a login.
//   • Position and tenure are reference only: roles, contracts and access
//     are never changed.
//   • Balances are stored as printed for their pay-period end. Not reported
//     is never zero. A correction for the same period is shown and must be
//     approved on its own. Older figures never replace newer ones.

export const STAFF_REVIEW_SCHEMA = "earlydesk.staff-review.v2";

export type BalanceFigures = {
  annual_reported: boolean;
  annual_earned_weeks: number | null;
  annual_accrued_weeks: number | null;
  annual_taken_weeks: number | null;
  annual_balance_weeks: number | null;
  annual_equivalent_hours: number | null;
  annual_reported_anniversary: string | null;
  sick_reported: boolean;
  sick_earned_days: number | null;
  sick_taken_days: number | null;
  sick_balance_days: number | null;
  sick_reported_anniversary: string | null;
};

export type ReviewEmployee = {
  code: string;
  name: string;
  startDate: string;
  position: string | null;
  tenure: string | null;
  existingName: string;
  previousStart: string | null;
  confirmedStart: string;
  balance: BalanceFigures;
};

export type ReviewFile = { employer: string; printedOn: string; periodEnd: string; profileCheckDate: string | null; employees: ReviewEmployee[] };

export type ParseResult<T> = { ok: true; file: T } | { ok: false; errors: string[] };

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** A real calendar date "YYYY-MM-DD" (29 Feb only in a leap year). */
export function isIsoDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d && y >= 1950 && y <= 2100;
}

/** Same person's name for matching: spaces and capitals aside, nothing else. */
export const nameKey = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

const CODE_RE = /^[A-Za-z0-9]{1,20}$/;
const round2 = (n: number) => Math.round(n * 100) / 100;

function num(v: unknown, label: string, errors: string[], opts: { min?: number } = {}): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "number" || !Number.isFinite(v)) {
    errors.push(`${label} should be a number.`);
    return null;
  }
  if (opts.min !== undefined && v < opts.min) errors.push(`${label} can't be below ${opts.min}.`);
  if (Math.abs(v) > 100000) errors.push(`${label} looks wrong (${v}).`);
  return round2(v);
}

const NOT_REPORTED: Omit<BalanceFigures, "annual_reported" | "sick_reported"> = {
  annual_earned_weeks: null,
  annual_accrued_weeks: null,
  annual_taken_weeks: null,
  annual_balance_weeks: null,
  annual_equivalent_hours: null,
  annual_reported_anniversary: null,
  sick_earned_days: null,
  sick_taken_days: null,
  sick_balance_days: null,
  sick_reported_anniversary: null,
};

// ---------------------------------------------------------------------------
// Reading the confirmed staff review file
// ---------------------------------------------------------------------------

export function parseStaffReview(text: string): ParseResult<ReviewFile> {
  let raw: any;
  try {
    raw = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    return { ok: false, errors: ["This isn't a valid JSON file. Choose the confirmed staff review file (.json) from Smartly."] };
  }
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errors: ["The file is empty or not in the expected layout."] };
  if (raw.schema !== STAFF_REVIEW_SCHEMA) errors.push(`This file says it's “${String(raw.schema ?? "unknown").slice(0, 60)}”. Earlydesk expects the confirmed staff review (${STAFF_REVIEW_SCHEMA}).`);
  if (raw.source !== "Smartly") errors.push("The file should say its source is Smartly.");
  const employer = typeof raw.employer === "string" ? raw.employer.trim() : "";
  if (!employer) errors.push("The file doesn't name the payroll employer.");
  if (!isIsoDate(raw.printed_on)) errors.push("The printed date (printed_on) is missing or isn't a real date.");
  if (!isIsoDate(raw.balance_period_end)) errors.push("The pay-period end (balance_period_end) is missing or isn't a real date.");
  if (isIsoDate(raw.printed_on) && isIsoDate(raw.balance_period_end) && raw.balance_period_end > raw.printed_on) errors.push("The pay-period end is after the date the report was printed.");
  if (raw.profile_check_date !== undefined && raw.profile_check_date !== null && !isIsoDate(raw.profile_check_date)) errors.push("profile_check_date isn't a real date.");
  if (!Array.isArray(raw.employees) || raw.employees.length === 0) errors.push("The file has no employees.");
  if (Array.isArray(raw.employees) && raw.employees.length > 500) errors.push("The file has more than 500 employees.");
  if (errors.length) return { ok: false, errors };

  const employees: ReviewEmployee[] = [];
  const codes = new Set<string>();
  (raw.employees as any[]).forEach((e, i) => {
    const at = `Employee ${i + 1}`;
    if (!e || typeof e !== "object") return void errors.push(`${at} isn't in the expected layout.`);
    if (typeof e.employee_code !== "string") return void errors.push(`${at}: the employee code must be text in quotes (so leading zeroes like “009” are kept).`);
    const code = e.employee_code.trim();
    if (!CODE_RE.test(code)) return void errors.push(`${at}: “${code.slice(0, 30)}” isn't a valid employee code (letters and numbers only).`);
    const label = `${at} (code ${code})`;
    if (codes.has(code.toUpperCase())) errors.push(`Code ${code} appears more than once.`);
    codes.add(code.toUpperCase());
    const name = typeof e.employee_name === "string" ? e.employee_name.trim().replace(/\s+/g, " ") : "";
    if (!name) errors.push(`${label}: no name.`);
    if (name.length > 120) errors.push(`${label}: the name is too long.`);
    if (!isIsoDate(e.payroll_start_date)) errors.push(`${label}: the payroll start date isn't a real date.`);
    else if (e.payroll_start_date > raw.printed_on) errors.push(`${label}: the start date is after the report was printed.`);
    const mr = e.match_review;
    if (!mr || typeof mr !== "object") return void errors.push(`${label}: match_review is missing.`);
    const existingName = typeof mr.existing_profile_name === "string" ? mr.existing_profile_name.trim().replace(/\s+/g, " ") : "";
    if (!existingName) errors.push(`${label}: match_review has no existing profile name.`);
    if (mr.previous_start_date !== null && !isIsoDate(mr.previous_start_date)) errors.push(`${label}: previous_start_date must be a real date or null.`);
    if (!isIsoDate(mr.confirmed_service_start)) errors.push(`${label}: the confirmed service start isn't a real date.`);

    const local: string[] = [];
    let annual: Partial<BalanceFigures> = { annual_reported: false };
    if (e.annual !== null && e.annual !== undefined) {
      if (typeof e.annual !== "object") local.push(`${label}: annual leave isn't in the expected layout.`);
      else {
        if (e.annual.reported_anniversary !== null && e.annual.reported_anniversary !== undefined && !isIsoDate(e.annual.reported_anniversary)) local.push(`${label}: the annual leave anniversary isn't a real date.`);
        annual = {
          annual_reported: true,
          annual_earned_weeks: num(e.annual.earned_weeks, `${label} annual earned`, local, { min: 0 }),
          annual_accrued_weeks: num(e.annual.accrued_weeks, `${label} annual accrued`, local, { min: 0 }),
          annual_taken_weeks: num(e.annual.taken_weeks, `${label} annual taken`, local, { min: 0 }),
          annual_balance_weeks: num(e.annual.balance_weeks, `${label} annual balance`, local),
          annual_equivalent_hours: num(e.annual.equivalent_hours, `${label} annual hours`, local),
          annual_reported_anniversary: isIsoDate(e.annual.reported_anniversary) ? e.annual.reported_anniversary : null,
        };
        if (annual.annual_balance_weeks === null) local.push(`${label}: the annual leave row has no balance.`);
      }
    }
    let sick: Partial<BalanceFigures> = { sick_reported: false };
    if (e.sick !== null && e.sick !== undefined) {
      if (typeof e.sick !== "object") local.push(`${label}: sick leave isn't in the expected layout.`);
      else {
        if (e.sick.reported_anniversary !== null && e.sick.reported_anniversary !== undefined && !isIsoDate(e.sick.reported_anniversary)) local.push(`${label}: the sick leave anniversary isn't a real date.`);
        sick = {
          sick_reported: true,
          sick_earned_days: num(e.sick.earned_days, `${label} sick earned`, local),
          sick_taken_days: num(e.sick.taken_days, `${label} sick taken`, local, { min: 0 }),
          sick_balance_days: num(e.sick.balance_days, `${label} sick balance`, local),
          sick_reported_anniversary: isIsoDate(e.sick.reported_anniversary) ? e.sick.reported_anniversary : null,
        };
        if (sick.sick_balance_days === null) local.push(`${label}: the sick leave row has no balance.`);
      }
    }
    errors.push(...local);
    employees.push({
      code,
      name,
      startDate: e.payroll_start_date,
      position: typeof e.payroll_position === "string" ? e.payroll_position.trim().slice(0, 100) || null : null,
      tenure: typeof e.payroll_tenure === "string" ? e.payroll_tenure.trim().slice(0, 60) || null : null,
      existingName,
      previousStart: mr.previous_start_date ?? null,
      confirmedStart: mr.confirmed_service_start,
      balance: { ...NOT_REPORTED, ...annual, ...sick } as BalanceFigures,
    });
  });
  if (errors.length) return { ok: false, errors: errors.slice(0, 30) };
  return { ok: true, file: { employer, printedOn: raw.printed_on, periodEnd: raw.balance_period_end, profileCheckDate: raw.profile_check_date ?? null, employees } };
}

// ---------------------------------------------------------------------------
// Planning the import against what Earlydesk has now
// ---------------------------------------------------------------------------

export type StaffLite = { id: string; fullName: string; status: string; startDate: string | null };
export type LinkLite = { staffId: string; employer: string; code: string; position: string | null; tenure: string | null };
export type CurrentBalance = { id: string; staffId: string; periodEnd: string; figures: BalanceFigures };
export type PlanContext = { staff: StaffLite[]; links: LinkLite[]; employer: string | null; balances: CurrentBalance[] };

/** ready: approve with the others. check: a real difference to look at, ticked on its own. held: can't be imported. unchanged: nothing to do. */
export type RowStatus = "ready" | "check" | "held" | "unchanged";

export type PlanRow = {
  code: string;
  fileName: string;
  staffId: string | null;
  profileName: string | null;
  status: RowStatus;
  /** Why it's held, or what to check. */
  notes: string[];
  link: "new" | "existing" | null;
  name: { from: string; to: string } | null;
  start: { from: string | null; to: string; kind: "fill" | "correct" } | null;
  reference: { position: string | null; tenure: string | null; changed: boolean } | null;
  balance: { kind: "new" | "correction" | "same"; supersedeId: string | null; figures: BalanceFigures; previous: BalanceFigures | null; olderThanCurrent: string | null } | null;
  expect: { name: string; start: string | null } | null;
  fingerprint: string;
};

export type Plan = {
  kind: "staff_review" | "leave_refresh";
  employer: { file: string; configured: string | null; needsConfirm: boolean; mismatch: boolean };
  printedOn: string | null;
  periodEnd: string;
  rows: PlanRow[];
  /** Codes in a refresh that aren't linked to anyone (left out). */
  unlinked: Array<{ code: string; hint: string | null }>;
  counts: { fill: number; correct: number; names: number; newLinks: number; balancesNew: number; balancesCorrected: number; ready: number; check: number; held: number; unchanged: number };
  /** A whole-file problem that stops the import. */
  blocked: string | null;
};

export function sameFigures(a: BalanceFigures, b: BalanceFigures): boolean {
  const keys = Object.keys(a) as Array<keyof BalanceFigures>;
  return keys.every((k) => {
    const x = a[k];
    const y = b[k];
    if (typeof x === "number" && typeof y === "number") return round2(x) === round2(y);
    return (x ?? null) === (y ?? null);
  });
}

/** Simple, stable fingerprint (not security) of what a row would do. */
export function fingerprint(v: unknown): string {
  const text = JSON.stringify(v);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}${text.length.toString(16)}`;
}

function balancePlan(staffId: string, figures: BalanceFigures, periodEnd: string, ctx: PlanContext): PlanRow["balance"] {
  const mine = ctx.balances.filter((b) => b.staffId === staffId);
  const samePeriod = mine.find((b) => b.periodEnd === periodEnd) ?? null;
  const latest = mine.map((b) => b.periodEnd).sort().reverse()[0] ?? null;
  const olderThanCurrent = latest && latest > periodEnd ? latest : null;
  if (!samePeriod) return { kind: "new", supersedeId: null, figures, previous: null, olderThanCurrent };
  if (sameFigures(samePeriod.figures, figures)) return { kind: "same", supersedeId: null, figures, previous: samePeriod.figures, olderThanCurrent };
  return { kind: "correction", supersedeId: samePeriod.id, figures, previous: samePeriod.figures, olderThanCurrent };
}

function finish(row: Omit<PlanRow, "fingerprint" | "status"> & { status?: RowStatus }): PlanRow {
  const changes = Boolean(row.link === "new" || row.name || row.start || row.reference?.changed || (row.balance && row.balance.kind !== "same"));
  let status: RowStatus = row.status ?? (changes ? "ready" : "unchanged");
  if (status === "ready" && (row.balance?.kind === "correction" || row.notes.length > 0)) status = "check";
  const base = { ...row, status };
  const fp = fingerprint([base.code, base.staffId, base.status, base.link, base.name, base.start, base.reference, base.balance?.kind, base.balance?.supersedeId, base.balance?.figures, base.expect]);
  return { ...base, fingerprint: fp };
}

function counts(rows: PlanRow[]): Plan["counts"] {
  const live = rows.filter((r) => r.status === "ready" || r.status === "check");
  return {
    fill: live.filter((r) => r.start?.kind === "fill").length,
    correct: live.filter((r) => r.start?.kind === "correct").length,
    names: live.filter((r) => r.name).length,
    newLinks: live.filter((r) => r.link === "new").length,
    balancesNew: live.filter((r) => r.balance?.kind === "new").length,
    balancesCorrected: live.filter((r) => r.balance?.kind === "correction").length,
    ready: rows.filter((r) => r.status === "ready").length,
    check: rows.filter((r) => r.status === "check").length,
    held: rows.filter((r) => r.status === "held").length,
    unchanged: rows.filter((r) => r.status === "unchanged").length,
  };
}

function employerOf(fileEmployer: string, ctx: PlanContext): Plan["employer"] {
  const configured = ctx.employer;
  return { file: fileEmployer, configured, needsConfirm: !configured, mismatch: Boolean(configured && configured !== fileEmployer) };
}

export function planStaffReview(file: ReviewFile, ctx: PlanContext): Plan {
  const employer = employerOf(file.employer, ctx);
  const active = ctx.staff.filter((s) => s.status === "active");
  const byId = new Map(ctx.staff.map((s) => [s.id, s]));
  const linkByCode = new Map(ctx.links.filter((l) => l.employer === file.employer).map((l) => [l.code, l]));
  const linkByStaff = new Map(ctx.links.map((l) => [l.staffId, l]));

  const rows: PlanRow[] = file.employees.map((e) => {
    const held = (staff: StaffLite | null, why: string): PlanRow =>
      finish({ code: e.code, fileName: e.name, staffId: staff?.id ?? null, profileName: staff?.fullName ?? null, status: "held", notes: [why], link: null, name: null, start: null, reference: null, balance: null, expect: null });
    if (e.confirmedStart !== e.startDate) return held(null, `The confirmed service start (${e.confirmedStart}) and the payroll start date (${e.startDate}) don't agree.`);
    const names = new Set([nameKey(e.existingName), nameKey(e.name)]);
    let staff: StaffLite | null = null;
    let link: "new" | "existing";

    const existing = linkByCode.get(e.code);
    if (existing) {
      staff = byId.get(existing.staffId) ?? null;
      if (!staff) return held(null, `Code ${e.code} is linked to a profile that no longer exists.`);
      if (staff.status !== "active") return held(staff, `Code ${e.code} is linked to ${staff.fullName}, who is a former staff member.`);
      if (!names.has(nameKey(staff.fullName))) return held(staff, `Code ${e.code} is linked to ${staff.fullName}, but the file names ${e.existingName === e.name ? e.name : `${e.existingName} / ${e.name}`}.`);
      link = "existing";
    } else {
      const byOld = active.filter((s) => nameKey(s.fullName) === nameKey(e.existingName));
      const byNew = active.filter((s) => nameKey(s.fullName) === nameKey(e.name));
      const found = Array.from(new Set([...byOld, ...byNew]));
      if (found.length === 0) {
        const former = ctx.staff.find((s) => s.status !== "active" && names.has(nameKey(s.fullName)));
        return held(former ?? null, former ? `${former.fullName} is a former staff member. Nothing is changed for former staff.` : `No active profile is called ${e.existingName}${e.existingName !== e.name ? ` or ${e.name}` : ""}.`);
      }
      if (found.length > 1) return held(null, byOld.length && byNew.length && byOld[0].id !== byNew[0].id ? `The old name and the corrected name point at two different profiles.` : `More than one active profile is called ${found[0].fullName}.`);
      staff = found[0];
      const other = linkByStaff.get(staff.id);
      if (other) return held(staff, `${staff.fullName} is already linked to code ${other.code}${other.employer !== file.employer ? ` (${other.employer})` : ""}.`);
      link = "new";
    }

    const notes: string[] = [];
    const name = staff.fullName === e.name ? null : { from: staff.fullName, to: e.name };
    let start: PlanRow["start"] = null;
    if (staff.startDate !== e.confirmedStart) {
      if (staff.startDate === null) {
        start = { from: null, to: e.confirmedStart, kind: "fill" };
        if (e.previousStart) notes.push(`Started is now blank; the file expected ${e.previousStart}.`);
      } else {
        start = { from: staff.startDate, to: e.confirmedStart, kind: "correct" };
        if (e.previousStart !== staff.startDate) notes.push(`Started is now ${staff.startDate}; the file expected ${e.previousStart ?? "it to be blank"}.`);
      }
    }
    const l = linkByStaff.get(staff.id);
    const reference = { position: e.position, tenure: e.tenure, changed: link === "new" ? false : (l?.position ?? null) !== e.position || (l?.tenure ?? null) !== e.tenure };
    const balance = balancePlan(staff.id, e.balance, file.periodEnd, ctx);
    return finish({ code: e.code, fileName: e.name, staffId: staff.id, profileName: staff.fullName, notes, link, name, start, reference, balance, expect: { name: staff.fullName, start: staff.startDate } });
  });

  // Two rows can't change the same profile.
  const seen = new Map<string, number>();
  rows.forEach((r) => r.staffId && r.status !== "held" && seen.set(r.staffId, (seen.get(r.staffId) ?? 0) + 1));
  const final = rows.map((r) => (r.staffId && (seen.get(r.staffId) ?? 0) > 1 ? finish({ ...r, status: "held", notes: [`More than one row in the file points at ${r.profileName}.`], link: null, name: null, start: null, reference: null, balance: null, expect: null }) : r));

  return {
    kind: "staff_review",
    employer,
    printedOn: file.printedOn,
    periodEnd: file.periodEnd,
    rows: final,
    unlinked: [],
    counts: counts(final),
    blocked: employer.mismatch ? `This file is for ${file.employer}, but this centre's Smartly employer is ${employer.configured}. Nothing can be imported from it.` : null,
  };
}

// ---------------------------------------------------------------------------
// Weekly refresh (Smartly Leave Balances CSV, already read into rows)
// ---------------------------------------------------------------------------

export type RefreshRow = { code: string; figures: BalanceFigures };
export type RefreshFile = { employer: string; periodEnd: string; rows: RefreshRow[] };

export function planLeaveRefresh(file: RefreshFile, ctx: PlanContext, today: string): Plan {
  const employer = employerOf(file.employer, ctx);
  const byId = new Map(ctx.staff.map((s) => [s.id, s]));
  const linkByCode = new Map(ctx.links.filter((l) => l.employer === file.employer).map((l) => [l.code, l]));
  const latestOnFile = ctx.balances.map((b) => b.periodEnd).sort().reverse()[0] ?? null;

  let blocked: string | null = null;
  if (!ctx.employer) blocked = "Import the confirmed staff review file first: it links each person to their Smartly code.";
  else if (employer.mismatch) blocked = `This centre's Smartly employer is ${ctx.employer}; the refresh must be for the same employer.`;
  else if (!isIsoDate(file.periodEnd)) blocked = "Choose the pay-period end date the report covers.";
  else if (file.periodEnd > today) blocked = "The pay-period end can't be in the future.";
  else if (latestOnFile && file.periodEnd < latestOnFile) blocked = `These figures (to ${file.periodEnd}) are older than the latest ones in Earlydesk (to ${latestOnFile}). Older figures never replace newer ones: export the latest Leave Balances report.`;

  const unlinked: Plan["unlinked"] = [];
  const rows: PlanRow[] = [];
  const seen = new Set<string>();
  for (const r of file.rows) {
    if (seen.has(r.code)) {
      rows.push(finish({ code: r.code, fileName: r.code, staffId: null, profileName: null, status: "held", notes: [`Code ${r.code} appears more than once in the file.`], link: null, name: null, start: null, reference: null, balance: null, expect: null }));
      continue;
    }
    seen.add(r.code);
    const link = linkByCode.get(r.code);
    if (!link) {
      // Excel often drops leading zeroes ("009" → "9"): say so, but never match it.
      const padded = Array.from(linkByCode.keys()).find((c) => /^\d+$/.test(c) && /^\d+$/.test(r.code) && Number(c) === Number(r.code) && c !== r.code) ?? null;
      unlinked.push({ code: r.code, hint: padded ? `Looks like ${padded} with its leading zeroes removed (this happens if the file was opened in Excel). Export it again from Smartly without opening it.` : null });
      continue;
    }
    const staff = byId.get(link.staffId) ?? null;
    if (!staff || staff.status !== "active") {
      rows.push(finish({ code: r.code, fileName: staff?.fullName ?? r.code, staffId: staff?.id ?? null, profileName: staff?.fullName ?? null, status: "held", notes: [`${staff?.fullName ?? "This person"} is not an active staff member, so their balances aren't updated.`], link: null, name: null, start: null, reference: null, balance: null, expect: null }));
      continue;
    }
    const balance = balancePlan(staff.id, r.figures, file.periodEnd, ctx);
    rows.push(finish({ code: r.code, fileName: staff.fullName, staffId: staff.id, profileName: staff.fullName, notes: [], link: "existing", name: null, start: null, reference: null, balance, expect: { name: staff.fullName, start: staff.startDate } }));
  }
  return { kind: "leave_refresh", employer, printedOn: null, periodEnd: file.periodEnd, rows, unlinked, counts: counts(rows), blocked };
}

// ---------------------------------------------------------------------------
// What's sent to the database for the rows the person approved
// ---------------------------------------------------------------------------

export type ApplyPayload = {
  kind: Plan["kind"];
  employer_name: string;
  set_employer: boolean;
  printed_on: string | null;
  period_end: string;
  file_sha256: string;
  rows: Array<{
    staff_id: string;
    employee_code: string;
    link: "new" | "existing";
    expect_name: string;
    expect_start: string | null;
    set_name: string | null;
    set_start: string | null;
    position: string | null;
    tenure: string | null;
    balance: BalanceFigures | null;
    supersede_id: string | null;
  }>;
};

/** Only rows the person approved, still exactly as previewed (same fingerprint). */
export function applyPayload(plan: Plan, approved: Array<{ code: string; fingerprint: string }>, fileSha256: string, confirmEmployer: boolean): { payload: ApplyPayload; skipped: string[] } {
  const skipped: string[] = [];
  const rows: ApplyPayload["rows"] = [];
  for (const a of plan.blocked ? [] : approved) {
    const r = plan.rows.find((x) => x.code === a.code);
    if (!r || r.fingerprint !== a.fingerprint || (r.status !== "ready" && r.status !== "check") || !r.staffId || !r.expect || !r.link) {
      skipped.push(a.code);
      continue;
    }
    rows.push({
      staff_id: r.staffId,
      employee_code: r.code,
      link: r.link,
      expect_name: r.expect.name,
      expect_start: r.expect.start,
      set_name: r.name?.to ?? null,
      set_start: r.start?.to ?? null,
      position: r.reference?.position ?? null,
      tenure: r.reference?.tenure ?? null,
      balance: r.balance && r.balance.kind !== "same" ? r.balance.figures : null,
      supersede_id: r.balance?.kind === "correction" ? r.balance.supersedeId : null,
    });
  }
  return {
    payload: { kind: plan.kind, employer_name: plan.employer.file, set_employer: plan.employer.needsConfirm && confirmEmployer, printed_on: plan.printedOn, period_end: plan.periodEnd, file_sha256: fileSha256, rows },
    skipped,
  };
}
