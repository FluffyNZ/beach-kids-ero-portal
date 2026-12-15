import "server-only";
// Pay parity emails (stage 4, 0122). Read as the signed-in person (or the
// scheduler's own connection): the database only returns pay parity
// figures and these emails to an admin (payroll) login. Nothing is logged.

import { createClient } from "@/lib/supabase/server";
import { getPayParityView, type PayParityView, type PpTeacher } from "@/lib/data/pay-parity";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getBillingSettings } from "@/lib/invoices/billing-settings";
import { isValidEmail } from "@/lib/email-format";
import {
  isPayParityKind,
  sameFigures,
  progressFigures,
  progressReadiness,
  progressValues,
  stepValues,
  type PayParityEmailKind,
  type PayParityFigures,
  type ProgressInput,
  type StepFigures,
} from "@/lib/pay-parity/email-values";

type Client = ReturnType<typeof createClient>;

export type PayParityEmailContext = {
  ok: boolean;
  /** Why an email can't be prepared now ("Check records"). */
  reason: string | null;
  kind: PayParityEmailKind;
  staffId: string;
  name: string | null;
  email: string | null;
  /** Why the teacher's address can't be used (missing, invalid, shared). */
  recipientProblem: string | null;
  figures: PayParityFigures | null;
  values: Record<string, string | null>;
  toStep: number | null;
  stepChangeId: string | null;
};

export const progressInputFor = (t: PpTeacher, view: PayParityView): ProgressInput => ({
  name: t.name,
  active: t.status === "active",
  tracked: t.tracked,
  hasDraft: Boolean(t.draft),
  progress: t.progress,
  asAt: t.approved?.asAt ?? null,
  hoursPerStep: view.settings.hoursPerStep,
  today: view.today,
});

/** Whether `email` is this teacher's own address, on their staff record and
 * nobody else's (no other staff member, family contact or account). */
export async function teacherAddressProblem(staffId: string, email: string | null, client?: Client): Promise<string | null> {
  const supabase = client ?? createClient();
  const { data: staff } = await supabase.from("staff").select("id, email, status").eq("id", staffId).maybeSingle();
  const own = String((staff as { email?: string | null } | null)?.email ?? "").trim().toLowerCase();
  if (!staff) return "This staff member isn't on file.";
  if (!own) return "They have no email address on their staff record. Add their own address there first.";
  if (!isValidEmail(own)) return "The email address on their staff record isn't valid.";
  if (email !== null && email.trim().toLowerCase() !== own) return "This can only go to the teacher's own address on their staff record.";
  const [others, contacts, payers] = await Promise.all([
    supabase.from("staff").select("id").ilike("email", own).neq("id", staffId),
    (supabase.from("child_contacts") as any).select("id").ilike("email", own).limit(1),
    (supabase.from("bill_payers") as any).select("id").ilike("email", own).limit(1),
  ]);
  if (((others.data ?? []) as any[]).length) return "Another staff member has the same email address, so it isn't only theirs.";
  if (((contacts.data ?? []) as any[]).length || ((payers.data ?? []) as any[]).length) return "Their email address is also a family contact's, so it isn't only theirs.";
  return null;
}

/** Who it's from: the admin preparing it, their role and the centre. */
export async function senderValues(client?: Client): Promise<Record<string, string | null>> {
  const supabase = client ?? createClient();
  const [me, settings] = await Promise.all([getCurrentProfile().catch(() => null), getBillingSettings(supabase).catch(() => null)]);
  let role: string | null = null;
  const staffId = (me as { staff_id?: string | null } | null)?.staff_id ?? null;
  if (staffId) {
    const { data } = await supabase.from("staff").select("role").eq("id", staffId).maybeSingle();
    role = (data as { role?: string | null } | null)?.role ?? null;
  }
  return {
    sender_name: (me as { full_name?: string | null } | null)?.full_name ?? null,
    sender_role: role ?? "Centre management",
    centre_name: settings?.centreName ?? "Beach Kids Waihi",
  };
}

/** The figures and fields for one teacher's email, worked out now. */
export async function payParityEmailContext(
  staffId: string,
  kind: PayParityEmailKind,
  opts: { client?: Client; stepChangeId?: string | null; view?: PayParityView } = {},
): Promise<PayParityEmailContext> {
  const supabase = opts.client ?? createClient();
  const view = opts.view ?? (await getPayParityView(supabase));
  const base: PayParityEmailContext = { ok: false, reason: null, kind, staffId, name: null, email: null, recipientProblem: null, figures: null, values: {}, toStep: null, stepChangeId: null };
  if (!view.ready) return { ...base, reason: "Pay parity isn't set up yet (migration 0119)." };
  const t = view.teachers.find((x) => x.staffId === staffId);
  if (!t) return { ...base, reason: "This person isn't tracked for pay parity." };
  const { data: staff } = await supabase.from("staff").select("email").eq("id", staffId).maybeSingle();
  const email = String((staff as { email?: string | null } | null)?.email ?? "").trim() || null;
  const recipientProblem = await teacherAddressProblem(staffId, email, supabase);
  const out = { ...base, name: t.name, email, recipientProblem };
  if (kind === "pay_parity_progress") {
    const input = progressInputFor(t, view);
    const ready = progressReadiness(input);
    const figures = progressFigures(input);
    if (!ready.ok || !figures || figures.kind !== "progress") return { ...out, reason: ready.ok ? "The hours couldn't be worked out." : ready.reason };
    return { ...out, ok: true, figures, values: progressValues(input, figures, view.settings.hoursPerStep), toStep: figures.nextStep };
  }
  if (!view.stepChangesReady) return { ...out, reason: "Step changes need the latest database update (migration 0121)." };
  const change = opts.stepChangeId ? t.stepChanges.find((c) => c.id === opts.stepChangeId) : t.stepChanges[0];
  if (!change) return { ...out, reason: "No step change has been recorded for them yet." };
  const figures: StepFigures = { kind: "step", stepChangeId: change.id, oldStep: change.fromStep, newStep: change.toStep, effectiveFrom: change.effectiveFrom };
  return { ...out, ok: true, figures, values: stepValues(t.name, figures), toStep: change.toStep, stepChangeId: change.id };
}

