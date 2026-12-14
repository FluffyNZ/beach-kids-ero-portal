import "server-only";
// The statement PDF and email for one family and quarter: the approved
// statement exactly as approved (from what was stored), or today's figures
// as a draft if nothing has been approved yet.
import { getFamilyStatement } from "@/lib/data/familyboost";
import { buildFamilyBoostPdf, statementPdfName, type StatementMeta } from "@/lib/familyboost/pdf";
import { renderFamilyBoostEmail } from "@/lib/email/familyboost-email";
import { storedFromRow, type StoredStatement } from "@/lib/familyboost/stored";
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
};

export function documentsFor(statement: FamilyStatement, centre: CentreDetails, meta: StatementMeta, opts: { test?: boolean; stored?: StoredStatement | null } = {}): FamilyBoostDocuments {
  return {
    statement,
    centre,
    stored: opts.stored ?? null,
    pdf: buildFamilyBoostPdf(statement, centre, meta),
    filename: statementPdfName(statement, meta),
    email: renderFamilyBoostEmail({
      greeting: statement.caregiver.name.trim().split(/\s+/)[0] ?? "",
      quarterLabel: statement.quarter.label,
      net: statement.net,
      phone: centre.phone,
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
  if (found.row.stored) return storedDocuments(found.row.stored, opts);
  return documentsFor(found.statement, found.data.centre, { number: null, issued: null }, opts);
}
