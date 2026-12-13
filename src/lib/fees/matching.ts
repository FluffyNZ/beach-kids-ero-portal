// Fees → Match payments: the pure, testable half of payment matching.
//
// Nothing here reads or writes the database. It takes payments read from
// Xero (already stored in fee_bank_receipts) plus the families, their open
// invoices and any payments recorded by hand, and works out:
//   • which view each payment belongs in (Suggested / Needs checking / …)
//   • which family it most likely came from, and WHY
//   • a proposed split across that family's invoices
//   • whether it may already have been recorded by hand
//   • the family's balance before and after, for the approval preview
//
// It only ever SUGGESTS. Approving is a separate, explicit step that goes
// through the approve_fee_payment database function (migration 0088).
// A matching dollar amount on its own is never treated as a suggestion.

export type ReceiptSource = "bank_transaction" | "invoice_payment";
export type ReceiptState = "pending" | "not_fees" | "approved";

export type FeeReceipt = {
  id: string;
  source: ReceiptSource;
  xeroId: string;
  xeroType: string | null;
  direction: "in" | "out";
  isTransfer: boolean;
  date: string; // YYYY-MM-DD
  amount: number;
  payerName: string | null;
  reference: string | null;
  details: string | null;
  xeroInvoiceNumber: string | null;
  xeroStatus: string | null;
  isReconciled: boolean | null;
  fingerprint: string;
  state: ReceiptState;
  notFeesReason: string | null;
  decidedAt: string | null;
  decidedByName: string | null;
  approvalId: string | null;
  needsRecheck: boolean;
  recheckReason: string | null;
};

export type OpenInvoice = {
  id: string;
  number: string;
  issuedDate: string;
  dueDate: string | null;
  total: number;
  /** Still owed after approved payments. */
  owed: number;
};

export type FeeFamily = {
  id: string;
  name: string;
  /** The reference families are asked to use now (child's name, or BK number). */
  reference: string | null;
  /** Every reference this family uses or used: child's-name reference, BK number and replaced ones (0103). */
  references?: string[];
  childNames: string[];
  /** Owed across sent invoices minus any credit held. Negative = in credit. */
  balance: number;
  openInvoices: OpenInvoice[];
};

/** A payment someone already entered by hand in Earlydesk. */
export type ManualRecord = {
  kind: "invoice" | "income";
  id: string;
  date: string;
  amount: number;
  label: string;
  billPayerId: string | null;
  payerName: string | null;
};

export type MatchLevel = "strong" | "likely" | "possible";

export type Suggestion = {
  familyId: string;
  level: MatchLevel;
  reasons: string[];
  /** Invoices the payment text or amount points at, paid first. */
  preferredInvoiceIds: string[];
};

export type ReceiptView = "suggested" | "checking" | "winz" | "not_fees" | "approved" | "excluded";

/** A bank line recorded as a WINZ (Work and Income) childcare subsidy
 * payment. It's kept as its own kind of "not a family payment": it never
 * reduces a family's balance, because each invoice already takes the
 * subsidy off what the family pays. */
export const WINZ_REASON = "WINZ subsidy payment";

export function isWinzReceipt(r: Pick<FeeReceipt, "state" | "notFeesReason">): boolean {
  return r.state === "not_fees" && r.notFeesReason === WINZ_REASON;
}

/** The payer or reference reads like Work and Income. Only ever a hint: nothing is marked without a person doing it. */
export function looksLikeWinz(r: Pick<FeeReceipt, "payerName" | "reference" | "details">): boolean {
  const text = [r.payerName, r.reference, r.details].filter(Boolean).join(" ");
  return /\b(work\s*(&|and|n)\s*income|winz|w\s*&\s*i|msd|ministry of social development)\b/i.test(text);
}

const CENT = 0.005;
export const round2 = (n: number) => Math.round(n * 100) / 100;
const sameAmount = (a: number, b: number) => Math.abs(a - b) < CENT;