export type PayParityEmailLink = {
  id: string;
  emailId: string;
  staffId: string;
  kind: PayParityEmailKind;
  toStep: number;
  stepChangeId: string | null;
  figures: PayParityFigures | null;
  approvedFigures: PayParityFigures | null;
  letterId: string | null;
  status: string | null;
  scheduledFor: string | null;
  sentAt: string | null;
};

/** Every pay parity email prepared (one per teacher, kind and step). Empty before 0122. */
export async function getPayParityEmailLinks(client?: Client): Promise<{ ready: boolean; links: PayParityEmailLink[] }> {
  const supabase = client ?? createClient();
  const { data, error } = await (supabase.from("pay_parity_emails") as any).select("*");
  if (error) return { ready: false, links: [] };
  const rows = (data ?? []) as any[];
  const ids = rows.map((r) => r.email_id);
  const emails = ids.length ? (((await (supabase.from("email_messages") as any).select("id, status, scheduled_for, sent_at").in("id", ids)).data ?? []) as any[]) : [];
  const byId = new Map(emails.map((e) => [e.id, e]));
  return {
    ready: true,
    links: rows.map((r) => {
      const e = byId.get(r.email_id);
      return {
        id: r.id,
        emailId: r.email_id,
        staffId: r.staff_id,
        kind: r.kind,
        toStep: Number(r.to_step),
        stepChangeId: r.step_change_id ?? null,
        figures: r.figures ?? null,
        approvedFigures: r.approved_figures ?? null,
        letterId: r.letter_id ?? null,
        status: e?.status ?? null,
        scheduledFor: e?.status === "draft" ? e?.scheduled_for ?? null : null,
        sentAt: e?.sent_at ?? null,
      };
    }),
  };
}

// ---- Checks before approving, scheduling or sending ------------------------

export const PAY_PARITY_ADMIN_ONLY = "Pay parity emails are for admin logins only.";
export const PAY_PARITY_NOT_READY = "Pay parity emails need the latest database updates (migrations 0121 and 0122) to be run in Supabase first.";
export async function payrollAdmin(): Promise<boolean> {
  const me = await getCurrentProfile();
  return me?.role === "admin" && (me as { active?: boolean }).active !== false;
}

/** For a pay parity email (0122): is it still right to approve or send?
 * The teacher's own address only, figures worked out again now, and (when
 * sending) exactly the figures it was approved with. */
export async function payParityCheck(rows: any[], phase: "approve" | "send"): Promise<{ ok: true; link: any | null; figures: unknown } | { ok: false; error: string; changed?: boolean }> {
  const pp = rows.filter((r) => isPayParityKind(r.reminder_kind));
  if (!pp.length) return { ok: true, link: null, figures: null };
  if (!(await payrollAdmin())) return { ok: false, error: PAY_PARITY_ADMIN_ONLY };
  if (rows.length !== 1) return { ok: false, error: "A pay parity email goes to one teacher only." };
  const row = pp[0];
  const { data: link, error } = await (createClient().from("pay_parity_emails") as any).select("*").eq("email_id", row.id).maybeSingle();
  if (error || !link) return { ok: false, error: PAY_PARITY_NOT_READY };
  const problem = await teacherAddressProblem(row.staff_id, row.recipient_email);
  if (problem) return { ok: false, error: problem };
  const ctx = await payParityEmailContext(row.staff_id, row.reminder_kind, { stepChangeId: link.step_change_id });
  if (!ctx.ok || !ctx.figures) return { ok: false, error: `Check their pay parity records first: ${ctx.reason ?? "the figures couldn't be worked out."}`, changed: true };
  if (ctx.toStep !== link.to_step) return { ok: false, error: "Their step has changed since this email was prepared. Discard it and prepare a new one from Home.", changed: true };
  if (phase === "send" && !sameFigures(link.approved_figures, ctx.figures)) {
    return { ok: false, error: "Their pay parity figures have changed since this email was approved (for example, a new Smartly import). Check the email and approve it again.", changed: true };
  }
  return { ok: true, link, figures: ctx.figures };
}

