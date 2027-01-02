import "server-only";
// The statement PDF and email for one family and quarter: the approved
// statement exactly as approved (from what was stored), or today's figures
// as a draft if nothing has been approved yet.
import { getFamilyStatement } from "@/lib/data/familyboost";
import { buildFamilyBoostPdf, statementPdfName, type StatementMeta } from "@/lib/familyboost/pdf";
import { renderFamilyBoostEmail } from "@/lib/email/familyboost-email";
import { storedFromRow, type StoredStatement } from "@/lib/familyboost/stored";
import { lastCompleted, quarterOf, type Quarter } from "@/lib/familyboost/quarters";
import { getBillingSettings } from "@/lib/invoices/billing-settings";
import { addDays, nzTodayDateString } from "@/lib/utils";
import type { CentreDetails, FamilyStatement } from "@/lib/familyboost/statement";
import { createClient } from "@/lib/supabase/server";

type Client = ReturnType<typeof createClient>;

export type FamilyBoostDocuments = {
  statement: FamilyStatement;
  centre: CentreDetails;
  stored: StoredStatement | null;
  pdf: Uint8Array;
  filename: string;
  email: ReturnType<typeof renderFamilyBoostEmail>;
  /** The family account's address today (only when looked up for a family). */
  to?: string | null;
};

export function documentsFor(statement: FamilyStatement, centre: CentreDetails, meta: StatementMeta, opts: { test?: boolean; stored?: StoredStatement | null } = {}): FamilyBoostDocuments {
  return {
    statement,
    centre,
    stored: opts.stored ?? null,
    pdf: buildFamilyBoostPdf(statement, centre, meta),
    filename: statementPdfName(statement, meta),
    email: renderFamilyBoostEmail({
      caregiver: statement.caregiver.name,
      quarter: statement.quarter,
      older: statement.quarter.end < lastCompleted(nzTodayDateString()).start,
      centreName: centre.name,
      test: opts.test,
      replaces: meta.replaces ?? null,
    }),
  };
}

/** An approved statement, exactly as it was approved. */
export function storedDocuments(st: StoredStatement, opts: { test?: boolean } = {}): FamilyBoostDocuments {
  return documentsFor(st.snapshot.statement, st.snapshot.centre, { number: st.number, issued: st.issuedDate, replaces: st.snapshot.replacesNumber }, { ...opts, stored: st });
}

export async function buildFamilyBoostDocuments(quarterKey: string, billPayerId: string, opts: { test?: boolean; statementId?: string; client?: Client } = {}): Promise<FamilyBoostDocuments | null> {
  if (opts.statementId) {
    const supabase = opts.client ?? createClient();
    const { data } = await (supabase.from("familyboost_statements") as any).select("*").eq("id", opts.statementId).maybeSingle();
    return data && data.bill_payer_id === billPayerId ? storedDocuments(storedFromRow(data), opts) : null;
  }
  const found = await getFamilyStatement(quarterKey, billPayerId, opts.client);
  if (!found) return null;
  const docs = found.row.stored ? storedDocuments(found.row.stored, opts) : documentsFor(found.statement, found.data.centre, { number: null, issued: null }, opts);
  return { ...docs, to: found.row.email };
}

export type FamilyBoostExample = "standard" | "generic" | "older" | "correction";

/** A made-up family, for looking at the email and PDF without opening a real one. */
export async function exampleDocuments(quarter: Quarter, example: FamilyBoostExample, opts: { test?: boolean } = {}): Promise<FamilyBoostDocuments> {
  const s = await getBillingSettings();
  const centre: CentreDetails = { name: s.centreName, address: s.address, licenceNumber: s.licenceNumber, gstRegistered: s.gstRegistered, gstNumber: s.gstNumber, email: s.email, phone: s.phone };
  // "Older": the quarter before the last finished one.
  const q = example === "older" ? quarterOf(addDays(lastCompleted(nzTodayDateString()).start, -1)) : quarter;
  const child = (childName: string, fees: number, discounts: number, winz: number) => ({ childKey: childName, childName, fees, discounts, winz, subsidies: discounts + winz, net: fees - discounts - winz, weeks: 12, lines: [] });
  const children = [child("Mia Ellis (example)", 720, 0, 180), child("Luca Ellis (example)", 480, 60, 0)];
  const sum = (f: (c: (typeof children)[number]) => number) => children.reduce((n, c) => n + f(c), 0);
  const statement: FamilyStatement = {
    quarter: q,
    billPayerId: "example",
    caregiver: { name: example === "generic" ? "" : "Sam Ellis (example)", email: null, address: null, reference: null },
    children,
    fees: sum((c) => c.fees),
    discounts: sum((c) => c.discounts),
    winz: sum((c) => c.winz),
    subsidies: sum((c) => c.subsidies),
    net: sum((c) => c.net),
    issues: [],
    status: "ready",
  };
  const seq = q.key.replace("-", "");
  return documentsFor(statement, centre, example === "correction" ? { number: `FB-${seq}-0000-2`, issued: nzTodayDateString(), replaces: `FB-${seq}-0000` } : { number: null, issued: null }, opts);
}