export function money(n: number): string {
  const sign = n < 0 ? "−" : "";
  return `${sign}$${Math.abs(n).toLocaleString("en-NZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// ---------------------------------------------------------------------------
// Text helpers

export function receiptText(r: Pick<FeeReceipt, "payerName" | "reference" | "details" | "xeroInvoiceNumber">): string {
  return [r.payerName, r.reference, r.details, r.xeroInvoiceNumber].filter(Boolean).join(" ");
}

/** Family references found in free text: "BK1042", "bk 1042", "BK-1042". */
export function findFamilyReferences(text: string): string[] {
  const out = new Set<string>();
  const re = /\bBK[\s-]?(\d{4,6})\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.add(`BK${m[1]}`);
  return Array.from(out);
}

/** Earlydesk invoice numbers ("BK-INV-0042") found in free text, in any
 * spacing banks leave them in ("BKINV42", "bk inv 0042"). Returned as the
 * number alone so "0042" and "42" compare equal. */
export function findInvoiceNumbers(text: string): number[] {
  const out = new Set<number>();
  const re = /\bBK[\s-]?INV[\s-]?0*(\d{1,6})\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.add(Number(m[1]));
  return Array.from(out);
}

export function invoiceSerial(invoiceNumber: string): number | null {
  const m = /(\d+)\s*$/.exec(invoiceNumber);
  return m ? Number(m[1]) : null;
}

// Words that appear in bank text but say nothing about who paid.
const STOPWORDS = new Set([
  "the", "and", "for", "from", "payment", "pay", "paid", "fees", "fee", "beach", "kids", "kid", "childcare",
  "care", "daycare", "centre", "center", "invoice", "inv", "ref", "reference", "week", "weeks", "transfer",
  "online", "deposit", "bank", "mr", "mrs", "ms", "miss", "dr", "nz", "ltd", "limited", "trust", "family",
  "mum", "dad", "kindy", "preschool", "school", "term", "credit", "debit", "direct", "auto", "ap", "dc", "bp",
]);

function words(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
  return dp[a.length][b.length];
}

function close(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 4 || b.length < 4) return false;
  // Bank text often cuts names short ("WILLIAMSO"): a prefix counts when
  // it's most of the word, never a short stem ("test" ≠ "testfamily").
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (long.startsWith(short) && short.length >= 5 && short.length >= long.length * 0.6) return true;
  return editDistance(a, b) <= (Math.max(a.length, b.length) >= 7 ? 2 : 1);
}

/** Which of this family's names appear in the payment text. Surnames
 * shared with other families are reported separately by the caller. */
export function nameHits(text: string, family: FeeFamily): { payer: string[]; children: string[] } {
  const tw = words(text);
  const hit = (name: string) => words(name).filter((w) => tw.some((t) => close(w, t)));
  const payer = Array.from(new Set(hit(family.name)));
  // A child's surname is usually the payer's too — only count the parts of
  // a child's name that aren't already in the payer's name.
  const payerWords = new Set(words(family.name));
  const children = Array.from(new Set(family.childNames.flatMap(hit))).filter((w) => !payerWords.has(w));
  return { payer, children };
}

// ---------------------------------------------------------------------------
// Suggestions

/** Is this receipt something that belongs in the fees queue at all?
 * Money out and identifiable transfers between your own accounts never do. */
export function isCandidate(r: FeeReceipt): boolean {
  if (r.direction !== "in") return false;
  if (r.isTransfer) return false;
  if (r.amount <= 0) return false;
  const status = (r.xeroStatus ?? "").toUpperCase();
  // A deleted/voided Xero record only matters if it was already approved
  // (then it is flagged for re-checking) — otherwise there is nothing to do.
  if ((status === "DELETED" || status === "VOIDED") && r.state !== "approved") return false;
  return true;
}

/** All of a family's references, current and earlier. */
export function allReferences(f: Pick<FeeFamily, "reference" | "references">): string[] {
  return Array.from(new Set([...(f.references ?? []), ...(f.reference ? [f.reference] : [])].filter(Boolean)));
}

const refKey = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();

/**
 * The family whose child's-name reference a payment's reference (or
 * particulars) starts with — "OLIVER", "Oliver M fees", "oliver-m". BK
 * numbers are handled separately. Null when none fits, or when the best
 * fit belongs to more than one family.
 */
export function childNameReferenceHit(r: Pick<FeeReceipt, "reference" | "details">, families: FeeFamily[]): { family: FeeFamily; reference: string; old: boolean } | null {
  const texts = [r.reference, r.details].filter((t): t is string => Boolean(t && t.trim())).map(refKey);
  if (!texts.length) return null;
  let best: { family: FeeFamily; reference: string; old: boolean; len: number }[] = [];
  for (const f of families) {
    for (const ref of allReferences(f)) {
      if (/^BK\s?-?\d{4,6}$/i.test(ref.trim())) continue;
      const k = refKey(ref);
      if (!k) continue;
      // Word by word from the start: the first word exactly ("OLIVER"), later
      // ones may be cut short or spelled out ("M" fits "MARTIN"); or the
      // whole thing run together ("OLIVERM").
      const rw = k.split(" ");
      const fits = texts.some((t) => {
        const tw = t.split(" ");
        if (tw.length >= rw.length && tw[0] === rw[0] && rw.every((w, i) => i === 0 || tw[i].startsWith(w))) return true;
        return t.replace(/ /g, "") === k.replace(/ /g, "");
      });
      if (!fits) continue;
      const len = k.replace(/ /g, "").length;
      const hit = { family: f, reference: ref, old: f.reference !== ref, len };
      if (!best.length || len > best[0].len) best = [hit];
      else if (len === best[0].len && !best.some((b) => b.family.id === f.id)) best.push(hit);
    }
  }
  return best.length === 1 ? { family: best[0].family, reference: best[0].reference, old: best[0].old } : null;
}

export function suggestFamilies(r: FeeReceipt, families: FeeFamily[]): Suggestion[] {
  const text = receiptText(r);
  const refs = findFamilyReferences(text);
  const invNums = findInvoiceNumbers(text);
  const results = new Map<string, Suggestion>();
  const add = (familyId: string, level: MatchLevel, reason: string, invoiceIds: string[] = []) => {
    const rank = { strong: 3, likely: 2, possible: 1 } as const;
    const cur = results.get(familyId);
    if (!cur) {
      results.set(familyId, { familyId, level, reasons: [reason], preferredInvoiceIds: [...invoiceIds] });
      return;
    }
    if (rank[level] > rank[cur.level]) cur.level = level;
    if (!cur.reasons.includes(reason)) cur.reasons.push(reason);
    for (const id of invoiceIds) if (!cur.preferredInvoiceIds.includes(id)) cur.preferredInvoiceIds.push(id);
  };

  // 1. The family's own payment reference: a BK number (current or an older one).
  for (const ref of refs) {
    const fam = families.find((f) => allReferences(f).some((r) => r.toUpperCase() === ref));
    if (fam) add(fam.id, "strong", `Reference ${ref} is ${fam.name}'s payment reference`);
  }

  // 1b. A child's-name reference ("Oliver", "Oliver M") in the bank's
  // reference or particulars. Only the longest reference that fits counts
  // ("OLIVER M" is Oliver M's family, not Oliver's), and only if one family
  // has it. A suggestion only — a person still approves every match.
  const byName = childNameReferenceHit(r, families);
  if (byName) add(byName.family.id, "strong", `Reference “${byName.reference}” is ${byName.family.name}'s payment reference${byName.old ? " (an earlier one)" : ""}`);

  // 2. An Earlydesk invoice number.
  if (invNums.length) {
    for (const fam of families) {
      const inv = fam.openInvoices.filter((i) => {
        const n = invoiceSerial(i.number);
        return n !== null && invNums.includes(n);
      });
      for (const i of inv) add(fam.id, "strong", `Mentions invoice ${i.number} (${fam.name})`, [i.id]);
    }
  }

  // 3. Names — payer or child — in the bank text. On their own these are
  // only "possible"; with an amount that equals what that family owes
  // (one invoice, or the whole balance) they become "likely". A name shared
  // by more than one family is never enough to pick between them.
  const named = families
    .map((f) => ({ f, hits: nameHits(text, f) }))
    .filter(({ hits }) => hits.payer.length + hits.children.length > 0);
  // Payer-name hits need at least two words (first + surname) or a child
  // name; a lone surname shared by several families is too weak.
  const surnameOnly = (h: { payer: string[]; children: string[] }) => h.children.length === 0 && h.payer.length === 1;
  const strongNamed = named.filter(({ hits }) => !surnameOnly(hits));
  const pool = strongNamed.length ? strongNamed : named;
  for (const { f, hits } of pool) {
    const who = [
      hits.payer.length ? `payer name (${hits.payer.join(" ")})` : "",
      hits.children.length ? `child's name (${hits.children.join(", ")})` : "",
    ]
      .filter(Boolean)
      .join(" and ");
    const reason = `Bank text matches ${f.name}'s ${who}`;
    const exactInvoice = f.openInvoices.find((i) => sameAmount(i.owed, r.amount));
    const exactBalance = f.balance > 0 && sameAmount(f.balance, r.amount);
    const ambiguous = surnameOnly(hits) && pool.length > 1;
    if (!ambiguous && exactInvoice) {
      add(f.id, "likely", reason, [exactInvoice.id]);
      add(f.id, "likely", `Amount equals invoice ${exactInvoice.number} (${money(exactInvoice.owed)} owing)`, [exactInvoice.id]);
    } else if (!ambiguous && exactBalance) {
      add(f.id, "likely", reason);
      add(f.id, "likely", `Amount equals ${f.name}'s full balance (${money(f.balance)})`);
    } else {
      add(f.id, "possible", reason);
    }
  }

  // Amount-only hints are attached to families already suggested above,
  // never used to create a suggestion by themselves.
  for (const s of Array.from(results.values())) {
    const f = families.find((x) => x.id === s.familyId)!;
    const exact = f.openInvoices.find((i) => sameAmount(i.owed, r.amount));
    if (exact && !s.reasons.some((x) => x.startsWith("Amount equals")))
      s.reasons.push(`Amount equals invoice ${exact.number} (${money(exact.owed)} owing)`), s.preferredInvoiceIds.push(exact.id);
  }

  const rank = { strong: 3, likely: 2, possible: 1 } as const;
  return Array.from(results.values()).sort((a, b) => rank[b.level] - rank[a.level]);
}

