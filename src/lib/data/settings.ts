import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getFeeSettings } from "@/lib/data/fees";
import { getMarketingConnections, getMarketingSettings } from "@/lib/data/marketing";
import { getXeroConnectionStatus } from "@/lib/data/xero";
import { getInboxStatus } from "@/lib/data/inbox";
import { getContactFromAddress, getInvoiceFromAddress } from "@/lib/email/resend-client";
import { ADMIN_PHONE, BANK_ACCOUNT_NAME, BANK_ACCOUNT_NUMBER } from "@/lib/email/invoice-email";
import type { FeeSettings } from "@/lib/types";

export type ConnectionTone = "ready" | "attention" | "action" | "neutral";

export type ConnectionRow = {
  key: string;
  name: string;
  status: string;
  tone: ConnectionTone;
  detail: string;
  href: string;
  linkLabel: string;
};

export type AccountRow = { id: string; name: string; email: string; role: "admin" | "manager"; isYou: boolean };

export type SettingsData = {
  me: { id: string; name: string; email: string; role: "admin" | "manager" };
  accounts: AccountRow[];
  fees: FeeSettings;
  closure: { lastDayOpen: string | null; reopening: string | null };
  centre: { familyEmailsFrom: SenderInfo; invoicesFrom: SenderInfo; paymentAccountName: string; paymentAccountNumber: string; phone: string };
  connections: ConnectionRow[];
  invoiceJob: InvoiceJobStatus;
  /** The every-5-minutes invoice sender and the 7am Home email (0133). */
  sendJob: JobRunStatus;
  morningJob: JobRunStatus;
  /** Whether the signed-in person gets the 7am email; available=false until 0133. */
  morningEmail: { on: boolean; available: boolean };
};

/** The latest recorded run of a scheduled job, and the latest one that
 * went without a problem. Runs where nothing was due aren't recorded. */
export type JobRun = { at: string; succeeded: boolean; done: number; skipped: number; left: number; failed: number; error: string | null };
export type JobRunStatus = { recordsAvailable: boolean; latest: JobRun | null; lastSuccess: JobRun | null };

const NO_RUNS: JobRunStatus = { recordsAvailable: false, latest: null, lastSuccess: null };

async function getJobRuns(supabase: ReturnType<typeof createClient>, job: string): Promise<JobRunStatus> {
  const { data, error } = await supabase
    .from("scheduled_job_runs")
    .select("started_at, finished_at, succeeded, created_count, already_existed_count, skipped_no_fee_count, failed_count, error")
    .eq("job", job)
    .order("started_at", { ascending: false })
    .limit(20);
  if (error || !data) return NO_RUNS;
  const run = (r: any): JobRun => ({
    at: r.finished_at ?? r.started_at,
    succeeded: Boolean(r.succeeded),
    done: Number(r.created_count) || 0,
    skipped: Number(r.already_existed_count) || 0,
    left: Number(r.skipped_no_fee_count) || 0,
    failed: Number(r.failed_count) || 0,
    error: r.error ?? null,
  });
  const rows = data as any[];
  const ok = rows.find((r) => r.succeeded);
  return { recordsAvailable: true, latest: rows[0] ? run(rows[0]) : null, lastSuccess: ok ? run(ok) : null };
}

export type SenderInfo = { address: string; testOnly: boolean };

/** What Settings can say about the Tuesday draft-invoice job. The schedule
 * (vercel.json) is only the plan; a run counts as successful only when the
 * job itself recorded one (migration 0072). */
export type InvoiceJobStatus = {
  /** CRON_SECRET is set, so Vercel's scheduled calls are accepted. */
  scheduleAccepted: boolean;
  /** False until migration 0072 is applied — no evidence either way. */
  recordsAvailable: boolean;
  lastSuccess: {
    finishedAt: string;
    weekStartDate: string | null;
    created: number;
    alreadyExisted: number;
    skippedNoFee: number;
    unassignedChildren: number;
    /** Set when the run made no drafts because weekly fees were paused (0160). */
    pausedNote?: string | null;
  } | null;
  /** Only set when the most recent run did NOT succeed. */
  lastProblem: { at: string; weekStartDate: string | null; error: string | null; created: number; failed: number } | null;
};

