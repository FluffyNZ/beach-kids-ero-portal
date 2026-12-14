import Link from "next/link";
import { redirect } from "next/navigation";
import { EmailPage } from "@/components/email/email-page";
import { DesignFlow, type DesignInitial } from "@/components/email/design/design-flow";
import { getDraftBatch, getRecipientDirectory, getSenderIdentity, getTemplatesForCompose, scheduledInfo } from "@/lib/data/email-hub";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { createClient } from "@/lib/supabase/server";
import { cloneDesign, contentFingerprint, emptyDesign, normalizeDesign } from "@/lib/email-design/model";
import { fmtDate } from "@/lib/finance-format";
import type { EmailReminderKind } from "@/lib/types";
import type { Recipient } from "@/components/email/recipient-picker";

const KINDS: EmailReminderKind[] = ["birthday", "welcome", "farewell"];

export const metadata = { title: "Design email" };
export const dynamic = "force-dynamic";
// Sending to a group happens in small batches, each well inside this limit.
export const maxDuration = 60;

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

export default async function DesignEmailPage({
  searchParams,
}: {
  searchParams: { draftId?: string; template?: string; editTemplate?: string; childId?: string; reminderKind?: string; reminderDate?: string };
}) {
  const [directory, templates, testAddresses] = await Promise.all([getRecipientDirectory(), getTemplatesForCompose(), getAuthorisedTestAddresses().catch(() => [] as string[])]);
  const sender = getSenderIdentity();
  const editing = Boolean(searchParams.editTemplate && !searchParams.draftId);
  const frame = (content: React.ReactNode) => (
    <EmailPage
      title={editing ? "Edit design template" : "Design email"}
      description={editing ? "Change the template itself: its wording, sections and banner artwork. Emails already started from it stay as they are." : "Build the email on the page: click any part to change it, and add sections where you want them."}
    >
      {content}
    </EmailPage>
  );

  const initial: DesignInitial = {
    batchIds: [],
    recipients: [],
    subject: "",
    previewText: "",
    design: emptyDesign(),
    templateKey: null,
    templateLabel: null,
    savedAt: null,
    approval: null,
    failedNote: null,
    reminder: null,
    mode: "draft",
    notice: null,
  };

  if (searchParams.draftId) {
    const batch = await getDraftBatch(searchParams.draftId);
    if (batch.length === 0) return frame(<NotFound title="Draft not found" text="It may have been sent or discarded. Check Email history." />);
    if (batch[0].status !== "draft" && batch[0].status !== "failed") redirect(`/email/history?open=${batch[0].id}`);
    if (!batch[0].design) redirect(`/email/compose?draftId=${batch[0].id}`);
    const lead = batch[0];
    const childById = new Map(directory.children.map((c) => [c.id, c]));
    initial.batchIds = batch.map((r) => r.id);
    initial.recipients = batch.map((r): Recipient => {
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
    initial.subject = lead.subject;
    initial.previewText = lead.previewText ?? "";
    if (lead.reminderKind && lead.reminderDate && lead.childId) initial.reminder = { kind: lead.reminderKind, date: lead.reminderDate, childId: lead.childId };
    initial.scheduled = await scheduledInfo(batch);
    initial.design = normalizeDesign(lead.design);
    initial.templateKey = lead.templateKey;
    initial.templateLabel = lead.templateLabel;
    initial.savedAt = batch.map((r) => r.updatedAt ?? r.createdAt).sort().reverse()[0];
    const fp = contentFingerprint({ subject: lead.subject, previewText: lead.previewText ?? "", design: initial.design, recipients: batch.map((r) => r.recipientEmail) });
    if (batch.every((r) => r.approvedAt && r.approvedHash === fp)) {
      const { data } = lead.approvedBy ? await createClient().from("profiles").select("full_name").eq("id", lead.approvedBy).maybeSingle() : { data: null };
      initial.approval = { at: lead.approvedAt!, byName: (data as { full_name?: string } | null)?.full_name ?? null, hash: fp };
    }
    const failed = batch.filter((r) => r.status === "failed");
    if (failed.length) initial.failedNote = `${failed.length === 1 ? "1 email" : `${failed.length} emails`} in this draft didn't send last time: ${failed[0].error ?? "no reason recorded"}.`;
  } else if (searchParams.editTemplate) {
    // Editing a design template itself: no recipients, nothing is sent.
    const t = templates.find((x) => x.key === searchParams.editTemplate);
    if (!t) return frame(<NotFound title="Template not found" text="It may have been removed. Choose another from Email → Templates." />);
    if (!t.design) redirect("/email/templates");
    initial.mode = "template";
    initial.design = normalizeDesign(t.design);
    initial.subject = t.subject;
    initial.previewText = t.preview_text ?? "";
    initial.templateKey = t.key;
    initial.templateLabel = t.label;
    initial.savedAt = t.updated_at;
  } else if (searchParams.template) {
    const t = templates.find((x) => x.key === searchParams.template);
    if (!t) return frame(<NotFound title="Template not found" text="It may have been removed. Choose another from Email → Templates." />);
    if (!t.design) redirect(`/email/compose?template=${encodeURIComponent(t.key)}`);
    // A fresh copy: no recipients, approval or send date carried over.
    initial.design = cloneDesign(normalizeDesign(t.design));
    initial.subject = t.subject;
    initial.previewText = t.preview_text ?? "";
    initial.templateKey = t.key;
    initial.templateLabel = t.label;
  }

  // From a reminder or a child's page: that child's family, and the
  // occasion it's for (so the age is the one at that birthday).
  if (!searchParams.draftId && !searchParams.editTemplate && searchParams.childId) {
    const child = directory.children.find((c) => c.id === searchParams.childId);
    if (!child) return frame(<NotFound title="Child not found" text="The link may be out of date." />);
    const option = child.options.find((o) => o.isDefault);
    const notes: string[] = [];
    if (option) {
      initial.recipients = [
        { key: option.email.toLowerCase(), email: option.email, name: option.name, relationship: option.relationship, childIds: [child.id], childNames: [child.name], billPayerId: child.billPayerId, staffId: null, enquiryId: null },
      ];
      if (child.options.length > 1) notes.push(`${child.name}'s family has ${child.options.length} email addresses on file. Only ${option.email} is included. Add others in Recipients if they should get this too.`);
    } else {
      notes.push(`${child.name} has no family email on file. Add one on their record, or choose who it's to in Recipients.`);
    }
    const kind = KINDS.find((k) => k === searchParams.reminderKind);
    const date = searchParams.reminderDate && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.reminderDate) ? searchParams.reminderDate : null;
    if (kind && date) {
      const { data: existing } = await createClient()
        .from("email_messages")
        .select("id, status, sent_at, design")
        .eq("child_id", child.id)
        .eq("reminder_kind", kind)
        .eq("reminder_event_date", date)
        .neq("status", "failed")
        .maybeSingle();
      if (existing?.status === "draft") redirect(existing.design ? `/email/design?draftId=${existing.id}` : `/email/compose?draftId=${existing.id}`);
      if (existing) notes.push(`A ${kind} email for ${child.name} was already sent${existing.sent_at ? ` on ${fmtDate(String(existing.sent_at).slice(0, 10))}` : ""}.`);
      else initial.reminder = { kind, date, childId: child.id };
    }
    if (initial.templateLabel) notes.unshift(`Started from the "${initial.templateLabel}" template for ${child.name}. This is a new draft: changing it won't change the template.`);
    initial.notice = notes.join(" ") || null;
  }

  return frame(<DesignFlow directory={directory} sender={sender} testAddresses={testAddresses} initial={initial} />);
}