/** The one family a receipt can go into "Suggested matches" for — or null
 * when there is no clear single answer (no hit, only weak hits, or two
 * families tied at the top level). */
export function topSuggestion(suggestions: Suggestion[]): Suggestion | null {
  const best = suggestions[0];
  if (!best || best.level === "possible") return null;
  const tied = suggestions.filter((s) => s.level === best.level);
  return tied.length === 1 ? best : null;
}

/** Families owing exactly this amount — shown as a hint ONLY, so the
 * reviewer knows why an amount-only payment wasn't suggested. */
export function amountOnlyHints(r: FeeReceipt, families: FeeFamily[]): FeeFamily[] {
  return families.filter((f) => f.openInvoices.some((i) => sameAmount(i.owed, r.amount)));
}

// ---------------------------------------------------------------------------
// Duplicates already recorded by hand

export function possibleManualDuplicates(r: FeeReceipt, records: ManualRecord[], familyId?: string | null): ManualRecord[] {
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86400000;
  return records
    .filter((m) => sameAmount(m.amount, r.amount))
    .filter((m) => Math.abs(day(m.date) - day(r.date)) <= (m.kind === "invoice" ? 21 : 10))
    .filter((m) => !familyId || !m.billPayerId || m.billPayerId === familyId)
    .sort((a, b) => Math.abs(day(a.date) - day(r.date)) - Math.abs(day(b.date) - day(r.date)));
}

