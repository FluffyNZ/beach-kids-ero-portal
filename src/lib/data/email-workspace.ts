import "server-only";
// Email → Drafts, Scheduled and Sent (Email redesign, stage 3).
//
// One message can have several private copies (one per person). Copies saved
// together share created_at and created_by, which is how a message has always
// been grouped (never by matching subject, sender or time alone). Each
// message is ONE row here, in exactly one list, with its copies underneath:
//
//   Drafts     every copy is an unscheduled draft
//   Scheduled  copies waiting for (or part-way through) their scheduled send
//   Sent       every copy went (or some did: the rest are in Needs attention)
//   Needs attention: a failed, held, stuck or partial send, with the reason
//              and one next step. Never shown as an ordinary draft.
//
// Read-only. Row security decides which messages the person can see at all.

import { createClient } from "@/lib/supabase/server";
import { tokenLabel } from "@/lib/email-format";
import { BUILT_IN_EMAIL_LABELS } from "@/lib/email-design/presets";
import { readableVisitSubject } from "@/lib/email-design/first-visit";
import { CERTIFICATE_KEY } from "@/lib/certificates/constants";
import { getStaffUpdateHome } from "@/lib/staff-update/data";
import type { EditionRow } from "@/lib/staff-update/types";

export type CopyState = "draft" | "waiting" | "sending" | "sent" | "failed";
export type GroupCopy = { id: string; name: string | null; email: string; subject: string; state: CopyState; error: string | null; at: string | null };
export type GroupState = "draft" | "scheduled" | "sending" | "sent" | "attention";
export type MessageGroup = {
  id: string;
  /** Changes whenever any copy changes (for "saved at" and stale checks). */
  version: string;
  source: "centre" | "inbox";
  kind: "quick" | "design" | "welcome" | "business" | "staff";
  state: GroupState;
  title: string;
  /** True when the copies' subjects differ (each copy shows its own). */
  personalised: boolean;
  typeLabel: string;
  templateLabel: string | null;
  senderName: string | null;
  count: number;
  recipients: string[];
  /** Last saved (drafts), scheduled time (scheduled), sent time (sent). */
  at: string;
  scheduledFor: string | null;
  sentCount: number;
  failedCount: number;
  copies: GroupCopy[];
  href: string;
  attention: { reason: string; action: string; href: string; list: "drafts" | "scheduled" | "sent" } | null;
  /** In Sent as well as Needs attention (some copies went). */
  alsoSent: boolean;
};

const COLUMNS =
  "id, status, subject, recipient_name, recipient_email, template_key, created_at, created_by, updated_at, sent_at, scheduled_for, error_message, send_claimed_at, last_send_attempt_at, design, reminder_kind";
const STUCK_MINUTES = 15;

/** A subject as people read it: personalised fields become "[Child's first name]",
 * never "{{child_name}}". */
export function readableSubject(subject: string): string {
  const s = (subject ?? "")
    .replace(/\{\{(\w+)\}\}/g, (_m, t: string) => `[${tokenLabel(t)}]`)
    .replace(/\[\[\s*([^\]]*?)\s*(?:fill in)?\s*\]\]/gi, (_m, t: string) => `[${t.trim() || "detail"}]`)
    .trim();
  return s || "(no subject)";
}

