import "server-only";
// The statement PDF and email for one family and quarter (preview, download and test send now; sending in stage 5c).
import { getFamilyStatement } from "@/lib/data/familyboost";
import { buildFamilyBoostPdf, statementPdfName, type StatementMeta } from "@/lib/familyboost/pdf";
import { renderFamilyBoostEmail } from "@/lib/email/familyboost-email";
import { createClient } from "@/lib/supabase/server";

export async function buildFamilyBoostDocuments(quarterKey: string, billPayerId: string, opts: { meta?: StatementMeta; test?: boolean; client?: ReturnType<typeof createClient> } = {}) {
  const found = await getFamilyStatement(quarterKey, billPayerId, opts.client);
  if (!found) return null;
  const { statement, data } = found;
  const meta = opts.meta ?? { number: null, issued: null };
  const pdf = buildFamilyBoostPdf(statement, data.centre, meta);
  const email = renderFamilyBoostEmail({
    greeting: statement.caregiver.name.trim().split(/\s+/)[0] ?? "",
    quarterLabel: statement.quarter.label,
    net: statement.net,
    phone: data.centre.phone,
    centreName: data.centre.name,
    test: opts.test,
  });
  return { statement, centre: data.centre, ended: data.ended, pdf, filename: statementPdfName(statement, meta), email };
}
