import Link from "next/link";
import { redirect } from "next/navigation";
import { EmailPage } from "@/components/email/email-page";
import { ComposeFlow, type ComposeInitial } from "@/components/email/compose-flow";
import { getDraftBatch, getRecipientDirectory, getScheduledView, getSenderIdentity, getTemplatesForCompose, scheduledInfo } from "@/lib/data/email-hub";
import { ScheduledEmailView } from "@/components/email/scheduled-view";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { createClient } from "@/lib/supabase/server";
import { EMAIL_REMINDER_TEMPLATE_KEY } from "@/lib/constants";
import { isUneditedStarter } from "@/lib/email/stock-templates";
import { fmtDate } from "@/lib/finance-format";
import { birthdayFacts } from "@/lib/data/email";
import { looksLikeBirthdayEmail } from "@/lib/email/birthday-occasion";
import { nzTodayDateString } from "@/lib/utils";
import type { EmailReminderKind } from "@/lib/types";
import type { MissingEntry, Recipient } from "@/components/email/recipient-picker";

export const metadata = { title: "Compose email" };

export const dynamic = "force-dynamic";
// Sending to a group happens in small batches, each well inside this limit.
export const maxDuration = 60;

const KINDS: EmailReminderKind[] = ["birthday", "welcome", "farewell"];



function NotFound({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl border border-charcoal/10 bg-white p-6">
      <h2 className="text-lg font-semibold text-charcoal">{title}</h2>
      <p className="text-sm text-charcoal/70">{text}</p>
      <Link href="/email" className="btn-secondary">
        Back to Email
      </Link>
    </div>
  );
}

