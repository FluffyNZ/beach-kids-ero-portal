"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { canManageSignInCodes, codesNotReady, contactsForCodes } from "@/lib/data/sign-in-codes";
import { pdfTextItems } from "@/lib/sign-in-codes/pdf-text";
import { foldName, matchRows, rowsFromCsv, rowsFromReport, type MatchedRow } from "@/lib/sign-in-codes/report";

// Sign-in codes (0145): admin logins only. A code is never logged, never
// stored outside the encrypted table, and never sent back to the browser
// except by "Show" (logged in Earlydesk) or, in the import review, for the
// people the file gives two different codes, so the admin can choose.
// The import file is read in memory and not kept.

const NOT_ADMIN = "Sign-in codes are only available to admin logins.";
const MESSAGES: Record<string, string> = {
  sign_in_code_not_authorised: NOT_ADMIN,
  sign_in_code_bad_code: "A sign-in code is four digits, for example 0482.",
  sign_in_code_no_contact: "That contact wasn't found. Reload the page and try again.",
  sign_in_code_restricted: "This person is marked no access for a child, so they can't be given a code.",
  sign_in_code_in_use: "Someone else already has that code. Choose a different one.",
  sign_in_code_reason_needed: "Say why the code is being stopped.",
  sign_in_code_import_has_problems: "Something in the file changed since the review. Check it again.",
  sign_in_code_key_missing: "The code key is missing from the database, so nothing was saved.",
  sign_in_code_bad_import: "That file has too many rows (1,000 at most).",
};
const friendly = (m: string | undefined) => {
  if (codesNotReady(m)) return "Sign-in codes need the latest database update (0145).";
  const k = Object.keys(MESSAGES).find((x) => (m ?? "").includes(x));
  return k ? MESSAGES[k] : "That didn't work. Nothing was changed.";
};
const MAX_BYTES = 900_000;

