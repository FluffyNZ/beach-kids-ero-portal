import Link from "next/link";
import { CertificateRenewals } from "@/components/staff/certificate-renewals";
import { PrepareRenewal } from "@/components/staff/prepare-renewal";
import { fundedRenewal } from "@/lib/certificates/fees";
import { refreshRenewalFees } from "@/lib/email-design/certificate";
import { CERTIFICATE_KEY } from "@/lib/certificates/constants";
import { certificateAdmin, certificateDirectory, certificateDraftId, getCertificateRenewals } from "@/lib/data/certificate-renewals";
import { normaliseAddress } from "@/lib/email/test-email";
import { redirect } from "next/navigation";
import { EmailPage } from "@/components/email/email-page";
import { DesignFlow, type DesignInitial } from "@/components/email/design/design-flow";
import { getDraftBatch, getRecipientDirectory, getScheduledView, getSenderIdentity, getTemplatesForCompose, scheduledInfo } from "@/lib/data/email-hub";
import { ScheduledEmailView } from "@/components/email/scheduled-view";
import { currentFirstVisitLinks, signatureNames } from "@/lib/data/first-visit";
import { firstNameOf, firstVisitDefaults } from "@/lib/email-design/first-visit";
import { BUILT_IN_EMAIL_LABELS, CHRISTMAS_NOTICE, CHRISTMAS_PREVIEW, CHRISTMAS_SUBJECT, CHRISTMAS_TEMPLATE_KEY, christmasDesign, FIRST_VISIT_PREVIEW, FIRST_VISIT_SUBJECT, FIRST_VISIT_TEMPLATE_KEY, firstVisitDesign } from "@/lib/email-design/presets";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { createClient } from "@/lib/supabase/server";
import { WELCOME_TEMPLATE_KEY } from "@/lib/email-design/presets";
import { cloneDesign, contentFingerprint, emptyDesign, isFirstVisit, normalizeDesign, withoutFamily, withHandbookSection } from "@/lib/email-design/model";
import { fmtDate } from "@/lib/finance-format";
import type { EmailReminderKind } from "@/lib/types";
import { birthdayFacts } from "@/lib/data/email";
import { looksLikeBirthdayEmail } from "@/lib/email/birthday-occasion";
import { PAY_PARITY_PROGRESS_TEMPLATE_KEY, PAY_PARITY_STEP_TEMPLATE_KEY, PAY_PARITY_TEMPLATES, STAFF_BIRTHDAY_PREVIEW, STAFF_BIRTHDAY_SUBJECT, STAFF_BIRTHDAY_TEMPLATE_KEY, STAFF_BIRTHDAY_TEMPLATE_LABEL, staffBirthdayDesign } from "@/lib/email-design/presets";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getPhotoAccess } from "@/lib/data/photo-access";
import { getPayParityEmailLinks, payParityEmailContext } from "@/lib/data/pay-parity-email";
import { getPayParityHome } from "@/lib/data/pay-parity-home";
import { PayParityEmailList } from "@/components/staff/pay-parity-emails";
import { isPayParityKind, type PayParityEmailKind } from "@/lib/pay-parity/email-values";
import { nzTodayDateString } from "@/lib/utils";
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
  searchParams: { draftId?: string; template?: string; editTemplate?: string; childId?: string; staffId?: string; reminderKind?: string; reminderDate?: string; payParity?: string; stepChangeId?: string; endorserId?: string; scheduled?: string; familyEnquiryId?: string };
}) {
  if (searchParams.template === CERTIFICATE_KEY && !searchParams.draftId) {
    if (!(await certificateAdmin())) return <NotFound title="Admin only" text="Certificate reminders are for admin logins." />;
    const page = (content: React.ReactNode) => <EmailPage title="Practising certificates" description="Prepare one teacher’s renewal email at a time.">{content}</EmailPage>;
    if (!searchParams.staffId) return page(<CertificateRenewals {...await getCertificateRenewals()} />);
    const teachers = await certificateDirectory().catch(() => null);
    if (!teachers) return page(<NotFound title="Couldn’t load certificates" text="Please try again." />);
    const staff = teachers.find(t => t.staffId === searchParams.staffId);
    if (!staff) return page(<NotFound title="Check qualifications" text="No current certificate date was found for that teacher." />);
    const id = certificateDraftId(staff.staffId, staff.expiry);
    const { data, error } = await createClient().from("email_messages").select("id").eq("id", id).maybeSingle();
    if (error) return page(<NotFound title="Couldn’t check for an existing draft" text="Please try again." />);
    if (data) redirect("/email/design?draftId=" + id);
    const today = nzTodayDateString();
    const options = teachers.filter(t => t.staffId !== staff.staffId && t.expiry >= today)
      .map(t => ({ staffId: t.staffId, name: t.registeredName || t.name, registration: t.registration ?? "", email: t.email }));
    const { staffId, name, email, expiry, category } = staff;
    return page(<PrepareRenewal key={staffId} funded={fundedRenewal(expiry, today)} teacher={{ staffId, name, email, expiry, category }} options={options} selectedId={searchParams.endorserId} />);
  }

  const [directory, templates, testAddresses] = await Promise.all([getRecipientDirectory(), getTemplatesForCompose(), getAuthorisedTestAddresses().catch(() => [] as string[])]);
  const sender = getSenderIdentity();
  const editing = Boolean(searchParams.editTemplate && !searchParams.draftId);
  let invitation = false;
  const frame = (content: React.ReactNode) => (
    <EmailPage
      title={invitation ? "First visit invitation" : editing ? "Edit design template" : "Design email"}
      description={invitation ? "Choose the family, add your reply if they asked something, then check it and send." : editing ? "Change the template itself: its wording, sections and banner artwork. Emails already started from it stay as they are." : "Build the email on the page: click any part to change it, and add sections where you want them."}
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
    photosAvailable: false,
  };
  // Photos (stage 4): "Choose from Photos" for logins with Photos access.
  {
    const access = await getPhotoAccess();
    initial.photosAvailable = access.ready && (access.manage || access.view);
  }

  // Pay parity (0122): admin logins only, from Home. One teacher, their own
  // address, the figures worked out now; an existing draft is reopened.
  const ppKind: PayParityEmailKind | null = searchParams.payParity === "progress" ? "pay_parity_progress" : searchParams.payParity === "step" ? "pay_parity_step" : null;
  if (ppKind || (searchParams.template && searchParams.template.startsWith("pay_parity_"))) {
    const me = await getCurrentProfile();
    if (me?.role !== "admin") return frame(<NotFound title="Admin only" text="Pay parity emails are for admin logins only." />);
  }
  // A pay parity template is only used from Home or Staff → Pay parity, for one teacher.
  if (!ppKind && !searchParams.draftId && !searchParams.editTemplate && searchParams.template?.startsWith("pay_parity_")) {
    // Chosen from Email → Templates: pick the teacher it's for.
    const home = await getPayParityHome();
    if (!home.ready) return frame(<NotFound title="Not ready yet" text="Pay parity emails need the latest database updates (migrations 0121 and 0122) to be run in Supabase first." />);
    const step = searchParams.template === PAY_PARITY_STEP_TEMPLATE_KEY;
    return frame(
      <div className="flex flex-col gap-3">
        <p className="text-sm text-charcoal/70">Pay parity emails are prepared for one teacher at a time, so their own figures and address are used. Choose who it&apos;s for.</p>
        <PayParityEmailList choices={home.choices} show={step ? "step" : "progress"} title={step ? "Step confirmation: choose a teacher" : "Progress email: choose a teacher"} />
      </div>
    );
  }
  if (ppKind && !searchParams.draftId) {
    const staffId = searchParams.staffId ?? "";
    const { ready, links } = await getPayParityEmailLinks();
    if (!ready) return frame(<NotFound title="Not ready yet" text="Pay parity emails need the latest database updates (migrations 0121 and 0122) to be run in Supabase first." />);
    const ctx = await payParityEmailContext(staffId, ppKind, { stepChangeId: searchParams.stepChangeId ?? null });
    if (!ctx.ok || !ctx.figures || ctx.toStep === null) return frame(<NotFound title="Check records first" text={`This email can't be prepared yet: ${ctx.reason ?? "the figures couldn't be worked out."} Open Staff → Pay parity.`} />);
    const existing = links.find((l) => l.staffId === staffId && l.kind === ppKind && l.toStep === ctx.toStep);
    if (existing && (existing.status === "draft" || existing.status === "failed")) redirect(`/email/design?draftId=${existing.emailId}`);
    if (existing) return frame(<NotFound title="Already sent" text={`This email to ${ctx.name} for Step ${ctx.toStep} was already sent${existing.sentAt ? ` on ${fmtDate(existing.sentAt.slice(0, 10))}` : ""}.`} />);
    const key = ppKind === "pay_parity_progress" ? PAY_PARITY_PROGRESS_TEMPLATE_KEY : PAY_PARITY_STEP_TEMPLATE_KEY;
    const saved = templates.find((x) => x.key === key && x.design);
    const builtIn = PAY_PARITY_TEMPLATES[key];
    initial.design = cloneDesign(normalizeDesign(saved?.design ?? builtIn.design()));
    initial.subject = saved?.subject ?? builtIn.subject;
    initial.previewText = saved?.preview_text ?? builtIn.preview_text;
    initial.templateKey = key;
    initial.templateLabel = saved?.label ?? builtIn.label;
    initial.lockRecipients = "Only the teacher's own address";
    const date = ctx.figures.kind === "progress" ? ctx.figures.dataThrough : ctx.figures.effectiveFrom;
    initial.reminder = { kind: ppKind, date, childId: null, staffId, stepChangeId: ctx.stepChangeId };
    if (ctx.recipientProblem || !ctx.email) {
      initial.notice = `${ctx.recipientProblem ?? "They have no email address on file."} It can't be saved or sent until that's fixed on their staff record.`;
    } else {
      initial.recipients = [{ key: ctx.email.toLowerCase(), email: ctx.email, name: ctx.name ?? ctx.email, relationship: "Staff", childIds: [], childNames: [], billPayerId: null, staffId, enquiryId: null }];
      initial.notice =
        ppKind === "pay_parity_step"
          ? `Started from the "${initial.templateLabel}" template for ${ctx.name}. Their step letter is made when this first saves, and attached. Check both, then approve.`
          : `Started from the "${initial.templateLabel}" template for ${ctx.name}. The hours are their own, worked out now; they're checked again before it goes.`;
    }
    return frame(<DesignFlow directory={directory} sender={sender} testAddresses={testAddresses} initial={initial} />);
  }

  if (searchParams.draftId) {
    // Scheduled (or part-way through sending): read-only, never the editor.
    const scheduledView = await getScheduledView(searchParams.draftId);
    if (scheduledView) return frame(<ScheduledEmailView view={scheduledView} editHref={`/email/design?draftId=${scheduledView.leadId}`} justScheduled={searchParams.scheduled === "1"} />);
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
    else if (lead.reminderKind === "birthday" && lead.reminderDate && lead.staffId && batch.length === 1) initial.reminder = { kind: "birthday", date: lead.reminderDate, childId: null, staffId: lead.staffId };
    else if (isPayParityKind(lead.reminderKind) && lead.reminderDate && lead.staffId && batch.length === 1) {
      initial.reminder = { kind: lead.reminderKind, date: lead.reminderDate, childId: null, staffId: lead.staffId };
      initial.lockRecipients = "Only the teacher's own address";
      const letter = lead.attachments.find((a) => a.storage_path.startsWith("pay-parity-letter:"));
      if (letter) initial.attachmentNote = { name: letter.name, href: `/staff/pay-parity/letter/${letter.storage_path.split(":")[1]}` };
    }
    if (lead.templateKey === CERTIFICATE_KEY) {
      const admin = await certificateAdmin();
      if (!admin || !lead.staffId || batch.length !== 1) return frame(<NotFound title="Unavailable" text="An admin can open one teacher’s certificate email at a time." />);
      initial.lockRecipients = "Only the teacher’s own address";
      initial.notice = "This reminder is email only. Choose Preview to print or save a PDF for your records.";
      initial.photosAvailable = false;
    }
    initial.scheduled = await scheduledInfo(batch);
    initial.templateLabel = lead.templateLabel;
    initial.design = normalizeDesign(lead.design);
    initial.templateKey = lead.templateKey;
    initial.savedAt = batch.map((r) => r.updatedAt ?? r.createdAt).sort().reverse()[0];
    if (lead.templateKey === CERTIFICATE_KEY && lead.reminderDate && !initial.scheduled) {
      const updated = refreshRenewalFees(initial.design, lead.reminderDate, nzTodayDateString(), Boolean(lead.approvedAt));
      if (updated !== initial.design) {
        initial.design = updated;
        initial.feesRefreshed = true;
        initial.notice = "We’ve updated the renewal fee information. Please review it before approving. No PDF is attached.";
      }
    }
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
    // The welcome template's handbook paragraph opens as the handbook section (its words kept as the fallback).
    initial.design = t.key === WELCOME_TEMPLATE_KEY ? withHandbookSection(normalizeDesign(t.design)) : normalizeDesign(t.design);
    initial.subject = t.subject;
    initial.previewText = t.preview_text ?? "";
    initial.templateKey = t.key;
    initial.templateLabel = t.label;
    initial.savedAt = t.updated_at;
  } else if (searchParams.template) {
    // The staff birthday design works before migration 0111 saves it as a
    // template (it's built in).
    const builtIn =
      searchParams.template === STAFF_BIRTHDAY_TEMPLATE_KEY
        ? { key: STAFF_BIRTHDAY_TEMPLATE_KEY, label: STAFF_BIRTHDAY_TEMPLATE_LABEL, subject: STAFF_BIRTHDAY_SUBJECT, preview_text: STAFF_BIRTHDAY_PREVIEW, design: staffBirthdayDesign() }
        : searchParams.template === FIRST_VISIT_TEMPLATE_KEY
          ? { key: FIRST_VISIT_TEMPLATE_KEY, label: BUILT_IN_EMAIL_LABELS[FIRST_VISIT_TEMPLATE_KEY], subject: FIRST_VISIT_SUBJECT, preview_text: FIRST_VISIT_PREVIEW, design: firstVisitDesign() }
          : searchParams.template === CHRISTMAS_TEMPLATE_KEY
            ? { key: CHRISTMAS_TEMPLATE_KEY, label: BUILT_IN_EMAIL_LABELS[CHRISTMAS_TEMPLATE_KEY], subject: CHRISTMAS_SUBJECT, preview_text: CHRISTMAS_PREVIEW, design: christmasDesign() }
            : null;
    const t = templates.find((x) => x.key === searchParams.template) ?? (builtIn as (typeof templates)[number] | null);
    if (!t) return frame(<NotFound title="Template not found" text="It may have been removed. Choose another from Email → Templates." />);
    if (!t.design) redirect(`/email/compose?template=${encodeURIComponent(t.key)}`);
    // A fresh copy: no recipients, approval or send date carried over.
    initial.design = cloneDesign(normalizeDesign(t.design));
    initial.subject = t.subject;
    initial.previewText = t.preview_text ?? "";
    initial.templateKey = t.key;
    initial.templateLabel = t.label;
    // Only while it still starts from the built-in dates.
    if (t.key === CHRISTMAS_TEMPLATE_KEY && t === builtIn) initial.notice = CHRISTMAS_NOTICE;
  }

  // First visit invitation (p206): its links as they are now, the names that
  // can sign it, and (from an open enquiry) that family. Opening it saves
  // and sends nothing.
  if (initial.mode !== "template" && isFirstVisit(initial.design)) {
    invitation = true;
    const key = initial.templateKey;
    const stored = templates.find((x) => x.key === key && x.design && isFirstVisit(normalizeDesign(x.design)));
    const [now, staffNames] = await Promise.all([currentFirstVisitLinks(), signatureNames().catch(() => [] as string[])]);
    const links = { enrol: now.enrol, handbook: now.handbook };
    initial.photosAvailable = false;
    initial.templateLabel = initial.templateLabel ?? BUILT_IN_EMAIL_LABELS[FIRST_VISIT_TEMPLATE_KEY];
    initial.firstVisit = {
      base: { subject: stored?.subject ?? FIRST_VISIT_SUBJECT, previewText: stored?.preview_text ?? FIRST_VISIT_PREVIEW },
      baseDesign: withoutFamily(normalizeDesign(stored?.design ?? firstVisitDesign())),
      links,
      enrolReady: now.enrolReady,
      staffNames,
      replyTo: sender.from.match(/<([^>]+)>/)?.[1] ?? sender.from,
      existing: null,
    };
    const saved = initial.design.firstVisit;
    if (!saved) initial.design = { ...withoutFamily(initial.design), firstVisit: firstVisitDefaults(links) };
    else if (saved.links.enrol !== links.enrol || saved.links.handbook !== links.handbook) {
      // Part of what's approved: a changed link means looking at it again.
      initial.design = { ...initial.design, firstVisit: { ...saved, links } };
      initial.feesRefreshed = true;
      if (initial.approval) {
        initial.approval = null;
        initial.notice = "The handbook or enrolment form link has changed since this was approved. Check the email, then approve it again.";
      }
    }
    if (searchParams.draftId) {
      const linked = initial.recipients[0]?.enquiryId;
      if (linked && !directory.enquiries.some((e) => e.id === linked)) initial.notice = "This family's enquiry isn't open any more (it was converted or dismissed). Reopen it in Email → Enquiries before sending this.";
    } else {
      initial.notice = null;
      const asked = searchParams.familyEnquiryId;
      if (asked) {
        // Only an enquiry that's open right now, from this login's own list.
        const e = directory.enquiries.find((x) => x.id === asked);
        if (!e)
          return frame(
            <div className="flex flex-col items-start gap-3 rounded-2xl border border-charcoal/10 bg-white p-6" data-enquiry-closed>
              <h2 className="text-lg font-semibold text-charcoal">This enquiry isn&apos;t open</h2>
              <p className="text-sm text-charcoal/70">It may have been converted, dismissed or removed. Reopen it in Enquiries to send from it, or start an invitation without it.</p>
              <span className="flex flex-wrap gap-2">
                <Link href="/email/enquiries" className="btn-secondary">
                  Enquiries
                </Link>
                <Link href={`/email/design?template=${FIRST_VISIT_TEMPLATE_KEY}`} className="btn-secondary">
                  Start without an enquiry
                </Link>
              </span>
            </div>
          );
        initial.recipients = [{ key: e.email.trim().toLowerCase(), email: e.email.trim(), name: e.parentName, relationship: `Enquiry for ${e.childName}`, childIds: [], childNames: [], billPayerId: null, staffId: null, enquiryId: e.id }];
        initial.design = { ...initial.design, firstVisit: { ...initial.design.firstVisit!, parent: firstNameOf(e.parentName), child: firstNameOf(e.childName) } };
        const { data: other } = await (createClient().from("email_messages") as any)
          .select("id, status, scheduled_for, design, created_at")
          .eq("family_enquiry_id", e.id)
          .in("status", ["draft", "failed"])
          .order("created_at", { ascending: false })
          .limit(10);
        const open = ((other ?? []) as Array<{ id: string; status: string; scheduled_for: string | null; design: unknown }>).find((r) => r.design && isFirstVisit(normalizeDesign(r.design)));
        if (open) initial.firstVisit.existing = { href: `/email/design?draftId=${open.id}`, label: open.scheduled_for && open.status === "draft" ? "An invitation to this family is already scheduled." : "There's already an unsent invitation for this family." };
      }
    }
  }

  const isBirthdayTemplate = () =>
    looksLikeBirthdayEmail({
      templateKey: initial.templateKey,
      templateReminderDefault: templates.find((x) => x.key === initial.templateKey)?.reminder_default ?? null,
      subject: initial.subject,
    });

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
    let kind = KINDS.find((k) => k === searchParams.reminderKind);
    let date = searchParams.reminderDate && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.reminderDate) ? searchParams.reminderDate : null;
    // A birthday template opened for one child (from their page or Email →
    // Templates): it's for their next birthday.
    if (!kind && isBirthdayTemplate()) {
      const { data: kid } = await createClient().from("children").select("date_of_birth").eq("id", child.id).maybeSingle();
      const next = birthdayFacts((kid as { date_of_birth?: string | null } | null)?.date_of_birth ?? null, nzTodayDateString(), null).occurrence;
      if (next) [kind, date] = ["birthday", next];
    }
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

  // A staff member (Home → a staff birthday → Prepare birthday email).
  if (!searchParams.draftId && !searchParams.editTemplate && !searchParams.childId && searchParams.staffId) {
    const person = directory.staff.find((x) => x.id === searchParams.staffId);
    if (!person) return frame(<NotFound title="Staff member not found" text="The link may be out of date." />);
    const notes: string[] = [];
    if (person.email) {
      initial.recipients = [
        { key: person.email.toLowerCase(), email: person.email, name: person.name, relationship: "Staff", childIds: [], childNames: [], billPayerId: null, staffId: person.id, enquiryId: null },
      ];
    } else {
      notes.push(`${person.name} has no email on file. Add one on their staff record, or enter an address in Recipients.`);
    }
    let date = searchParams.reminderKind === "birthday" && searchParams.reminderDate && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.reminderDate) ? searchParams.reminderDate : null;
    if (!date && isBirthdayTemplate()) {
      const { data: row } = await createClient().from("staff").select("date_of_birth").eq("id", person.id).maybeSingle();
      date = birthdayFacts((row as { date_of_birth?: string | null } | null)?.date_of_birth ?? null, nzTodayDateString(), null).occurrence;
    }
    if (date) {
      const { data: existing } = await createClient()
        .from("email_messages")
        .select("id, status, sent_at, design")
        .eq("staff_id", person.id)
        .eq("reminder_kind", "birthday")
        .eq("reminder_event_date", date)
        .neq("status", "failed")
        .limit(1)
        .maybeSingle();
      if (existing?.status === "draft") redirect(existing.design ? `/email/design?draftId=${existing.id}` : `/email/compose?draftId=${existing.id}`);
      if (existing) notes.push(`A birthday email for ${person.name} was already sent${existing.sent_at ? ` on ${fmtDate(String(existing.sent_at).slice(0, 10))}` : ""}.`);
      else initial.reminder = { kind: "birthday", date, childId: null, staffId: person.id };
    }
    if (initial.templateLabel) notes.unshift(`Started from the "${initial.templateLabel}" template for ${person.name}. This is a new draft: changing it won't change the template.`);
    initial.notice = notes.join(" ") || null;
  }

  if (initial.templateKey === CERTIFICATE_KEY) {
    const admin = await certificateAdmin();
    const own = testAddresses.filter(a => a === normaliseAddress(admin?.email) && a !== initial.recipients[0]?.key);
    return frame(<DesignFlow key={initial.batchIds[0]} directory={directory} sender={sender} testAddresses={own} initial={initial} />);
  }
  return frame(<DesignFlow directory={directory} sender={sender} testAddresses={testAddresses} initial={initial} />);
}
