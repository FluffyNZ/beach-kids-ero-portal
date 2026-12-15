// Staff payroll details (0118): IRD number and bank account, as in Smartly.
// Pure and client-safe. Admin logins only see or change them.

const digits = (s: string) => s.replace(/\D/g, "");

/** "72750985" or "072 750 985" → "072-750-985". Null if it isn't 8 or 9 digits. */
export function normaliseIrd(raw: string): string | null {
  const d = digits(raw);
  if (d.length !== 8 && d.length !== 9) return null;
  const n = d.padStart(9, "0");
  return `${n.slice(0, 3)}-${n.slice(3, 6)}-${n.slice(6)}`;
}

/** "01-0190-0937303-001" in any spacing → that form. Null if it isn't
 * bank (2) – branch (4) – account (7) – suffix (2 or 3). */
export function normaliseBankAccount(raw: string): string | null {
  const parts = raw.trim().split(/[\s-]+/).filter(Boolean);
  if (parts.length === 4 && /^\d{2}$/.test(parts[0]) && /^\d{4}$/.test(parts[1]) && /^\d{7}$/.test(parts[2]) && /^\d{2,3}$/.test(parts[3])) return parts.join("-");
  const d = digits(raw);
  if (d.length === 15 || d.length === 16) return `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6, 13)}-${d.slice(13)}`;
  return null;
}

/** Shown until someone presses Show: only the last few digits. */
export const maskIrd = (v: string | null) => (v ? `•••-•••-${v.slice(-3)}` : null);
export const maskBankAccount = (v: string | null) => (v ? `••-••••-•••${v.split("-")[2]?.slice(-4) ?? ""}-${v.split("-")[3] ?? ""}` : null);

export function payrollDetailsProblems(input: { ird: string; bank: string }): { ird: string | null; bank: string | null; errors: string[] } {
  const errors: string[] = [];
  const ird = input.ird.trim() ? normaliseIrd(input.ird) : null;
  const bank = input.bank.trim() ? normaliseBankAccount(input.bank) : null;
  if (input.ird.trim() && !ird) errors.push("An IRD number has 8 or 9 digits, e.g. 123-456-789.");
  if (input.bank.trim() && !bank) errors.push("A bank account looks like 12-3456-1234567-00 (bank, branch, account, suffix).");
  return { ird, bank, errors };
}