// ---------------------------------------------------------------------------
// Views

export function receiptView(r: FeeReceipt, families: FeeFamily[]): ReceiptView {
  if (r.state === "approved") return r.needsRecheck ? "checking" : "approved";
  if (r.state === "not_fees") return isWinzReceipt(r) ? "winz" : "not_fees";
  if (!isCandidate(r)) return "excluded";
  return topSuggestion(suggestFamilies(r, families)) ? "suggested" : "checking";
}

// ---------------------------------------------------------------------------
// Allocation proposal + approval preview

export type AllocationLine = { invoiceId: string; amount: number };

/** Proposed split: invoices the payment points at first, then oldest
 * first. Never more than an invoice owes; anything left over is reported
 * separately (the reviewer decides: leave unallocated or keep as credit). */
export function proposeAllocation(
  amount: number,
  family: FeeFamily,
  preferredInvoiceIds: string[] = []
): { lines: AllocationLine[]; leftover: number } {
  const open = family.openInvoices.filter((i) => i.owed > CENT);
  const ordered = [
    ...preferredInvoiceIds.map((id) => open.find((i) => i.id === id)).filter((i): i is OpenInvoice => !!i),
    ...open
      .filter((i) => !preferredInvoiceIds.includes(i.id))
      .sort((a, b) => (a.dueDate ?? a.issuedDate).localeCompare(b.dueDate ?? b.issuedDate) || a.number.localeCompare(b.number)),
  ];
  let left = round2(amount);
  const lines: AllocationLine[] = [];
  for (const inv of ordered) {
    if (left <= CENT) break;
    const take = round2(Math.min(left, inv.owed));
    if (take > CENT) {
      lines.push({ invoiceId: inv.id, amount: take });
      left = round2(left - take);
    }
  }
  return { lines, leftover: left };
}

