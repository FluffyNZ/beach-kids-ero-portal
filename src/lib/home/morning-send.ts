import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { withServiceClient } from "@/lib/supabase/service-scope";
import { getResendClient, getContactFromAddress } from "@/lib/email/resend-client";
import { getTodayOverview } from "@/lib/data/home-dashboard";
import { getNeedsYou, needsYouUnreadable } from "@/lib/data/home-desk";
import { buildMorningEmail, isMorningEmailTime } from "@/lib/home/morning-email";
import { nzLocalToUtc, nzParts } from "@/lib/nz-time";

// Sends the morning email (lib/home/morning-email.ts) to everyone who turned
// it on in Settings. Called by /api/cron/morning-email, which the Supabase
// scheduler (0133) calls on the hour around 7am NZ; only the call that lands
// at 7am on a weekday sends, and only once per day.
//
// Who gets it: admin logins that are active and turned it on for
// themselves. It reads Home with the service client, so it is limited to
// admins, who see all of Home anyway; managers can be added once their
// copy can be limited to what they see. Pay parity is never included.

export const MORNING_JOB = "morning-email";

export type MorningRunResult = {
  outcome: "sent" | "not_time" | "already_sent" | "no_recipients";
  date: string;
  sent: number;
  failed: Array<{ profileId: string; reason: string }>;
};

type Recipient = { id: string; name: string | null; email: string };

export function firstNameOf(full: string | null): string | null {
  const first = (full ?? "").trim().split(/\s+/)[0];
  return first ? first : null;
}

export function siteUrl(): string {
  return process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "") || "https://www.earlydesk.nz";
}

async function recipients(admin: ReturnType<typeof createAdminClient>): Promise<Recipient[]> {
  const { data: subs, error } = await admin.from("morning_email_recipients").select("profile_id");
  if (error) throw new Error(`Couldn't read who gets the morning email: ${error.message}`);
  const ids = ((subs ?? []) as Array<{ profile_id: string }>).map((s) => s.profile_id);
  if (ids.length === 0) return [];
  const { data: people, error: pErr } = await admin.from("profiles").select("id, full_name, email, role, active").in("id", ids);
  if (pErr) throw new Error(`Couldn't read who gets the morning email: ${pErr.message}`);
  return ((people ?? []) as Array<{ id: string; full_name: string | null; email: string | null; role: string | null; active: boolean | null }>)
    .filter((p) => p.role === "admin" && p.active !== false && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((p.email ?? "").trim()))
    .map((p) => ({ id: p.id, name: p.full_name, email: (p.email ?? "").trim() }));
}

async function record(admin: ReturnType<typeof createAdminClient>, startedAt: string, date: string, sent: number, failed: MorningRunResult["failed"], error: string | null) {
  try {
    const { error: insertError } = await admin.from("scheduled_job_runs").insert({
      job: MORNING_JOB,
      started_at: startedAt,
      finished_at: new Date().toISOString(),
      succeeded: !error && failed.length === 0,
      week_start_date: null,
      created_count: sent,
      already_existed_count: 0,
      skipped_no_fee_count: 0,
      unassigned_children_count: 0,
      failed_count: failed.length,
      error: error ?? (failed.length ? failed.map((f) => f.reason).join("; ").slice(0, 2000) : null),
    } as any);
    if (insertError) console.error(`[morning-email] couldn't record this run: ${insertError.message}`);
  } catch (err) {
    console.error("[morning-email] couldn't record this run", err);
  }
}

export async function runMorningEmail(opts: { now?: Date; force?: boolean } = {}): Promise<MorningRunResult> {
  const now = opts.now ?? new Date();
  const nz = nzParts(now);
  const base = { date: nz.date, sent: 0, failed: [] as MorningRunResult["failed"] };
  if (!opts.force && !isMorningEmailTime(nz)) return { outcome: "not_time", ...base };

  const admin = createAdminClient();
  const startedAt = new Date().toISOString();
  // Once a day: a run that already went out today (NZ) isn't repeated.
  const midnight = nzLocalToUtc(nz.date, "00:00") ?? new Date(`${nz.date}T00:00:00+13:00`);
  const { data: earlier } = await admin.from("scheduled_job_runs").select("id").eq("job", MORNING_JOB).eq("succeeded", true).gte("started_at", midnight.toISOString()).limit(1);
  if ((earlier ?? []).length > 0) return { outcome: "already_sent", ...base };

  let people: Recipient[];
  try {
    people = await recipients(admin);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await record(admin, startedAt, nz.date, 0, [], message);
    throw err;
  }
  if (people.length === 0) return { outcome: "no_recipients", ...base };

  // Home, read once for everyone (they're all admins, so it's the same Home).
  const overview = await withServiceClient(admin, () => getTodayOverview(nz.date));
  const needsYou = await withServiceClient(admin, () => getNeedsYou(overview, undefined, { payParity: false })).catch(() => needsYouUnreadable(overview.today));

  const failed: MorningRunResult["failed"] = [];
  let sent = 0;
  const from = getContactFromAddress();
  for (const p of people) {
    const email = buildMorningEmail({ firstName: firstNameOf(p.name), overview, needsYou, appUrl: siteUrl() });
    try {
      const { error } = await getResendClient().emails.send(
        { from, to: p.email, subject: email.subject, html: email.html, text: email.text },
        // One per person per day, even if the scheduler calls twice.
        { idempotencyKey: `earlydesk-morning-${p.id}-${nz.date}` },
      );
      if (error) failed.push({ profileId: p.id, reason: `The sending service refused it: ${error.message ?? String(error)}` });
      else sent++;
    } catch (err) {
      failed.push({ profileId: p.id, reason: err instanceof Error ? err.message : String(err) });
    }
  }
  await record(admin, startedAt, nz.date, sent, failed, null);
  return { outcome: "sent", ...base, sent, failed };
}