function title(rows: any[], label: string | null): { title: string; personalised: boolean } {
  const subjects = Array.from(new Set(rows.map((r) => readableVisitSubject(String(r.subject ?? ""), r.design))));
  if (subjects.length === 1) return { title: readableSubject(subjects[0]), personalised: /\{\{|\[\[/.test(subjects[0]) };
  // Sent copies carry their own resolved subjects: a safe group title.
  return { title: label ?? `Personalised email · ${rows.length} versions`, personalised: true };
}

function copyState(r: any): CopyState {
  if (r.status === "sent") return "sent";
  if (r.status === "sending") return "sending";
  if (r.status === "failed") return "failed";
  return r.scheduled_for ? "waiting" : "draft";
}

export async function loadMessageGroups(): Promise<MessageGroup[]> {
  const supabase = createClient();
  const { data, error } = await (supabase.from("email_messages") as any)
    .select(COLUMNS)
    .is("onboarding_email_id", null)
    .order("created_at", { ascending: false })
    .limit(1500);
  if (error) throw new Error(`Couldn't load emails: ${error.message}`);
  // Staff update copies (0167) belong to their update: one row, opened there.
  const rows = ((data ?? []) as any[]).filter((r) => r.template_key !== "staff_update");
  const byKey = new Map<string, any[]>();
  for (const r of rows) {
    const k = `${r.created_at}|${r.created_by ?? ""}`;
    byKey.set(k, [...(byKey.get(k) ?? []), r]);
  }
  const keys = Array.from(new Set(rows.map((r) => r.template_key).filter(Boolean))) as string[];
  const people = Array.from(new Set(rows.map((r) => r.created_by).filter(Boolean))) as string[];
  const [{ data: tpl }, { data: prof }] = await Promise.all([
    keys.length ? supabase.from("email_templates").select("key, label").in("key", keys) : Promise.resolve({ data: [] as any[] }),
    people.length ? supabase.from("profiles").select("id, full_name").in("id", people) : Promise.resolve({ data: [] as any[] }),
  ]);
  const labels = new Map<string, string>((tpl ?? []).map((t: any) => [t.key, t.label]));
  labels.set(CERTIFICATE_KEY, "Practising certificate renewal");
  const names = new Map<string, string>((prof ?? []).map((p: any) => [p.id, p.full_name]));
  const now = Date.now();

  const groups: MessageGroup[] = [];
  for (const g of Array.from(byKey.values())) {
    g.sort((a, b) => String(a.recipient_email).localeCompare(String(b.recipient_email)));
    const lead = g[0];
    const label = lead.template_key ? labels.get(lead.template_key) ?? BUILT_IN_EMAIL_LABELS[lead.template_key] ?? null : null;
    const kind = lead.design ? "design" : "quick";
    const t = title(g, label);
    const states = g.map(copyState);
    const has = (s: CopyState) => states.includes(s);
    const sent = g.filter((r) => r.status === "sent");
    const failed = g.filter((r) => r.status === "failed");
    const waiting = g.filter((r) => r.status === "draft" && r.scheduled_for);
    const sending = g.filter((r) => r.status === "sending");
    const stuck = sending.filter((r) => !r.scheduled_for && now - new Date(r.last_send_attempt_at ?? r.updated_at ?? r.created_at).getTime() > STUCK_MINUTES * 60_000);
    const href = `/email/${kind === "design" ? "design" : "compose"}?draftId=${lead.id}`;
    const latest = g.map((r) => r.updated_at ?? r.created_at).sort().reverse()[0];
    const scheduledFor = (waiting[0] ?? sending.find((r) => r.scheduled_for) ?? sent.find((r) => r.scheduled_for))?.scheduled_for ?? null;

    let state: GroupState;
    let attention: MessageGroup["attention"] = null;
    if (failed.length || stuck.length) {
      state = "attention";
      const why = (failed[0]?.error_message ?? "").replace(/^Not sent at the scheduled time:\s*/i, "");
      const heldAtTime = failed.some((r) => r.scheduled_for);
      if (stuck.length) {
        attention = { reason: `Sending didn't finish for ${stuck.length === 1 ? "1 copy" : `${stuck.length} copies`}. It may or may not have gone: check before trying again.`, action: "Check it", href: `/email/history?open=${stuck[0].id}`, list: "sent" };
      } else if (sent.length) {
        attention = { reason: `${sent.length} of ${g.length} sent. ${failed.length === 1 ? "1 copy wasn't" : `${failed.length} copies weren't`}${why ? `: ${why}` : "."}`, action: `Review the ${failed.length === 1 ? "copy" : `${failed.length} copies`}`, href, list: "sent" };
      } else if (heldAtTime) {
        attention = { reason: `Held at the scheduled time${why ? `: ${why}` : "."}`, action: "Review and approve again", href, list: "scheduled" };
      } else {
        attention = { reason: `Not sent${why ? `: ${why}` : "."}`, action: "Review and retry", href, list: "drafts" };
      }
    } else if (waiting.length || (sending.length && scheduledFor && has("waiting"))) {
      state = sending.length || sent.length ? "sending" : "scheduled";
    } else if (sending.length) {
      state = "sending";
    } else if (sent.length === g.length) {
      state = "sent";
    } else {
      state = "draft";
    }

    const at =
      state === "scheduled" || (state === "sending" && scheduledFor)
        ? scheduledFor!
        : state === "sent"
          ? sent.map((r) => r.sent_at ?? r.updated_at ?? r.created_at).sort().reverse()[0]
          : latest;

    groups.push({
      id: lead.id,
      version: `${latest}|${g.length}|${states.join("")}`,
      source: "centre",
      kind,
      state,
      title: t.title,
      personalised: t.personalised,
      typeLabel: kind === "design" ? "Design email" : "Quick email",
      templateLabel: label,
      senderName: lead.created_by ? names.get(lead.created_by) ?? null : null,
      count: g.length,
      recipients: g.map((r) => r.recipient_name || r.recipient_email),
      at,
      scheduledFor,
      sentCount: sent.length,
      failedCount: failed.length,
      copies: g.map((r) => ({
        id: r.id,
        name: r.recipient_name ?? null,
        email: r.recipient_email,
        subject: r.status === "sent" ? String(r.subject ?? "") : readableSubject(readableVisitSubject(String(r.subject ?? ""), r.design)),
        state: copyState(r),
        error: r.status === "failed" ? r.error_message ?? null : null,
        at: r.sent_at ?? null,
      })),
      href: state === "sent" ? `/email/history?open=${lead.id}` : href,
      attention,
      alsoSent: state === "attention" && sent.length > 0,
    });
  }
  const [welcomes, updates] = await Promise.all([loadWelcomeGroups(), loadStaffUpdateGroups()]);
  return [...groups, ...welcomes, ...updates];
}

/** Monthly staff updates (0167): one row each, in the list for where it's up to. Every change is made in Staff Update itself. */
async function loadStaffUpdateGroups(): Promise<MessageGroup[]> {
  const home = await getStaffUpdateHome().catch(() => null);
  return home?.kind === "ok" ? home.data.editions.map(staffUpdateGroup) : [];
}

export function staffUpdateGroup(e: EditionRow): MessageGroup {
  const d = e.delivery, edit = `/email/staff-update/${e.id}`, report = `${edit}/responses`;
  const state: GroupState = e.status === "draft" ? (e.holdReason ? "attention" : "draft") : e.status === "scheduled" ? "scheduled" : d.trouble ? "attention" : d.waiting ? "sending" : "sent";
  const attention: MessageGroup["attention"] =
    state !== "attention" ? null
    : e.status === "draft" ? { reason: e.holdReason!, action: "Review and approve again", href: edit, list: "scheduled" }
    : { reason: `${d.sent} of ${d.total} emailed. ${d.trouble === 1 ? "1 copy needs" : `${d.trouble} copies need`} checking. The update is in My day either way.`, action: "Check the copies", href: `${report}#emails`, list: "sent" };
  const count = e.status === "published" ? d.total : 1;
  return {
    id: e.id, version: `${e.updatedAt}|${e.version}`, source: "centre", kind: "staff", state, title: e.subject || e.title, personalised: true, typeLabel: "Staff update", templateLabel: null, senderName: e.approvedBy, count,
    recipients: [e.status === "published" ? "Staff" : "Selected staff"], at: state === "scheduled" ? e.sendAt ?? e.updatedAt : e.status === "published" ? e.publishedAt ?? e.updatedAt : e.updatedAt, scheduledFor: e.status === "scheduled" ? e.sendAt : null, sentCount: d.sent, failedCount: d.trouble, copies: [],
    href: e.status === "published" ? report : edit, attention, alsoSent: state === "attention" && e.status === "published",
  };
}

/** Family welcomes (0141-0154): one message per family, its adults' private
 * copies underneath. Opened (and changed) only from the welcome itself. */
async function loadWelcomeGroups(): Promise<MessageGroup[]> {
  const supabase = createClient() as any;
  const { data, error } = await supabase.from("family_onboarding_emails").select("*").neq("status", "cancelled").order("updated_at", { ascending: false }).limit(300);
  if (error || !data?.length) return [];
  const rows = data as any[];
  const ids = rows.map((r) => r.id);
  const payers = Array.from(new Set(rows.map((r) => r.bill_payer_id).filter(Boolean)));
  const people = Array.from(new Set(rows.map((r) => r.created_by).filter(Boolean)));
  const [{ data: msgs }, { data: fams }, { data: prof }] = await Promise.all([
    supabase.from("email_messages").select("id, onboarding_email_id, recipient_email, recipient_name, subject, status, sent_at, error_message, created_at").in("onboarding_email_id", ids),
    payers.length ? supabase.from("bill_payers").select("id, full_name").in("id", payers) : Promise.resolve({ data: [] }),
    people.length ? supabase.from("profiles").select("id, full_name").in("id", people) : Promise.resolve({ data: [] }),
  ]);
  const family = new Map<string, string>(((fams ?? []) as any[]).map((f) => [f.id, f.full_name]));
  const names = new Map<string, string>(((prof ?? []) as any[]).map((p) => [p.id, p.full_name]));
  const out: MessageGroup[] = [];
  for (const w of rows) {
    const recipients = (Array.isArray(w.recipients) ? w.recipients : []) as Array<{ key: string; name: string; email: string }>;
    const sentRows = ((msgs ?? []) as any[]).filter((m) => m.onboarding_email_id === w.id).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    // The latest record for each adult (a failed copy tried again has two).
    const latest = (email: string) => sentRows.find((m) => String(m.recipient_email).toLowerCase() === email.toLowerCase() && m.status === "sent") ?? sentRows.find((m) => String(m.recipient_email).toLowerCase() === email.toLowerCase());
    const isUpdate = w.step === "settling_update";
    const href = `/children/welcome?email=${w.id}`;
    const copies: GroupCopy[] = recipients.map((r) => {
      const m = latest(r.email);
      const state: CopyState = m ? (m.status === "sent" ? "sent" : m.status === "sending" ? "sending" : "failed") : w.status === "scheduled" ? "waiting" : "draft";
      return { id: m?.id ?? `${w.id}:${r.key}`, name: r.name ?? null, email: r.email, subject: m?.subject ?? (isUpdate ? "Updated settling visits" : "Welcome to Beach Kids"), state, error: m?.status === "failed" ? m.error_message ?? null : null, at: m?.sent_at ?? null };
    });
    const sent = copies.filter((c) => c.state === "sent").length;
    const failed = copies.filter((c) => c.state === "failed").length;
    const sending = copies.filter((c) => c.state === "sending").length;
    let state: GroupState = "draft";
    let attention: MessageGroup["attention"] = null;
    if (w.status === "draft" && w.hold_reason) {
      state = "attention";
      attention = { reason: String(w.hold_reason), action: "Review and approve again", href, list: "scheduled" };
    } else if (w.status === "draft") state = "draft";
    else if (w.status === "scheduled") state = "scheduled";
    else if (w.status === "sent") state = "sent";
    else if (w.status === "approved") {
      if (failed) {
        state = "attention";
        attention = { reason: `${sent} of ${copies.length} sent. ${failed === 1 ? "1 copy wasn't" : `${failed} copies weren't`}: ${copies.find((c) => c.state === "failed")?.error ?? "no reason given"}`, action: "Review the copies", href, list: sent ? "sent" : "drafts" };
      } else if (sending) state = "sending";
      else state = "sending";
    }
    const at = state === "scheduled" ? w.scheduled_for : state === "sent" ? w.sent_at ?? w.updated_at : w.updated_at;
    out.push({
      id: w.id,
      version: `${w.updated_at}|${w.version}`,
      source: "centre",
      kind: "welcome",
      state,
      title: `${isUpdate ? "Updated settling visits" : "Welcome to Beach Kids"} · ${family.get(w.bill_payer_id) ?? "Family"}`,
      personalised: true,
      typeLabel: isUpdate ? "Updated visits email" : "Family welcome",
      templateLabel: null,
      senderName: w.created_by ? names.get(w.created_by) ?? null : null,
      count: copies.length,
      recipients: copies.map((c) => c.name || c.email),
      at,
      scheduledFor: w.scheduled_for ?? null,
      sentCount: sent,
      failedCount: failed,
      copies,
      href,
      attention,
      alsoSent: state === "attention" && sent > 0,
    });
  }
  return out;
}

export type EmailWorkspace = {
  drafts: MessageGroup[];
  scheduled: MessageGroup[];
  sent: MessageGroup[];
  attention: MessageGroup[];
};

export function sortWorkspace(groups: MessageGroup[]): EmailWorkspace {
  const by = (dir: 1 | -1) => (a: MessageGroup, b: MessageGroup) => (a.at < b.at ? -dir : a.at > b.at ? dir : 0);
  return {
    drafts: groups.filter((g) => g.state === "draft").sort(by(-1)),
    // Earliest send first; one being sent right now stays at the top.
    scheduled: groups.filter((g) => g.state === "scheduled" || (g.state === "sending" && g.scheduledFor)).sort(by(1)),
    sent: groups.filter((g) => g.state === "sent" || (g.state === "sending" && !g.scheduledFor) || g.alsoSent).sort(by(-1)),
    attention: groups.filter((g) => g.state === "attention").sort(by(-1)),
  };
}

export async function getEmailWorkspace(): Promise<EmailWorkspace> {
  return sortWorkspace(await loadMessageGroups());
}

/** Just the numbers for the tabs (whole messages, never copies). */
export async function getEmailTabCounts(): Promise<{ drafts: number; scheduled: number; attention: number }> {
  try {
    const w = await getEmailWorkspace();
    return { drafts: w.drafts.length, scheduled: w.scheduled.length, attention: w.attention.length };
  } catch {
    return { drafts: 0, scheduled: 0, attention: 0 };
  }
}

/** The Email shell's numbers from a workspace already loaded by the page. */
export async function shellCounts(w: EmailWorkspace): Promise<{ drafts: number; scheduled: number; attention: number; reminders: number }> {
  const { countOutstandingReminders } = await import("@/lib/data/email");
  return { drafts: w.drafts.length, scheduled: w.scheduled.length, attention: w.attention.length, reminders: await countOutstandingReminders().catch(() => 0) };
}

/** Saved Business Inbox drafts (0155) as Drafts rows: only the person's own, in the connected mailbox. */
export function businessDraftGroups(drafts: Array<{ id: string; version: number; savedAt: string; kind: string; threadId: string | null; to: string; subject: string }>): MessageGroup[] {
  const kindLabel: Record<string, string> = { send: "Business email", reply: "Business reply", reply_all: "Business reply all", forward: "Business forward" };
  return drafts.map((d) => {
    const to = d.to.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
    const href = d.kind === "send" || !d.threadId ? `/email/inbox/compose?draft=${d.id}` : `/email/inbox/${d.threadId}?draft=${d.id}`;
    return {
      id: d.id,
      version: `${d.savedAt}|${d.version}`,
      source: "inbox",
      kind: "business",
      state: "draft",
      title: d.subject.trim() || "(no subject)",
      personalised: false,
      typeLabel: kindLabel[d.kind] ?? "Business email",
      templateLabel: "saved in Earlydesk, not in Gmail",
      senderName: null,
      count: Math.max(1, to.length),
      recipients: to.length ? to : ["(no recipient yet)"],
      at: d.savedAt,
      scheduledFor: null,
      sentCount: 0,
      failedCount: 0,
      copies: [{ id: d.id, name: null, email: to.join(", ") || "(no recipient yet)", subject: d.subject || "(no subject)", state: "draft", error: null, at: null }],
      href,
      attention: null,
      alsoSent: false,
    };
  });
}
