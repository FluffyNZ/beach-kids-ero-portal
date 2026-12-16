// Finance → Match expenses: suggestions only. Pure and client-safe.
//
// A suggestion comes from the Xero account the transaction is already coded
// to (or, for drawings, the payee Xero records). It is never a decision:
// every expense is approved or excluded by a person.

import type { XeroLine } from "@/lib/xero/client";

export type ExcludeType = "transfer" | "financing" | "drawings" | "tax" | "refund" | "duplicate" | "personal" | "other";

export const EXCLUDE_TYPES: Array<{ key: ExcludeType; label: string; hint: string }> = [
  { key: "transfer", label: "Transfer between accounts", hint: "Money moved to another of the centre's own accounts." },
  { key: "financing", label: "Loan or financing", hint: "Loan repayments, finance facilities, related-party funding." },
  { key: "drawings", label: "Owner drawings", hint: "Money taken by the owners." },
  { key: "tax", label: "GST or income tax", hint: "Tax paid to IRD that isn't a centre running cost." },
  { key: "refund", label: "Refund to a family", hint: "Fees paid back; recorded against income, not spending." },
  { key: "duplicate", label: "Duplicate", hint: "The same money already recorded elsewhere." },
  { key: "personal", label: "Personal, not the centre's", hint: "Paid from the account but not a centre cost." },
  { key: "other", label: "Other", hint: "Explain in the reason." },
];

export function excludeLabel(t: string | null | undefined): string {
  return EXCLUDE_TYPES.find((x) => x.key === t)?.label ?? "Excluded";
}

/** Xero account code → Earlydesk category name. Codes from Beach Kids'
 * chart of accounts; anything not listed gets no suggestion. */
const ACCOUNT_CATEGORY: Array<[RegExp, string]> = [
  [/^(5140|5790|7450(\/\d+)?)$/, "Wages and salaries"],
  [/^(5142(\/\d+)?|5705|5706|5724|5227|5787|5268)$/, "Employment costs"],
  [/^(5772|5770|5275|5207|5277|5745|5228|5777)$/, "Rent and property"],
  [/^(5220|5785)$/, "Electricity and utilities"],
  [/^(5208|5065|5070)$/, "Consumables"],
  [/^5270$/, "Repairs and maintenance"],
  [/^(5718|5775)$/, "Professional development"],
  [/^(5780|5735|5721|5260|5756)$/, "Software and subscriptions"],
  [/^(5760|5757|5810|7551|5240|5730|5110|5230)$/, "Administration"],
  [/^5205$/, "Marketing"],
  [/^5740$/, "Insurance"],
  [/^(5264|5710|5712|5720|5748|5750|5850|5130)$/, "Professional services"],
  [/^5725(\/\d+)?$/, "Events and celebrations"],
  [/^(5250|5755|8330|8335|8350|8360|8370|8380)$/, "Capital purchases"],
  [/^(8230|7500|7550|5728|5752|5727|5834)$/, "Tax and statutory payments"],
];

/** Xero accounts that mean "not a centre expense". */
const ACCOUNT_EXCLUDE: Array<[RegExp, ExcludeType]> = [
  [/^(9100|9101)\//, "drawings"],
  [/^(8238|8010|8014|8018|8020|8502)$/, "transfer"],
  [/^(8810|8820|8830|8860|8880|8890)(\/\d+)?$/, "financing"],
  [/^(8235|8236|8240)$/, "financing"],
  [/^8190\//, "tax"],
];

export type Suggestion =
  | { kind: "category"; name: string; from: string }
  | { kind: "exclude"; type: ExcludeType; from: string }
  | { kind: "mixed"; accounts: string[] }
  | null;

function accountLabel(l: Pick<XeroLine, "account_code" | "account_name">): string {
  return [l.account_code, l.account_name].filter(Boolean).join(" ");
}

/** The suggestion for one bank transaction. */
export function suggestFor(input: { lines: XeroLine[] | null | undefined; payee: string | null | undefined }): Suggestion {
  const payee = (input.payee ?? "").trim().toLowerCase();
  if (payee === "drawings") return { kind: "exclude", type: "drawings", from: "Payee “Drawings” in Xero" };
  const lines = (input.lines ?? []).filter((l) => l.account_code);
  if (lines.length === 0) return null;
  const codes = Array.from(new Set(lines.map((l) => String(l.account_code))));
  const pick = (code: string): Suggestion => {
    const line = lines.find((l) => l.account_code === code)!;
    for (const [re, type] of ACCOUNT_EXCLUDE) if (re.test(code)) return { kind: "exclude", type, from: `Xero account ${accountLabel(line)}` };
    for (const [re, name] of ACCOUNT_CATEGORY) if (re.test(code)) return { kind: "category", name, from: `Xero account ${accountLabel(line)}` };
    return null;
  };
  if (codes.length === 1) return pick(codes[0]);
  const each = codes.map(pick);
  const same = each.every((x) => x && JSON.stringify({ ...x, from: "" }) === JSON.stringify({ ...each[0], from: "" }));
  if (same && each[0]) return { ...each[0], from: `${codes.length} Xero lines, all ${each[0].kind === "category" ? each[0].name : excludeLabel((each[0] as any).type)}` } as Suggestion;
  return { kind: "mixed", accounts: codes.map((c) => accountLabel(lines.find((l) => l.account_code === c)!)) };
}

export function suggestionText(s: Suggestion): string {
  if (!s) return "No suggestion";
  if (s.kind === "category") return s.name;
  if (s.kind === "exclude") return `Exclude: ${excludeLabel(s.type)}`;
  return `${s.accounts.length} Xero accounts`;
}

/** The Xero account(s) as shown in the list. */
export function xeroAccountText(lines: XeroLine[] | null | undefined): string | null {
  const codes = Array.from(new Map((lines ?? []).filter((l) => l.account_code).map((l) => [l.account_code, accountLabel(l)])).values());
  if (codes.length === 0) return null;
  return codes.length === 1 ? codes[0] : `${codes[0]} +${codes.length - 1} more`;
}

/** GST on a transaction from Xero's own tax figures, or null when Xero
 * didn't say (never estimated). */
export function gstOf(x: { totalTax: number | null; lines: XeroLine[] | null | undefined }): number | null {
  if (x.totalTax !== null && x.totalTax !== undefined) return Math.round(x.totalTax * 100) / 100;
  if (!x.lines || x.lines.length === 0) return null;
  return Math.round(x.lines.reduce((s, l) => s + (l.tax_amount || 0), 0) * 100) / 100;
}