export type ApprovalPreview = {
  ok: boolean;
  problems: string[];
  allocated: number;
  credit: number;
  unallocated: number;
  balanceBefore: number;
  balanceAfter: number;
  invoices: { id: string; number: string; owedBefore: number; paying: number; owedAfter: number; fullyPaid: boolean }[];
};

/** Exactly what Approve match will do — checked the same way the database
 * function checks it, so the preview and the result can't disagree. */
export function previewApproval(
  amount: number,
  family: FeeFamily,
  lines: AllocationLine[],
  keepLeftoverAsCredit: boolean
): ApprovalPreview {
  const problems: string[] = [];
  const seen = new Set<string>();
  const invoices: ApprovalPreview["invoices"] = [];
  let allocated = 0;
  for (const line of lines) {
    if (!(line.amount > 0)) continue;
    const inv = family.openInvoices.find((i) => i.id === line.invoiceId);
    if (!inv) {
      problems.push("One of the chosen invoices isn't an open invoice for this family.");
      continue;
    }
    if (seen.has(inv.id)) problems.push(`Invoice ${inv.number} is listed twice.`);
    seen.add(inv.id);
    if (line.amount - inv.owed > CENT) problems.push(`${money(line.amount)} is more than invoice ${inv.number} still owes (${money(inv.owed)}).`);
    const paying = round2(line.amount);
    allocated = round2(allocated + paying);
    const owedAfter = round2(Math.max(0, inv.owed - paying));
    invoices.push({ id: inv.id, number: inv.number, owedBefore: inv.owed, paying, owedAfter, fullyPaid: owedAfter <= CENT });
  }
  if (allocated - amount > CENT) problems.push(`The invoice amounts add up to ${money(allocated)}, more than the payment (${money(amount)}).`);
  const leftover = round2(Math.max(0, amount - allocated));
  const credit = keepLeftoverAsCredit ? leftover : 0;
  const unallocated = keepLeftoverAsCredit ? 0 : leftover;
  if (allocated <= CENT && credit <= CENT) problems.push("Choose at least one invoice, or keep the payment as credit.");
  const balanceBefore = round2(family.balance);
  const balanceAfter = round2(balanceBefore - allocated - credit);
  return { ok: problems.length === 0, problems, allocated, credit, unallocated, balanceBefore, balanceAfter, invoices };
}

