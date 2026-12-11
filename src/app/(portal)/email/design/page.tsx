import Link from "next/link";
import { redirect } from "next/navigation";
import { EmailPage } from "@/components/email/email-page";
import { DesignFlow, type DesignInitial } from "@/components/email/design/design-flow";
import { getDraftBatch, getRecipientDirectory, getSenderIdentity, getTemplatesForCompose } from "@/lib/data/email-hub";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { createClient } from "@/lib/supabase/server";
import { cloneDesign, contentFingerprint, emptyDesign, normalizeDesign } from "@/lib/email-design/model";
import type { Recipient } from "@/components/email/recipient-picker";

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

export default async function DesignEmailPage({ searchParams }: { searchParams: { draftId?: string; template?: string } }) {
  const [directory, templates, testAddresses] = await Promise.all([getRecipientDirectory(), getTemplatesForCompose(), getAuthorisedTestAddresses().catch(() => [] as string[])]);
  const sender = getSenderIdentity();
  const frame = (content: React.ReactNode) => (
    <EmailPage title="Design email" description="Build the email on the page: click any part to change it, and add sections where you want them.">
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

  return frame(<DesignFlow directory={directory} sender={sender} testAddresses={testAddresses} initial={initial} />);
}