export default async function ComposePage({
  searchParams,
}: {
  searchParams: { template?: string; childId?: string; staffId?: string; familyEnquiryId?: string; reminderKind?: string; reminderDate?: string; draftId?: string; scheduled?: string };
}) {
  const [directory, allTemplates, testAddresses] = await Promise.all([getRecipientDirectory(), getTemplatesForCompose(), getAuthorisedTestAddresses().catch(() => [] as string[])]);
  // Design templates open in the design editor; quick emails use the rest.
  // A reminder (Prepare birthday email) opens the design chosen for that
  // reminder in Email → Templates, if there is one; otherwise the plain
  // template as before. The child and the date go with it.
  const passOn = (key: string) => {
    const q = new URLSearchParams({ template: key });
    if (searchParams.childId) q.set("childId", searchParams.childId);
    else if (searchParams.staffId) q.set("staffId", searchParams.staffId);
    const kind = KINDS.find((k) => k === searchParams.reminderKind);
    if (kind && searchParams.reminderDate && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.reminderDate)) {
      q.set("reminderKind", kind);
      q.set("reminderDate", searchParams.reminderDate);
    }
    return `/email/design?${q.toString()}`;
  };
  if (!searchParams.draftId) {
    const kind = KINDS.find((k) => k === searchParams.reminderKind);
    const asked = searchParams.template ?? (kind ? EMAIL_REMINDER_TEMPLATE_KEY[kind] : null);
    const preferred = kind && asked === EMAIL_REMINDER_TEMPLATE_KEY[kind] ? allTemplates.find((t) => t.design && t.reminder_default === kind) : undefined;
    if (preferred) redirect(passOn(preferred.key));
  }
  if (searchParams.template && allTemplates.some((t) => t.key === searchParams.template && t.design)) redirect(passOn(searchParams.template));
  const templates = allTemplates.filter((t) => !t.design);
  // "Start from" offers the centre's own templates; the old generic starters stay usable by link, reminder or draft.
  const pickable = templates.filter((t) => !isUneditedStarter(t)).map((t) => t.key);
  const sender = getSenderIdentity();
  const frame = (content: React.ReactNode) => (
    <EmailPage title="Compose email" description="Choose who it's for, write the message, then check each version before sending.">
      {content}
    </EmailPage>
  );

  const initial: ComposeInitial = {
    batchIds: [],
    recipients: [],
    missing: [],
    templateKey: null,
    subject: "",
    body: "",
    attachments: [],
    reminder: null,
    failedNote: null,
    savedAt: null,
    notice: null,
  };
  const childById = new Map(directory.children.map((c) => [c.id, c]));

  if (searchParams.draftId) {
    // Scheduled (or part-way through sending): read-only, never the editor.
    const scheduledView = await getScheduledView(searchParams.draftId);
    if (scheduledView) return frame(<ScheduledEmailView view={scheduledView} editHref={`/email/compose?draftId=${scheduledView.leadId}`} justScheduled={searchParams.scheduled === "1"} />);
    const batch = await getDraftBatch(searchParams.draftId);
    if (batch.length === 0) return frame(<NotFound title="Draft not found" text="It may have been sent or discarded. Check Email history." />);
    if (batch[0].status !== "draft" && batch[0].status !== "failed") redirect(`/email/history?open=${batch[0].id}`);
    if (batch[0].design) redirect(`/email/design?draftId=${batch[0].id}`);
    const lead = batch.find((r) => r.status === "draft") ?? batch[0];
    initial.batchIds = batch.map((r) => r.id);
    initial.recipients = batch.map((r) => {
      const child = r.childId ? childById.get(r.childId) : undefined;
      const option = child?.options.find((o) => o.email.toLowerCase() === r.recipientEmail.toLowerCase());
      return {
        key: r.recipientEmail.toLowerCase(),
        email: r.recipientEmail,
        name: r.recipientName ?? r.recipientEmail,
        relationship: option?.relationship ?? (r.staffId ? "Staff" : r.enquiryId ? "Enquiry" : r.billPayerId ? "Family account" : "Recipient"),
        childIds: r.childId ? [r.childId] : [],
        childNames: r.childName ? [r.childName] : [],
        billPayerId: r.billPayerId,
        staffId: r.staffId,
        enquiryId: r.enquiryId,
      };
    });
    initial.templateKey = lead.templateKey && templates.some((t) => t.key === lead.templateKey) ? lead.templateKey : null;
    initial.subject = lead.subject;
    initial.body = lead.body;
    initial.attachments = lead.attachments;
    initial.savedAt = batch.map((r) => r.updatedAt ?? r.createdAt).sort().reverse()[0];
    if (lead.reminderKind && lead.reminderDate && lead.childId) initial.reminder = { kind: lead.reminderKind, date: lead.reminderDate, childId: lead.childId };
    initial.scheduled = await scheduledInfo(batch);
    const failed = batch.filter((r) => r.status === "failed");
    if (failed.length) {
      initial.failedNote = `${failed.length === 1 ? "1 email" : `${failed.length} emails`} in this draft ${failed.length === 1 ? "wasn't" : "weren't"} sent last time: ${failed[0].error ?? "no reason recorded"}. Check the details and send again.`;
    }
    return frame(<ComposeFlow directory={directory} templates={templates} pickable={pickable} sender={sender} initial={initial} testAddresses={testAddresses} />);
  }

  const reminderKind = KINDS.find((k) => k === searchParams.reminderKind) ?? null;
  const templateKey =
    searchParams.template ?? (searchParams.familyEnquiryId ? "new_enquiry" : reminderKind ? EMAIL_REMINDER_TEMPLATE_KEY[reminderKind] : null);
  const template = templateKey ? templates.find((t) => t.key === templateKey) : undefined;
  if (template) {
    initial.templateKey = template.key;
    initial.subject = template.subject;
    initial.body = template.body;
  }

  const recipients: Recipient[] = [];
  const missing: MissingEntry[] = [];
  if (searchParams.childId) {
    const child = childById.get(searchParams.childId);
    if (!child) return frame(<NotFound title="Child not found" text="The link may be out of date." />);
    const option = child.options.find((o) => o.isDefault);
    if (option) {
      recipients.push({
        key: option.email.toLowerCase(),
        email: option.email,
        name: option.name,
        relationship: option.relationship,
        childIds: [child.id],
        childNames: [child.name],
        billPayerId: child.billPayerId,
        staffId: null,
        enquiryId: null,
      });
    } else {
      missing.push({
        key: `child-${child.id}`,
        label: child.name,
        detail: "No email on file",
        href: child.billPayerId ? `/finances/clients/${child.billPayerId}` : `/children/${child.id}`,
      });
    }
    if (child.options.length > 1) initial.notice = `${child.name}'s family has ${child.options.length} email addresses on file. Only ${option?.email} is included — add others in Recipients if they should get this too.`;

    let kind = reminderKind;
    let date = searchParams.reminderDate && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.reminderDate) ? searchParams.reminderDate : null;
    // The birthday template opened for one child: their next birthday.
    if (!kind && template && looksLikeBirthdayEmail({ templateKey: template.key, templateReminderDefault: template.reminder_default ?? null, subject: template.subject })) {
      const { data: kid } = await createClient().from("children").select("date_of_birth").eq("id", child.id).maybeSingle();
      const next = birthdayFacts((kid as { date_of_birth?: string | null } | null)?.date_of_birth ?? null, nzTodayDateString(), null).occurrence;
      if (next) [kind, date] = ["birthday", next];
    }
    if (kind && date) {
      const supabase = createClient();
      const { data: existing } = await supabase
        .from("email_messages")
        .select("id, status, sent_at")
        .eq("child_id", child.id)
        .eq("reminder_kind", kind)
        .eq("reminder_event_date", date)
        .neq("status", "failed")
        .maybeSingle();
      if (existing?.status === "draft") redirect(`/email/compose?draftId=${existing.id}`);
      if (existing) initial.notice = `A ${kind} email for ${child.name} was already sent${existing.sent_at ? ` on ${fmtDate(existing.sent_at.slice(0, 10))}` : ""}.`;
      else initial.reminder = { kind, date, childId: child.id };
    }
  }
  if (searchParams.staffId) {
    const s = directory.staff.find((x) => x.id === searchParams.staffId);
    if (!s) return frame(<NotFound title="Staff member not found" text="The link may be out of date." />);
    if (s.email) recipients.push({ key: s.email.toLowerCase(), email: s.email, name: s.name, relationship: "Staff", childIds: [], childNames: [], billPayerId: null, staffId: s.id, enquiryId: null });
    else initial.notice = `${s.name} has no email on file. Search their name in Recipients to enter an address for this email.`;
  }
  if (searchParams.familyEnquiryId) {
    const e = directory.enquiries.find((x) => x.id === searchParams.familyEnquiryId);
    if (!e) return frame(<NotFound title="Enquiry not found" text="It may have been converted or dismissed." />);
    recipients.push({ key: e.email.toLowerCase(), email: e.email, name: e.parentName, relationship: `Enquiry for ${e.childName}`, childIds: [], childNames: [], billPayerId: null, staffId: null, enquiryId: e.id });
  }
  initial.recipients = recipients;
  initial.missing = missing;

  return frame(<ComposeFlow directory={directory} templates={templates} pickable={pickable} sender={sender} initial={initial} testAddresses={testAddresses} />);
}