// ---------------------------------------------------------------------------
// Search + filters

export type ReceiptFilters = { q?: string; from?: string; to?: string; min?: number | null; max?: number | null };

export function receiptMatchesFilters(
  r: FeeReceipt,
  f: ReceiptFilters,
  familyNameFor: (r: FeeReceipt) => string[] = () => []
): boolean {
  if (f.from && r.date < f.from) return false;
  if (f.to && r.date > f.to) return false;
  if (f.min != null && r.amount < f.min - CENT) return false;
  if (f.max != null && r.amount > f.max + CENT) return false;
  const q = (f.q ?? "").trim().toLowerCase();
  if (!q) return true;
  const hay = [receiptText(r), ...familyNameFor(r), r.amount.toFixed(2)].join(" ").toLowerCase();
  return q.split(/\s+/).every((part) => hay.includes(part));
}

export function familyMatchesSearch(f: FeeFamily, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  const hay = [f.name, ...allReferences(f), ...f.childNames, ...f.openInvoices.map((i) => i.number)].join(" ").toLowerCase();
  return s.split(/\s+/).every((part) => hay.includes(part));
}

// ---------------------------------------------------------------------------
// Xero classification + change detection (used by the sync)

const INCOMING_TYPES = new Set(["RECEIVE", "RECEIVE-OVERPAYMENT", "RECEIVE-PREPAYMENT"]);
const TRANSFER_TYPES = new Set(["RECEIVE-TRANSFER", "SPEND-TRANSFER"]);

export function classifyBankTransactionType(type: string | null | undefined): { direction: "in" | "out"; isTransfer: boolean } {
  const t = (type ?? "").toUpperCase();
  if (TRANSFER_TYPES.has(t)) return { direction: t.startsWith("RECEIVE") ? "in" : "out", isTransfer: true };
  if (INCOMING_TYPES.has(t)) return { direction: "in", isTransfer: false };
  return { direction: "out", isTransfer: false };
}

/** Bank text that plainly describes moving money between your own accounts. */
export function looksLikeInternalTransfer(text: string): boolean {
  return /\b(internal transfer|transfer (from|to) (savings|cheque|business|online saver|call account))\b/i.test(text);
}

export function receiptFingerprint(x: {
  date: string;
  amount: number;
  status: string | null;
  reference: string | null;
  payerName: string | null;
  direction: string;
}): string {
  return [x.date, round2(x.amount).toFixed(2), (x.status ?? "").toUpperCase(), (x.reference ?? "").trim(), (x.payerName ?? "").trim(), x.direction].join("|");
}

/** Why an approved receipt needs another look after a sync, or null. */
export function changeReason(approvedFingerprint: string | null, current: { fingerprint: string; status: string | null } | null): string | null {
  if (!current) return "No longer found in Xero for this date range — it may have been deleted.";
  const status = (current.status ?? "").toUpperCase();
  if (status === "DELETED" || status === "VOIDED") return `Xero now shows this payment as ${status.toLowerCase()}.`;
  if (approvedFingerprint && approvedFingerprint !== current.fingerprint) {
    const [d1, a1] = approvedFingerprint.split("|");
    const [d2, a2] = current.fingerprint.split("|");
    if (a1 !== a2) return `The amount changed in Xero (was $${a1}, now $${a2}).`;
    if (d1 !== d2) return `The date changed in Xero (was ${d1}, now ${d2}).`;
    return "The payer or reference changed in Xero since it was approved.";
  }
  return null;
}
