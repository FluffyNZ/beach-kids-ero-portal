import "server-only";
// First visit invitation (p206): the facts it needs from the server, and
// the last checks before it's approved, scheduled or sent. Reads only.

import { createClient } from "@/lib/supabase/server";
import { publishedHandbookLink } from "@/lib/handbook/link";
import { isFirstVisit, normalizeDesign } from "@/lib/email-design/model";
import { enrolHref, handbookShown } from "@/lib/email-design/first-visit";

export type FirstVisitLinks = { enrol: string; handbook: string };

/** The centre's saved enrolment form link. `ready` is false until migration
 * 0158 has been run (the link can't be saved yet). */
export async function savedEnrolLink(client?: any): Promise<{ ready: boolean; url: string }> {
  const { data, error } = await ((client ?? createClient()) as any).from("family_email_settings").select("enrol_url").maybeSingle();
  if (error) return { ready: false, url: "" };
  return { ready: true, url: enrolHref((data as { enrol_url?: string | null } | null)?.enrol_url) };
}

/** The two links as they are right now. */
export async function currentFirstVisitLinks(client?: any): Promise<FirstVisitLinks & { enrolReady: boolean }> {
  const [enrol, handbook] = await Promise.all([savedEnrolLink(client), publishedHandbookLink()]);
  return { enrol: enrol.url, handbook: handbook?.url ?? "", enrolReady: enrol.ready };
}

/** Names that can go above the team signature: the centre's own admin and
 * manager logins, the signed-in person first. */
export async function signatureNames(): Promise<string[]> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];
  const { data } = await (supabase.from("profiles") as any).select("id, full_name, role, active").in("role", ["admin", "manager"]);
  const rows = ((data ?? []) as Array<{ id: string; full_name: string | null; active: boolean | null }>).filter((r) => r.active !== false && r.full_name?.trim());
  rows.sort((a, b) => Number(b.id === user.id) - Number(a.id === user.id) || a.full_name!.localeCompare(b.full_name!));
  return Array.from(new Set(rows.map((r) => r.full_name!.trim())));
}

const HANDBOOK_CHANGED = "The whānau handbook isn't published at the address this email was checked with any more. Open the email again so that section is updated, then approve it.";
const ENROL_CHANGED = "The online enrolment form link has changed or been removed since this email was checked. Open the email again so the button is updated, then approve it.";

/** Why this invitation can't go (null = fine, or it isn't one). Its links
 * must still be the centre's own current ones, and an enquiry it came from
 * must still be open and still be that person's. */
export async function firstVisitProblem(rows: any[], client?: any): Promise<string | null> {
  const design = rows[0]?.design ? normalizeDesign(rows[0].design) : null;
  if (!design || !isFirstVisit(design)) return null;
  const f = design.firstVisit;
  if (!f) return "This invitation isn't set up for a family. Start a new one from Email → Templates.";
  if (rows.length !== 1) return "A first visit invitation goes to one family at a time.";
  const row = rows[0];
  if (row.child_id || row.staff_id || row.bill_payer_id) return "A first visit invitation is for a family who isn't enrolled yet. Choose an open enquiry or type an email address.";
  if (f.show.enrol || handbookShown(f)) {
    const now = await currentFirstVisitLinks(client);
    if (f.show.enrol && f.links.enrol !== now.enrol) return ENROL_CHANGED;
    if (handbookShown(f) && f.links.handbook !== now.handbook) return HANDBOOK_CHANGED;
  }
  if (row.family_enquiry_id) return enquiryProblem(row.family_enquiry_id, row.recipient_email, client);
  return null;
}

export async function enquiryProblem(id: string, email: string, client?: any): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return "That enquiry couldn't be found.";
  const { data, error } = await ((client ?? createClient()) as any).from("family_enquiries").select("id, parent_email, status").eq("id", id).maybeSingle();
  if (error || !data) return "That enquiry couldn't be found. Choose the family again.";
  if (String(data.parent_email).trim().toLowerCase() !== email.trim().toLowerCase()) return "The email address on this enquiry has changed. Choose the family again so it goes to the right address.";
  if (data.status !== "enquiry") return `This enquiry has been marked ${data.status === "converted" ? "converted" : "dismissed"}, so an invitation can't be sent from it. Reopen it in Email → Enquiries first.`;
  return null;
}