function sender(value: string): SenderInfo {
  return { address: value, testOnly: /@resend\.dev>?$/i.test(value.trim()) };
}

async function getInvoiceJobStatus(supabase: ReturnType<typeof createClient>): Promise<InvoiceJobStatus> {
  const base: InvoiceJobStatus = {
    scheduleAccepted: Boolean(process.env.CRON_SECRET),
    recordsAvailable: false,
    lastSuccess: null,
    lastProblem: null,
  };
  const { data, error } = await supabase
    .from("scheduled_job_runs")
    .select("started_at, finished_at, succeeded, week_start_date, created_count, already_existed_count, skipped_no_fee_count, unassigned_children_count, failed_count, error")
    .eq("job", "weekly-invoices")
    .order("started_at", { ascending: false })
    .limit(20);
  // Table not there yet (migration 0072 not applied) or unreadable: say
  // nothing has been recorded rather than guessing.
  if (error || !data) return base;

  const rows = data as any[];
  const success = rows.find((r) => r.succeeded);
  const latest = rows[0];
  return {
    ...base,
    recordsAvailable: true,
    lastSuccess: success
      ? {
          finishedAt: success.finished_at ?? success.started_at,
          weekStartDate: success.week_start_date,
          created: success.created_count,
          alreadyExisted: success.already_existed_count,
          skippedNoFee: success.skipped_no_fee_count,
          unassignedChildren: success.unassigned_children_count,
          pausedNote: typeof success.error === "string" && /paused/i.test(success.error) ? success.error : null,
        }
      : null,
    lastProblem:
      latest && !latest.succeeded
        ? { at: latest.finished_at ?? latest.started_at, weekStartDate: latest.week_start_date, error: latest.error, created: latest.created_count, failed: latest.failed_count }
        : null,
  };
}

function roleOf(value: unknown): "admin" | "manager" {
  return value === "admin" ? "admin" : "manager";
}

