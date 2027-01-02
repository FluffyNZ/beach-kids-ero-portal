"use server";

// FamilyBoost statements: preview the email, send yourself a test, approve,
// schedule and send. What can be sent is decided in one place
// (src/lib/familyboost/groups.ts and deliver.ts), never here.

import { managementOnly } from "@/lib/data/profiles";
import { buildFamilyBoostDocuments, exampleDocuments, type FamilyBoostExample } from "@/lib/familyboost/documents";
import { lastCompleted, quarterByKey } from "@/lib/familyboost/quarters";
import { nzTodayDateString } from "@/lib/utils";
import { getInvoiceFromAddress, getResendClient } from "@/lib/email/resend-client";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { toBase64 } from "@/lib/invoices/pdf";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getFamilyBoostQuarter } from "@/lib/data/familyboost";
import { checkToSend, deliverFamilyBoostStatement } from "@/lib/familyboost/deliver";
import { notLoaded, sendState } from "@/lib/familyboost/groups";
import { baseNumber, nextSeq, statementNumber, storedFromRow, type StatementSnapshot } from "@/lib/familyboost/stored";
import { checkScheduleTime, formatNzDateTime } from "@/lib/nz-time";

export type FamilyBoostTestResult = { success: true; to: string } | { success: false; error: string };

export type FamilyBoostPreview = {
  subject: string;
  preheader: string;
  html: string;
  text: string;
  /** Who it would go to; null for an example or a family with no address. */
  to: string | null;
  label: string;
  filename: string;
  pdfHref: string;
};

/**
 * The email as it would be sent, without sending anything: the same code makes
 * both. With a family it's theirs (the approved one, or today's draft); without
 * one it's a made-up example.
 */
export async function previewFamilyBoostEmail(input: { quarterKey?: string; billPayerId?: string; example?: FamilyBoostExample }): Promise<{ ok: true; preview: FamilyBoostPreview } | { ok: false; error: string }> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const quarter = (input.quarterKey && quarterByKey(input.quarterKey)) || lastCompleted(nzTodayDateString());
  const example = input.example ?? "standard";
  const docs = input.billPayerId ? await buildFamilyBoostDocuments(quarter.key, input.billPayerId) : await exampleDocuments(quarter, example);
  if (!docs) return { ok: false, error: "There's no statement for that family this quarter." };
  return {
    ok: true,
    preview: {
      subject: docs.email.subject,
      preheader: docs.email.preheader,
      html: docs.email.html,
      text: docs.email.text,
      to: input.billPayerId ? docs.to ?? null : null,
      label: input.billPayerId ? docs.stored?.number ?? "Draft, numbered when approved" : "Example family and fees",
      filename: docs.filename,
      pdfHref: input.billPayerId
        ? `/finances/familyboost/statement?quarter=${quarter.key}&family=${encodeURIComponent(input.billPayerId)}`
        : `/finances/familyboost/statement?quarter=${quarter.key}&example=${example}`,
    },
  };
}

/** The exact email and PDF a family would get (marked [Test] and Draft), to an authorised test address only. Nothing is recorded against the family. */
export async function sendFamilyBoostTest(quarterKey: string, billPayerId: string | null, to: string, example: FamilyBoostExample = "standard"): Promise<FamilyBoostTestResult> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  const address = to.trim().toLowerCase();
  const allowed = await getAuthorisedTestAddresses();
  if (!address || !allowed.includes(address)) return { success: false, error: `${to || "That address"} isn't an authorised test address. Choose one from the list.` };
  const quarter = quarterByKey(quarterKey) ?? lastCompleted(nzTodayDateString());
  const docs = billPayerId ? await buildFamilyBoostDocuments(quarterKey, billPayerId, { test: true }) : await exampleDocuments(quarter, example, { test: true });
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
 * sent) statement no longer matches gets a corrected version that replaces
 * it. `checked`: families whose split across two quarters someone has looked
 * at and said is right. Nothing is emailed.
 */
