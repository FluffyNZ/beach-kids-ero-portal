"use server";

// FamilyBoost statements: send yourself a test (stage 5b). Approving,
// scheduling and sending to families come in stage 5c.

import { managementOnly } from "@/lib/data/profiles";
import { buildFamilyBoostDocuments } from "@/lib/familyboost/documents";
import { getInvoiceFromAddress, getResendClient } from "@/lib/email/resend-client";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { toBase64 } from "@/lib/invoices/pdf";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getFamilyBoostQuarter } from "@/lib/data/familyboost";
import { deliverFamilyBoostStatement } from "@/lib/familyboost/deliver";
import { baseNumber, nextSeq, statementNumber, type StatementSnapshot } from "@/lib/familyboost/stored";

export type FamilyBoostTestResult = { success: true; to: string } | { success: false; error: string };

/** The exact email and PDF a family would get (marked [Test] and Draft), to an authorised test address only. Nothing is recorded against the family. */
export async function sendFamilyBoostTest(quarterKey: string, billPayerId: string, to: string): Promise<FamilyBoostTestResult> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  const address = to.trim().toLowerCase();
  const allowed = await getAuthorisedTestAddresses();
  if (!address || !allowed.includes(address)) return { success: false, error: `${to || "That address"} isn't an authorised test address. Choose one from the list.` };
  const docs = await buildFamilyBoostDocuments(quarterKey, billPayerId, { test: true });
  if (!docs) return { success: false, error: "There's no statement for that family this quarter." };
  try {
    const { data, error } = await getResendClient().emails.send({
      from: getInvoiceFromAddress(),
      to: [address],
      subject: docs.email.subject,
      html: docs.email.html,
      text: docs.email.text,
      attachments: [{ filename: docs.filename, content: toBase64(docs.pdf) }],
      tags: [{ name: "earlydesk_test", value: "true" }],
    });
    if (error || !data?.id) return { success: false, error: `The test wasn't sent: ${error?.message ?? "no confirmation from the email service"}. Nothing was sent to the family.` };
  } catch (err) {
    return { success: false, error: `The test wasn't sent: ${err instanceof Error ? err.message : String(err)}. Nothing was sent to the family.` };
  }
  return { success: true, to: address };
}

// ---------------------------------------------------------------------------
// Stage 5c: approve, schedule and send
// ---------------------------------------------------------------------------

export type FamilyBoostBulkResult = {
  ok: boolean;
  message: string;
  done: Array<{ family: string; number: string }>;
  skipped: Array<{ family: string; reason: string }>;
};

const NOT_READY_0108 = "Approving and sending FamilyBoost statements needs the 0108 update in Supabase first. Nothing was changed.";
const MAX = 200;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/**
 * Approves the ticked families' statements: each gets a statement number
 * and is kept exactly as it is now. Only once the quarter has ended, and
 * only statements with nothing to sort out. A family whose approved (or
 * sent) statement no longer matches the figures gets a corrected version
 * that replaces it.
 */
export async function approveFamilyBoostStatements(quarterKey: string, billPayerIds: string[]): Promise<FamilyBoostBulkResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, message: refused, done: [], skipped: [] };
  const ids = Array.from(new Set(billPayerIds.filter(Boolean))).slice(0, MAX);
  if (!ids.length) return { ok: false, message: "Tick at least one family.", done: [], skipped: [] };
  const supabase = createClient();
  const data = await getFamilyBoostQuarter(quarterKey, { client: supabase });
  if (!data) return { ok: false, message: "Choose a quarter.", done: [], skipped: [] };
  if (!data.storedReady) return { ok: false, message: NOT_READY_0108, done: [], skipped: [] };
  if (!data.ended) return { ok: false, message: `Statements can only be approved once the quarter has ended (after ${data.quarter.end.split("-").reverse().join("/")}). You can preview and test them now.`, done: [], skipped: [] };
  const { data: auth } = await supabase.auth.getUser();
  const me = auth?.user?.id ?? null;
  const today = data.today;
  const done: FamilyBoostBulkResult["done"] = [];
  const skipped: FamilyBoostBulkResult["skipped"] = [];
  const { data: numbers } = await (supabase.from("familyboost_statements") as any).select("statement_number").eq("quarter_key", data.quarter.key);
  const used: string[] = ((numbers ?? []) as any[]).map((r) => r.statement_number);

  for (const id of ids) {
    const row = data.rows.find((r) => r.billPayerId === id);
    const name = row?.current?.caregiver.name ?? row?.stored?.snapshot.statement.caregiver.name ?? "Family";
    const cur = row?.current;
    if (!row || !cur) {
      skipped.push({ family: name, reason: "No charges this quarter." });
      continue;
    }
    if (row.stored && !row.changed) {
      skipped.push({ family: name, reason: `Already ${row.stored.status === "sent" ? "sent" : "approved"} (${row.stored.number}).` });
      continue;
    }
    if (cur.status !== "ready") {
      skipped.push({ family: name, reason: cur.status === "no_fees" ? "No fees to claim." : `Something to sort out first: ${cur.issues.filter((i) => i.level === "block").map((i) => i.text).join(" ")}` });
      continue;
    }
    const amounts = { fees: cur.fees, subsidies: cur.subsidies, net: cur.net };
    if (row.stored) {
      // A corrected version, replacing the one approved or sent before.
      const number = statementNumber(data.quarter.key, Number(baseNumber(row.stored.number).slice(-4)), row.stored.version + 1);
      const snapshot: StatementSnapshot = { v: 1, statement: cur, centre: data.centre, replacesNumber: row.stored.number };
      const { error } = await (supabase as any).rpc("familyboost_issue_correction", { p_old: row.stored.id, p_number: number, p_issued: today, p_fees: amounts.fees, p_subsidies: amounts.subsidies, p_net: amounts.net, p_snapshot: snapshot, p_by: me });
      if (error) skipped.push({ family: name, reason: `Couldn't save the corrected statement: ${error.message}` });
      else done.push({ family: name, number });
      continue;
    }
    let saved: string | null = null;
    let lastError = "";
    for (let tries = 0; tries < 5 && !saved; tries++) {
      const number = statementNumber(data.quarter.key, nextSeq(used, data.quarter.key));
      const { error } = await (supabase.from("familyboost_statements") as any).insert({
        quarter_key: data.quarter.key,
        quarter_start: data.quarter.start,
        quarter_end: data.quarter.end,
        bill_payer_id: id,
        statement_number: number,
        version: 1,
        status: "approved",
        issued_date: today,
        fees: amounts.fees,
        subsidies: amounts.subsidies,
        net_fees: amounts.net,
        snapshot: { v: 1, statement: cur, centre: data.centre, replacesNumber: null } satisfies StatementSnapshot,
        approved_by: me,
        send_attempts: 0,
        scheduled_for: null,
        send_claimed_at: null,
        last_send_error: null,
        sent_at: null,
      });
      used.push(number);
      if (!error) saved = number;
      else if (error.code !== "23505") {
        lastError = error.message;
        break;
      } else lastError = "Another statement was approved at the same moment.";
      // 23505 on the "one current statement" rule: someone approved it just now.
      if (error && /familyboost_statements_current/.test(error.message)) break;
    }
    if (saved) done.push({ family: name, number: saved });
    else skipped.push({ family: name, reason: `Not approved: ${lastError}` });
  }
  revalidatePath("/finances/familyboost");
  const parts = [`${plural(done.length, "statement")} approved.`];
  if (skipped.length) parts.push(`${skipped.length} not approved.`);
  return { ok: skipped.length === 0, message: parts.join(" "), done, skipped };
}