export async function getSettingsData(): Promise<SettingsData | null> {
  const profile = await getCurrentProfile();
  if (!profile) return null;
  const supabase = createClient();

  const [{ data: profiles }, fees, marketing, connections, xero, invoiceJob, inbox, sendJob, morningJob, morningRow] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email, role").order("full_name", { ascending: true }),
    getFeeSettings(),
    getMarketingSettings(),
    getMarketingConnections().catch(() => []),
    getXeroConnectionStatus().catch(() => null),
    getInvoiceJobStatus(supabase).catch(
      (): InvoiceJobStatus => ({ scheduleAccepted: Boolean(process.env.CRON_SECRET), recordsAvailable: false, lastSuccess: null, lastProblem: null })
    ),
    getInboxStatus({ profile }).catch(() => null),
    getJobRuns(supabase, "send-scheduled-invoices").catch(() => NO_RUNS),
    getJobRuns(supabase, "morning-email").catch(() => NO_RUNS),
    Promise.resolve(supabase.from("morning_email_recipients").select("profile_id").eq("profile_id", profile.id)).catch((e) => ({ data: null, error: e })),
  ]);

  const accounts: AccountRow[] = ((profiles ?? []) as any[]).map((p) => ({
    id: p.id,
    name: p.full_name,
    email: p.email,
    role: roleOf(p.role),
    isYou: p.id === profile.id,
  }));

  const meta = (platform: "facebook_page" | "instagram_business", name: string): ConnectionRow => {
    const c = connections.find((x) => x.platform === platform);
    const status = c?.status ?? "disconnected";
    return {
      key: platform,
      name,
      status: status === "connected" ? "Connected" : status === "expired" ? "Needs reconnecting" : status === "error" ? "Connection problem" : "Not connected",
      tone: status === "connected" ? "ready" : status === "disconnected" ? "neutral" : "action",
      detail:
        status === "connected"
          ? c?.externalAccountName ?? "Connected"
          : status === "disconnected"
            ? platform === "instagram_business"
              ? "Connects together with the Facebook Page."
              : "Posts can still be drafted."
            : "Reconnect to keep publishing.",
      href: "/marketing/settings#accounts",
      linkLabel: status === "connected" ? "Manage in Marketing" : status === "disconnected" ? "Connect in Marketing" : "Reconnect in Marketing",
    };
  };

  const xeroRow: ConnectionRow = {
    key: "xero",
    name: "Xero (read-only)",
    status: !xero ? "Couldn't check" : xero.connected ? (xero.bankAccountId ? "Connected" : "Choose a bank account") : "Not connected",
    tone: !xero ? "attention" : xero.connected ? (xero.bankAccountId ? "ready" : "attention") : "neutral",
    detail: !xero
      ? "Open Finance connections to check."
      : xero.connected
        ? [xero.tenantName, xero.bankAccountName].filter(Boolean).join(" · ") || "Connected"
        : "Payments can still be recorded by hand.",
    href: "/finances/xero",
    linkLabel: xero?.connected ? "Manage in Finance" : "Connect in Finance",
  };

  const emailConfigured = Boolean(process.env.RESEND_API_KEY);
  const emailRow: ConnectionRow = {
    key: "email",
    name: "Email sending",
    status: emailConfigured ? "Set up" : "Not set up",
    tone: emailConfigured ? "ready" : "neutral",
    detail: emailConfigured ? "Invoices, statements and family emails can be sent." : "Emails can't be sent until this is set up.",
    href: "/finances/xero",
    linkLabel: "View in Finance",
  };

  // Business Inbox: the connected address is only named to people who can
  // see the inbox; everyone else just sees that admins manage it.
  const inboxRow: ConnectionRow = (() => {
    const base = { key: "business_inbox", name: "Business Inbox", href: "/settings/business-inbox" };
    if (!inbox) return { ...base, status: "Admins only", tone: "neutral", detail: "The centre's mailbox, for people an admin has given access.", linkLabel: "View" };
    const manage = inbox.canManage;
    switch (inbox.state) {
      case "ok":
        return inbox.canChange
          ? { ...base, status: "Connected", tone: "ready", detail: `${inbox.email} · ${inbox.viewLabel ?? ""}`, linkLabel: manage ? "Manage" : "View" }
          : { ...base, status: "Read-only", tone: "attention", detail: `${inbox.email} — reconnect to allow replies, archive and Trash.`, linkLabel: manage ? "Reconnect" : "View" };
      case "needs_setup":
        return { ...base, status: "Choose emails to share", tone: "attention", detail: inbox.email ?? "Connected", linkLabel: manage ? "Finish setting up" : "View" };
      case "needs_reconnect":
        return { ...base, status: "Needs reconnecting", tone: "action", detail: `${inbox.email ?? "The mailbox"} — new emails can't be checked.`, linkLabel: manage ? "Reconnect" : "View" };
      case "not_ready":
        return { ...base, status: "Not set up", tone: "neutral", detail: "Needs the latest database update.", linkLabel: "View" };
      case "not_configured":
        return { ...base, status: "Not set up", tone: "neutral", detail: "Google sign-in needs setting up first.", linkLabel: "View" };
      default:
        return { ...base, status: "Not connected", tone: "neutral", detail: "See new emails on Home and read them in Earlydesk.", linkLabel: manage ? "Connect" : "View" };
    }
  })();

  return {
    me: { id: profile.id, name: profile.full_name, email: profile.email, role: roleOf(profile.role) },
    accounts,
    fees,
    closure: { lastDayOpen: marketing.christmasClosureStart, reopening: marketing.christmasReopeningDate },
    centre: {
      familyEmailsFrom: sender(getContactFromAddress()),
      invoicesFrom: sender(getInvoiceFromAddress()),
      paymentAccountName: BANK_ACCOUNT_NAME,
      paymentAccountNumber: BANK_ACCOUNT_NUMBER,
      phone: ADMIN_PHONE,
    },
    connections: [inboxRow, xeroRow, meta("facebook_page", "Facebook Page"), meta("instagram_business", "Instagram"), emailRow],
    invoiceJob,
    sendJob,
    morningJob,
    morningEmail: { on: !morningRow.error && ((morningRow.data ?? []) as unknown[]).length > 0, available: !morningRow.error },
  };
}