export async function approveFamilyBoostStatements(quarterKey: string, billPayerIds: string[], checked: string[] = []): Promise<FamilyBoostBulkResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, message: refused, done: [], skipped: [] };
  const ids = Array.from(new Set(billPayerIds.filter(Boolean))).slice(0, MAX);
  if (!ids.length) return { ok: false, message: "Tick at least one family.", done: [], skipped: [] };
  const supabase = createClient();
  const data = await getFamilyBoostQuarter(quarterKey, { client: supabase });
  if (!data) return { ok: false, message: "Choose a quarter.", done: [], skipped: [] };
  if (!data.storedReady) return { ok: false, message: NOT_READY_0108, done: [], skipped: [] };
  if (!data.ended) return { ok: false, message: `Statements can only be approved once the quarter has ended (after ${data.quarter.end.split("-").reverse().join("/")}). You can preview and test them now.`, done: [], skipped: [] };
  const unread = notLoaded(data.loaded);
  if (unread) return { ok: false, message: `${unread} Nothing was approved.`, done: [], skipped: [] };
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
    // A new email address on its own doesn't change the statement: it's confirmed, not corrected.
    const corrected = row.changes.filter((c) => c.kind !== "email");
    if (row.stored && !corrected.length) {
      skipped.push({ family: name, reason: row.changes.length ? "Only the email address has changed. Confirm the new address instead." : `Already ${row.stored.status === "sent" ? "sent" : "approved"} (${row.stored.number}).` });
      continue;
    }
    if (row.stored?.status === "approved" && ["sending", "unconfirmed"].includes(sendState(row.stored, new Date()))) {
      skipped.push({ family: name, reason: `${row.stored.number} may already be on its way. Sort that out first.` });
      continue;
    }
    if (row.optedOut && !row.stored) {
      skipped.push({ family: name, reason: "FamilyBoost statements are switched off in their Billing & payment settings." });
      continue;
    }
    const blocking = cur.issues.filter((i) => i.level === "block" || (i.level === "confirm" && !checked.includes(id)));
    if (blocking.length) {
      skipped.push({ family: name, reason: `Something to sort out first: ${blocking.map((i) => i.text).join(" ")}` });
      continue;
    }
    if (Math.round(cur.net * 100) <= 0) {
      skipped.push({ family: name, reason: "No net fees this quarter." });
      continue;
    }
    const looked = cur.issues.filter((i) => i.level === "confirm").map((i) => i.text);
    const amounts = { fees: cur.fees, subsidies: cur.subsidies, net: cur.net };
    if (row.stored) {
      // A corrected version, replacing the one approved or sent before.
      const number = statementNumber(data.quarter.key, Number(baseNumber(row.stored.number).slice(-4)), row.stored.version + 1);
      const snapshot: StatementSnapshot = { v: 1, statement: cur, centre: data.centre, replacesNumber: row.stored.number, ...(looked.length ? { checked: looked } : {}) };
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
        snapshot: { v: 1, statement: cur, centre: data.centre, replacesNumber: null, ...(looked.length ? { checked: looked } : {}) } satisfies StatementSnapshot,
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

const NEEDS_0168 = "Confirming a new address needs the 0168 update in Supabase first. Nothing was changed.";
const loadRows = (supabase: any, quarterKey: string, ids: string[]) => supabase.from("familyboost_statements").select("*").eq("quarter_key", quarterKey).in("bill_payer_id", ids).eq("status", "approved");

/** The family's email address has changed since approval: someone has looked at the new one and it's right. The statement itself doesn't change. */
export async function confirmFamilyBoostRecipient(quarterKey: string, billPayerId: string, email: string): Promise<FamilyBoostBulkResult> {
  const none = { done: [], skipped: [] };
  const refused = await managementOnly();
  if (refused) return { ok: false, message: refused, ...none };
  const supabase = createClient();
  const { data: payer } = await supabase.from("bill_payers").select("email, full_name").eq("id", billPayerId).maybeSingle();
  const now = (payer as any)?.email?.trim() ?? "";
  if (!now || now.toLowerCase() !== email.trim().toLowerCase()) return { ok: false, message: "That isn't the address on the family account any more. Refresh and check again.", ...none };
  const { data: auth } = await supabase.auth.getUser();
  const { data, error } = await (supabase.from("familyboost_statements") as any)
    .update({ recipient_email: now, recipient_confirmed_at: new Date().toISOString(), recipient_confirmed_by: auth?.user?.id ?? null })
    .eq("quarter_key", quarterKey)
    .eq("bill_payer_id", billPayerId)
    .eq("status", "approved")
    .select("statement_number");
  if (error) return { ok: false, message: /recipient_/.test(error.message) ? NEEDS_0168 : `Couldn't save: ${error.message}`, ...none };
  if (!data?.length) return { ok: false, message: "There's no approved statement waiting for that family.", ...none };
  revalidatePath("/finances/familyboost");
  return { ok: true, message: `${data[0].statement_number} will go to ${now}.`, done: [{ family: (payer as any).full_name, number: data[0].statement_number }], skipped: [] };
}

/** Schedules approved statements for a New Zealand date and time. Each has to pass the same checks as sending it now, and is checked again when its time comes. */
export async function scheduleFamilyBoostStatements(quarterKey: string, billPayerIds: string[], when: { date: string; time: string } | null): Promise<FamilyBoostBulkResult> {
  const none = { done: [], skipped: [] };
  const refused = await managementOnly();
  if (refused) return { ok: false, message: refused, ...none };
  const ids = Array.from(new Set(billPayerIds.filter(Boolean))).slice(0, MAX);
  if (!ids.length) return { ok: false, message: "Tick at least one family.", ...none };
  const at = when ? checkScheduleTime(when.date, when.time) : null;
  if (at && !at.ok) return { ok: false, message: at.reason, ...none };
  const supabase = createClient();
  const { data, error } = await loadRows(supabase, quarterKey, ids);
  if (error) return { ok: false, message: error.code === "42P01" ? NOT_READY_0108 : `Couldn't load: ${error.message}`, ...none };
  const rows = ((data ?? []) as any[]).map(storedFromRow);
  const done: FamilyBoostBulkResult["done"] = [];
  const skipped: FamilyBoostBulkResult["skipped"] = [];
  for (const id of ids) if (!rows.some((r) => r.billPayerId === id)) skipped.push({ family: "", reason: "Not approved yet (or already sent)." });
  const { data: auth } = await supabase.auth.getUser();
  for (const st of rows) {
    const family = st.snapshot.statement.caregiver.name;
    const state = sendState(st, new Date());
    const wait = state === "sending" ? "It's being sent right now." : at && state === "unconfirmed" ? "An earlier send was never confirmed. Check that first." : null;
    const check = wait ? { ok: false as const, reason: wait } : at ? await checkToSend(supabase, st) : { ok: true as const };
    if (!check.ok) {
      skipped.push({ family, reason: check.reason });
      continue;
    }
    const { data: saved, error: failed } = await (supabase.from("familyboost_statements") as any)
      .update(at ? { scheduled_for: at.at.toISOString(), scheduled_by: auth?.user?.id ?? null, last_send_error: null } : { scheduled_for: null, scheduled_by: null })
      .eq("id", st.id)
      .eq("status", "approved")
      .is("send_claimed_at", null)
      .select("id");
    if (failed || !saved?.length) skipped.push({ family, reason: failed ? `Couldn't save: ${failed.message}` : "It changed just now. Refresh to see." });
    else done.push({ family, number: st.number });
  }
  revalidatePath("/finances/familyboost");
  const parts = [`${plural(done.length, "statement")} ${at ? `scheduled for ${formatNzDateTime(at.at)} (NZ time)` : "taken off the schedule"}.`];
  if (skipped.length) parts.push(`${skipped.length} left as ${skipped.length === 1 ? "it was" : "they were"}.`);
  return { ok: skipped.length === 0, message: parts.join(" "), done, skipped };
}

/** Emails approved statements now, one at a time, each checked again just before it goes. `again`: families whose unconfirmed send someone has decided to repeat. */
export async function sendFamilyBoostStatements(quarterKey: string, billPayerIds: string[], again: string[] = []): Promise<FamilyBoostBulkResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, message: refused, done: [], skipped: [] };
  const ids = Array.from(new Set(billPayerIds.filter(Boolean))).slice(0, MAX);
  if (!ids.length) return { ok: false, message: "Tick at least one family.", done: [], skipped: [] };
  const supabase = createClient();
  const { data, error } = await loadRows(supabase, quarterKey, ids);
  if (error) return { ok: false, message: error.code === "42P01" ? NOT_READY_0108 : `Couldn't load: ${error.message}`, done: [], skipped: [] };
  const rows = (data ?? []) as any[];
  const done: FamilyBoostBulkResult["done"] = [];
  const skipped: FamilyBoostBulkResult["skipped"] = [];
  for (const id of ids) if (!rows.some((r) => r.bill_payer_id === id)) skipped.push({ family: "", reason: "Not approved yet (or already sent)." });
  for (const r of rows) {
    const d = await deliverFamilyBoostStatement(supabase, r.id, { retryFailed: true, repeatAnyway: again.includes(r.bill_payer_id) });
    if (d.outcome === "sent") done.push({ family: d.family, number: d.number });
    if (d.outcome !== "sent" || d.reason) skipped.push({ family: d.family, reason: d.reason ?? "Not sent." });
  }
  revalidatePath("/finances/familyboost");
  revalidatePath("/email/history");
  const parts = [`${plural(done.length, "statement")} sent.`];
  const left = ids.length - done.length;
  if (left) parts.push(`${left} not sent.`);
  return { ok: skipped.length === 0, message: parts.join(" "), done, skipped };
}
