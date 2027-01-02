import "server-only";
// The staff update's own scheduler work (0167), with nobody signed in.
//
//   1. On the 25th, prepare next month's DRAFT. Never sends anything.
//   2. Release an approved update at its time. The database checks the
//      approval, the events and the exact policy versions again; anything
//      different takes it back to a draft with the reason. Released means it's
//      in My day, whether or not an email gets through.
//   3. Queue the reminders chosen at approval.
//   4. Send waiting copies, one person at a time. Each is claimed first and
//      carries its own delivery key, so a retry can't arrive twice.
import { getDayStatuses } from "@/lib/data/day-status";
import { getContactFromAddress, getResendClient } from "@/lib/email/resend-client";
import { nzParts } from "@/lib/nz-time";
import { prepareMonth } from "./prepare";
import { renderNotice, renderStaffUpdate } from "./render";
import { sendDayIssue } from "./suggest";

export type StaffUpdateRun = { prepared: string | null; released: number; held: number; reminders: number; sent: number; failed: number; waiting: number };
const BATCH = 40;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const must = (r: { data?: any; error?: any }) => {
  if (r.error) throw new Error(r.error.message ?? "The database didn't answer.");
  return r.data;
};

export async function runStaffUpdates(db: any, now: Date = new Date(), gapMs = 600): Promise<StaffUpdateRun> {
  const run: StaffUpdateRun = { prepared: null, released: 0, held: 0, reminders: 0, sent: 0, failed: 0, waiting: 0 };

  const month = must(await db.rpc("su_prepare_due"));
  if (month) {
    const s = must(await db.from("su_settings").select("send_time").maybeSingle());
    const r = await prepareMonth(db, month, String(s?.send_time ?? "09:00").slice(0, 5), now).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : "Something went wrong." }));
    await db.rpc("su_prepare_tried", { p_error: r.ok ? null : r.error });
    if (r.ok) run.prepared = month;
  }

  const waiting = must(await db.from("su_editions").select("id, revision_id").eq("status", "scheduled")) as Array<{ id: string; revision_id: string }>;
  for (const e of waiting ?? []) {
    const rev = must(await db.from("su_revisions").select("send_at").eq("id", e.revision_id).maybeSingle());
    if (!rev || new Date(rev.send_at).getTime() > now.getTime()) continue;
    const day = nzParts(rev.send_at).date;
    const st = await getDayStatuses(day, day, db).catch(() => ({ statuses: {}, complete: false }));
    const closed = sendDayIssue(day, st.statuses, st.complete);
    if (closed && st.complete) {
      must(await db.rpc("su_unapprove", { p_id: e.id, p_reason: `${closed} It needs approving again.`, p_hold: true }));
      run.held++;
      continue;
    }
    if (closed) continue; // the calendar couldn't be read: try again next minute
    const r = must(await db.rpc("su_release", { p_id: e.id }));
    if (r?.held) run.held++;
    else if (r?.done) run.released++;
  }

  run.reminders = Number(must(await db.rpc("su_queue_due_reminders")) ?? 0);
  const out = await sendWaiting(db, gapMs);
  return { ...run, ...out };
}

/** Sends copies that are waiting. Safe to run from two places at once. */
export async function sendWaiting(db: any, gapMs = 600): Promise<{ sent: number; failed: number; waiting: number }> {
  const res = { sent: 0, failed: 0, waiting: 0 };
  const rows = must(await db.from("su_deliveries").select("id").in("status", ["queued", "sending"]).order("created_at", { ascending: true }).limit(BATCH)) as Array<{ id: string }>;
  for (const [i, d] of (rows ?? []).entries()) {
    const c = must(await db.rpc("su_claim", { p_id: d.id }));
    if (!c) continue;
    if (i) await pause(gapMs);
    const m = c.kind === "update" ? renderStaffUpdate(c.copy, { token: c.token }) : renderNotice(c.kind, c.copy, c.token);
    // The history management can read never holds the link: it would open the page as that person.
    const kept = m.text.replace(/https?:\/\/\S*\/update\/\S+/g, "[their private link]");
    const done = (outcome: string, provider: string | null, reason: string | null) => db.rpc("su_sent", { p_id: c.id, p_outcome: outcome, p_provider: provider, p_reason: reason, p_subject: m.subject, p_body: kept });
    let mail: ReturnType<typeof getResendClient>;
    try {
      mail = getResendClient();
    } catch (e) {
      // Email isn't set up here, so nothing can have gone.
      res.failed++;
      await done("failed", null, e instanceof Error ? e.message : "Email isn't set up.");
      continue;
    }
    try {
      const { data, error } = await mail.emails.send({ from: getContactFromAddress(), to: c.to, subject: m.subject, html: m.html, text: m.text }, { idempotencyKey: c.key });
      if (error) {
        res.failed++;
        await done("failed", null, `The sending service refused it: ${error.message ?? "no reason given"}`);
      } else {
        res.sent++;
        await done("sent", data?.id ?? null, null);
      }
    } catch (e) {
      // No answer: it may have gone. Left as it is and tried again with the same key.
      res.waiting++;
      await done("unknown", null, `The sending service didn't answer: ${e instanceof Error ? e.message : "no reason given"}`);
    }
  }
  return res;
}
