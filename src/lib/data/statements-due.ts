import "server-only";
import { createClient } from "@/lib/supabase/server";
import { STATEMENT_TEMPLATE_KEY } from "@/lib/data/finance-hub";
import { statementsDue, type StatementDue } from "@/lib/finance/statements-due";
import { nzTodayDateString } from "@/lib/utils";

/** Families due a statement under their own setting. Reads only. */
export async function getStatementsDue(today: string = nzTodayDateString()): Promise<StatementDue[]> {
  const db = createClient() as any;
  const prefs = await db.from("family_billing_preferences").select("bill_payer_id, statement_frequency").in("statement_frequency", ["weekly", "fortnightly", "monthly"]);
  if (prefs.error) throw new Error(prefs.error.message);
  const rows = (prefs.data ?? []) as Array<{ bill_payer_id: string; statement_frequency: string }>;
  if (!rows.length) return [];
  const ids = rows.map((r) => r.bill_payer_id);
  const [payers, sent] = await Promise.all([
    db.from("bill_payers").select("id, full_name, email").in("id", ids),
    db.from("email_messages").select("bill_payer_id, sent_at").eq("template_key", STATEMENT_TEMPLATE_KEY).eq("status", "sent").in("bill_payer_id", ids),
  ]);
  if (payers.error) throw new Error(payers.error.message);
  const nzDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland" }).format(new Date(iso));
  const last = new Map<string, string>();
  for (const s of (sent.data ?? []) as any[]) if (s.sent_at) { const d = nzDay(s.sent_at); if (!last.has(s.bill_payer_id) || d > last.get(s.bill_payer_id)!) last.set(s.bill_payer_id, d); }
  const byId = new Map(((payers.data ?? []) as any[]).map((p) => [p.id, p]));
  return statementsDue(rows.filter((r) => byId.has(r.bill_payer_id)).map((r) => ({ id: r.bill_payer_id, name: byId.get(r.bill_payer_id).full_name ?? "Family", email: byId.get(r.bill_payer_id).email ?? null, frequency: r.statement_frequency, lastSent: last.get(r.bill_payer_id) ?? null })), today);
}