/** Schedules (or, with null, unschedules) the ticked families' approved statements. */
export async function scheduleFamilyBoostStatements(quarterKey: string, billPayerIds: string[], whenIso: string | null): Promise<FamilyBoostBulkResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, message: refused, done: [], skipped: [] };
  const ids = Array.from(new Set(billPayerIds.filter(Boolean))).slice(0, MAX);
  if (!ids.length) return { ok: false, message: "Tick at least one family.", done: [], skipped: [] };
  if (whenIso && (Number.isNaN(new Date(whenIso).getTime()) || new Date(whenIso).getTime() < Date.now() - 60_000)) return { ok: false, message: "Choose a time in the future.", done: [], skipped: [] };
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  const { data, error } = await (supabase.from("familyboost_statements") as any)
    .update({ scheduled_for: whenIso, scheduled_by: whenIso ? auth?.user?.id ?? null : null, last_send_error: null })
    .eq("quarter_key", quarterKey)
    .in("bill_payer_id", ids)
    .eq("status", "approved")
    .select("statement_number, snapshot");
  if (error) return { ok: false, message: error.code === "42P01" ? NOT_READY_0108 : `Couldn't save: ${error.message}`, done: [], skipped: [] };
  const done = ((data ?? []) as any[]).map((r) => ({ family: r.snapshot?.statement?.caregiver?.name ?? "", number: r.statement_number }));
  const skippedCount = ids.length - done.length;
  revalidatePath("/finances/familyboost");
  const when = whenIso ? new Intl.DateTimeFormat("en-NZ", { timeZone: "Pacific/Auckland", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(whenIso)) : "";
  return {
    ok: true,
    message: `${plural(done.length, "statement")} ${whenIso ? `scheduled for ${when}` : "unscheduled"}.${skippedCount ? ` ${skippedCount} not approved (or already sent), so left as they are.` : ""}`,
    done,
    skipped: [],
  };
}

/** Sends the ticked families' approved statements now (failed ones are retried). */
export async function sendFamilyBoostStatements(quarterKey: string, billPayerIds: string[]): Promise<FamilyBoostBulkResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, message: refused, done: [], skipped: [] };
  const ids = Array.from(new Set(billPayerIds.filter(Boolean))).slice(0, MAX);
  if (!ids.length) return { ok: false, message: "Tick at least one family.", done: [], skipped: [] };
  const supabase = createClient();
  const { data, error } = await (supabase.from("familyboost_statements") as any).select("id, bill_payer_id, snapshot").eq("quarter_key", quarterKey).in("bill_payer_id", ids).eq("status", "approved");
  if (error) return { ok: false, message: error.code === "42P01" ? NOT_READY_0108 : `Couldn't load: ${error.message}`, done: [], skipped: [] };
  const rows = (data ?? []) as any[];
  const done: FamilyBoostBulkResult["done"] = [];
  const skipped: FamilyBoostBulkResult["skipped"] = [];
  for (const id of ids) if (!rows.some((r) => r.bill_payer_id === id)) skipped.push({ family: "", reason: "Not approved yet (or already sent)." });
  for (const r of rows) {
    const d = await deliverFamilyBoostStatement(supabase, r.id, { retryFailed: true });
    if (d.outcome === "sent") done.push({ family: d.family, number: d.number });
    else skipped.push({ family: d.family, reason: d.reason ?? "Not sent." });
  }
  revalidatePath("/finances/familyboost");
  revalidatePath("/email/history");
  const parts = [`${plural(done.length, "statement")} sent.`];
  if (skipped.length) parts.push(`${skipped.length} not sent.`);
  return { ok: skipped.length === 0, message: parts.join(" "), done, skipped: skipped.filter((s) => s.family || s.reason) };
}