async function readFile(fd: FormData): Promise<{ rows: MatchedRow[] } | { error: string }> {
  const f = fd.get("file");
  if (!f || typeof f === "string") return { error: "Choose the report (PDF) or a CSV file." };
  const file = f as File;
  if (file.size === 0) return { error: "That file is empty." };
  if (file.size > MAX_BYTES) return { error: "That file is too large. The report is usually well under 1 MB." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isPdf = String.fromCharCode(...Array.from(bytes.subarray(0, 5))) === "%PDF-";
  let raw;
  try {
    raw = isPdf ? rowsFromReport(pdfTextItems(Buffer.from(bytes))) : rowsFromCsv(new TextDecoder("utf-8").decode(bytes));
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    return { error: m === "csv_headers" ? "The CSV needs Child, Contact and Pin (or Code) columns." : "That file couldn't be read. Use the Children Contacts report with the Pin column, as a PDF, or a CSV." };
  }
  if (!raw.length) return { error: "No rows with a child, contact and Pin column were found in that file." };
  if (raw.length > 1000) return { error: MESSAGES.sign_in_code_bad_import };
  let contacts;
  try { contacts = await contactsForCodes(); } catch { return { error: "Couldn't load the contacts. Nothing was changed." }; }
  return { rows: matchRows(raw, contacts) };
}

export type ReviewRow = {
  row: number;
  child: string;
  contact: string;
  hasCode: boolean;
  personKey: string | null;
  /** new | change | same | conflict | problem | unmatched | blank */
  kind: string;
  note: string;
};
export type ReviewConflict = { personKey: string; contact: string; options: Array<{ code: string; rows: number[]; children: string[] }> };
export type Review = { ok: true; total: number; rows: ReviewRow[]; conflicts: ReviewConflict[] } | { ok: false; error: string };

/** Groups a person's rows; a person with two different codes is a conflict. */
function conflictsOf(rows: MatchedRow[]) {
  const by = new Map<string, MatchedRow[]>();
  for (const r of rows) if (r.personKey && /^\d{4}$/.test(r.code)) by.set(r.personKey, [...(by.get(r.personKey) ?? []), r]);
  const conflicts = new Map<string, MatchedRow[]>();
  for (const [k, list] of Array.from(by.entries())) if (new Set(list.map((r) => r.code)).size > 1) conflicts.set(k, list);
  return conflicts;
}

/** The rows the database will be asked about: matched, with a four-digit code, conflicts resolved. */
function toImport(rows: MatchedRow[], choose: Record<string, string>, skip: Set<number>) {
  const conflicts = conflictsOf(rows);
  const out: Array<{ row: number; contactId: string; code: string }> = [];
  for (const r of rows) {
    if (!r.contactId || !r.personKey || skip.has(r.row) || !/^\d{4}$/.test(r.code)) continue;
    if (conflicts.has(r.personKey)) {
      const picked = choose[r.personKey];
      if (!picked || !conflicts.get(r.personKey)!.some((x) => x.code === picked)) continue;
      out.push({ row: r.row, contactId: r.contactId, code: picked });
    } else out.push({ row: r.row, contactId: r.contactId, code: r.code });
  }
  return out;
}

/** Reads the file and checks every row. Changes nothing. */
export async function reviewSignInCodes(fd: FormData): Promise<Review> {
  if (!(await canManageSignInCodes())) return { ok: false, error: NOT_ADMIN };
  const read = await readFile(fd);
  if ("error" in read) return { ok: false, error: read.error };
  const rows = read.rows;
  const conflicts = conflictsOf(rows);
  const candidates = toImport(rows, {}, new Set());
  const db = createClient() as any;
  const check = candidates.length ? await db.rpc("sign_in_code_import_check", { p_rows: candidates }) : { data: [], error: null };
  if (check.error) return { ok: false, error: friendly(check.error.message) };
  const result = new Map(((check.data ?? []) as Array<{ row_no: number; status: string; problem: string | null }>).map((c) => [c.row_no, c]));
  const out: ReviewRow[] = rows.map((r) => {
    const base = { row: r.row, child: r.child, contact: r.contact, hasCode: /^\d{4}$/.test(r.code), personKey: r.personKey };
    if (!r.contactId) return { ...base, kind: "unmatched", note: r.why ?? "No matching contact" };
    if (!r.code) return { ...base, kind: "blank", note: "No code in the file" };
    if (!/^\d{4}$/.test(r.code)) return { ...base, kind: "problem", note: "Not a four-digit code" };
    if (r.personKey && conflicts.has(r.personKey)) return { ...base, kind: "conflict", note: "Two different codes for this person: choose one" };
    const c = result.get(r.row);
    if (!c) return { ...base, kind: "problem", note: "Not checked" };
    if (c.status === "ok") return { ...base, kind: "new", note: "New code" };
    if (c.status === "same") return { ...base, kind: "same", note: "Already their code" };
    if (c.status === "change") return { ...base, kind: "change", note: "Replaces their current code" };
    const twin = c.problem === "The same code is given to someone else in this file" && rows.some((o) => o.row !== r.row && o.code === r.code && foldName(o.contact) === foldName(r.contact));
    return { ...base, kind: "problem", note: twin ? "The same code is on another child's contact with this name. If it's the same person, link them on the child's Contacts first, then check again." : c.problem ?? "Can't be imported" };
  });
  const list: ReviewConflict[] = Array.from(conflicts.entries()).map(([personKey, rs]) => {
    const codes = Array.from(new Set(rs.map((r) => r.code)));
    return {
      personKey, contact: rs[0].contact,
      options: codes.map((code) => ({ code, rows: rs.filter((r) => r.code === code).map((r) => r.row), children: Array.from(new Set(rs.filter((r) => r.code === code).map((r) => r.child))) })),
    };
  });
  return { ok: true, total: rows.length, rows: out, conflicts: list };
}

/** Imports the file again with the admin's choices. Rows that still pass go in; anything with a problem is left out and counted. */
export async function importSignInCodes(fd: FormData): Promise<{ ok: true; changed: number; skipped: number } | { ok: false; error: string }> {
  if (!(await canManageSignInCodes())) return { ok: false, error: NOT_ADMIN };
  let choices: { choose?: Record<string, string>; skip?: number[] } = {};
  try { choices = JSON.parse(String(fd.get("choices") ?? "{}")); } catch { return { ok: false, error: "Something went wrong with the choices. Check the file again." }; }
  const read = await readFile(fd);
  if ("error" in read) return { ok: false, error: read.error };
  const skip = new Set((choices.skip ?? []).filter((n) => Number.isInteger(n)));
  const rows = toImport(read.rows, choices.choose ?? {}, skip);
  if (!rows.length) return { ok: false, error: "There's nothing to import." };
  const db = createClient() as any;
  // Only rows that pass go: anything with a problem is left out, and said so.
  const check = await db.rpc("sign_in_code_import_check", { p_rows: rows });
  if (check.error) return { ok: false, error: friendly(check.error.message) };
  const bad = new Set(((check.data ?? []) as Array<{ row_no: number; status: string }>).filter((c) => c.status === "problem").map((c) => c.row_no));
  const go = rows.filter((r) => !bad.has(r.row));
  if (!go.length) return { ok: false, error: "None of the rows can be imported. Check the file again." };
  const res = await db.rpc("sign_in_code_import", { p_rows: go });
  if (res.error) return { ok: false, error: friendly(res.error.message) };
  revalidatePath("/children/contacts/sign-in-codes");
  return { ok: true, changed: Number(res.data ?? 0), skipped: read.rows.length - go.length };
}

/** Shows one person's code to an admin. Logged in Earlydesk with the reason. */
export async function revealSignInCode(personId: string, purpose: string): Promise<{ ok: true; code: string | null } | { ok: false; error: string }> {
  if (!(await canManageSignInCodes())) return { ok: false, error: NOT_ADMIN };
  const res = await (createClient() as any).rpc("sign_in_code_reveal", { p_person: personId, p_purpose: (purpose || "Viewed in Earlydesk").slice(0, 300) });
  if (res.error) return { ok: false, error: friendly(res.error.message) };
  return { ok: true, code: typeof res.data === "string" ? res.data : null };
}

/** Adds or changes one person's code (through any of their contact records). */
export async function setSignInCode(contactId: string, code: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await canManageSignInCodes())) return { ok: false, error: NOT_ADMIN };
  if (!/^\d{4}$/.test(code)) return { ok: false, error: MESSAGES.sign_in_code_bad_code };
  const res = await (createClient() as any).rpc("sign_in_code_set", { p_contact: contactId, p_code: code, p_note: null });
  if (res.error) return { ok: false, error: friendly(res.error.message) };
  revalidatePath("/children/contacts/sign-in-codes");
  return { ok: true };
}

/** Stops a code working. Kept in the history with the reason. */
export async function revokeSignInCode(personId: string, reason: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await canManageSignInCodes())) return { ok: false, error: NOT_ADMIN };
  const res = await (createClient() as any).rpc("sign_in_code_revoke", { p_person: personId, p_reason: reason });
  if (res.error) return { ok: false, error: friendly(res.error.message) };
  revalidatePath("/children/contacts/sign-in-codes");
  return { ok: true };
}
