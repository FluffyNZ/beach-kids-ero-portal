import "server-only";
import { createHash } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { CERTIFICATE_KEY, CERTIFICATE_CHOOSER } from "@/lib/certificates/constants";
import { resolveCertificates, CERTIFICATE_DOC_SELECT, CERTIFICATE_QUAL_SELECT } from "@/lib/certificates/records";
import { FUNDED_NOTE_ID, fundedRenewal } from "@/lib/certificates/fees";
import { normalizeDesign } from "@/lib/email-design/model";
import { isValidEmail } from "@/lib/email-format";
import { normaliseAddress } from "@/lib/email/test-email";
import { fmtDateTime as formatDateTime } from "@/lib/finance-format";
import { nzTodayDateString } from "@/lib/utils";

type Client = ReturnType<typeof createClient>;
export type CertificateItem = {
  staffId: string; name: string; expiry: string; category: string; days: number;
  state: "ready" | "draft" | "scheduled" | "sent" | "failed" | "missing";
  href: string; action: string; detail: string;
};

export async function certificateAdmin() {
  const me = await getCurrentProfile();
  return me?.role === "admin" && (me as { active?: boolean }).active !== false ? me : null;
}

// A stable UUID per occurrence makes simultaneous Prepare clicks safe even
// across tabs. The existing primary key arbitrates; never upsert over edits.
export function certificateDraftId(staffId: string, expiry: string) {
  const hash = createHash("sha256").update([CERTIFICATE_KEY, staffId, expiry].join(":")).digest("hex");
  return [hash.slice(0, 8), hash.slice(8, 12), "8" + hash.slice(13, 16), "a" + hash.slice(17, 20), hash.slice(20, 32)].join("-");
}

async function certificates(db: Client, staffId?: string) {
  let docs = db.from("staff_documents").select(CERTIFICATE_DOC_SELECT).in("category", ["other", "qualification"]).not("expiry_date", "is", null);
  let quals = db.from("staff_qualifications").select(CERTIFICATE_QUAL_SELECT);
  if (staffId) {
    docs = docs.eq("staff_id", staffId);
    quals = quals.eq("staff_id", staffId);
  }
  const [d, q] = await Promise.all([docs, quals]);
  if (d.error || q.error) throw new Error("Could not read practising certificates.");
  return resolveCertificates(d.data ?? [], q.data ?? []);
}

type Teacher = { id: string; full_name: string; email: string | null };
export async function certificateDirectory() {
  if (!(await certificateAdmin())) return [];
  const db = createClient();
  const [staff, current] = await Promise.all([
    db.from("staff").select("id, full_name, email").eq("status", "active").order("full_name"),
    certificates(db),
  ]);
  if (staff.error) throw new Error("Could not load active teachers.");
  return ((staff.data ?? []) as Teacher[]).flatMap((s) => {
    const c = current.get(s.id);
    return c ? [{ ...c, name: s.full_name, email: normaliseAddress(s.email) }] : [];
  });
}

type Link = { id: string; status: string; scheduled_for: string | null; sent_at: string | null };

export async function getCertificateRenewals(): Promise<{ items: CertificateItem[]; error: string | null }> {
  try {
    const teachers = await certificateDirectory();
    if (!teachers.length) return { items: [], error: null };
    const { data, error } = await createClient().from("email_messages").select("id, status, scheduled_for, sent_at")
      .eq("template_key", CERTIFICATE_KEY).in("id", teachers.map(t => certificateDraftId(t.staffId, t.expiry)));
    if (error) throw new Error("Could not load email status.");
    const links = new Map((data as Link[]).map(row => [row.id, row]));
    const today = nzTodayDateString();
    const items = teachers.map(({ staffId, name, expiry, category, email }): CertificateItem => {
      const link = links.get(certificateDraftId(staffId, expiry));
      const base = { staffId, name, expiry, category, days: (Date.parse(expiry) - Date.parse(today)) / 86400000 };
      if (link) {
        if (link.status === "sent" || link.status === "sending") {
          return { ...base, state: "sent", action: "View email", href: "/email/history?open=" + link.id, detail: link.status === "sending" ? "Sending" : "Sent " + formatDateTime(link.sent_at) };
        }
        const href = "/email/design?draftId=" + link.id;
        if (link.status === "failed") return { ...base, state: "failed", action: "Review draft", href, detail: "Not sent" };
        if (link.scheduled_for) return { ...base, state: "scheduled", action: "Review schedule", href, detail: "Scheduled for " + formatDateTime(link.scheduled_for) };
        return { ...base, state: "draft", action: "Open draft", href, detail: "Draft started" };
      }
      if (!isValidEmail(email)) return { ...base, state: "missing", action: "Check staff profile", href: "/staff/" + staffId, detail: "Needs a valid email address" };
      return { ...base, state: "ready", href: CERTIFICATE_CHOOSER + "&staffId=" + staffId, action: "Prepare email", detail: "" };
    });
    return { items: items.sort((a, b) => a.days - b.days || a.name.localeCompare(b.name)), error: null };
  } catch {
    return { items: [], error: "Couldn’t load certificate renewals. Please refresh to try again." };
  }
}

type RenewalRow = {
  id: string; template_key?: string | null; staff_id?: string | null; reminder_event_date?: string | null;
  recipient_email: string; child_id?: string | null; bill_payer_id?: string | null; family_enquiry_id?: string | null;
  design?: unknown; attachments?: unknown;
};

/** Called on approval and again just before delivery, including by the
 * scheduler which runs without a signed-in session. Never retarget a draft. */
export async function renewalProblem(rows: RenewalRow[], scheduler?: Client, sendDate = nzTodayDateString()): Promise<string | null> {
  const row = rows.find(r => r.template_key === CERTIFICATE_KEY);
  if (!row) return null;
  if (!scheduler && !(await certificateAdmin())) return "Only an admin can manage certificate renewal emails.";
  const { staff_id: id, reminder_event_date: expiry } = row;
  if (rows.length !== 1 || !id || !expiry || !row.design || row.child_id || row.bill_payer_id || row.family_enquiry_id || row.id !== certificateDraftId(id, expiry))
    return "Prepare a separate certificate renewal email from the teacher’s profile.";
  if (!fundedRenewal(expiry, sendDate) && normalizeDesign(row.design).blocks.some(b => b.id === FUNDED_NOTE_ID)) {
    return "The funded renewal note isn’t valid on that date. Choose an earlier date or reopen the draft, remove any outdated funding section and approve again.";
  }
  if (!Array.isArray(row.attachments) || row.attachments.length) return "Certificate reminders must be sent without attachments.";
  try {
    const db = scheduler ?? createClient();
    const [records, staff] = await Promise.all([
      certificates(db, id),
      db.from("staff").select("status, email").eq("id", id).maybeSingle(),
    ]);
    if (staff.error || !staff.data) return "Couldn’t verify the teacher’s record.";
    if (staff.data.status !== "active" || !isValidEmail(normaliseAddress(staff.data.email)) || normaliseAddress(staff.data.email) !== normaliseAddress(row.recipient_email))
      return "The teacher or their email address has changed. Check the staff profile and prepare a new reminder.";
    if (records.get(id)?.expiry !== expiry) return "The practising certificate expiry has changed. Check the current date on the teacher’s profile.";
    return null;
  } catch {
    return "Couldn’t verify the current certificate. Try again before sending.";
  }
}
