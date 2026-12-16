"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { certificateAdmin, certificateDirectory, certificateDraftId } from "@/lib/data/certificate-renewals";
import { senderValues } from "@/lib/data/pay-parity-email";
import { CERTIFICATE_KEY } from "@/lib/certificates/constants";
import { certificateDesign } from "@/lib/email-design/certificate";
import { normalizeDesign } from "@/lib/email-design/model";
import { designToText } from "@/lib/email-design/render";
import { isValidEmail } from "@/lib/email-format";
import { nzTodayDateString } from "@/lib/utils";

type Input = {
  staffId: string;
  expiry: string;
  firstName: string;
  endorser: { staffId: string; name: string; email: string; registration: string } | null;
};

/** The teacher and destination come from their record, never from the form.
 * The endorser is mentioned in the message only; they are not a recipient. */
export async function prepareRenewal(input: Input): Promise<{ id: string } | { error: string }> {
  const me = await certificateAdmin();
  if (!me) return { error: "Only an admin can prepare a practising certificate reminder." };
  const teachers = await certificateDirectory();
  const teacher = teachers.find(t => t.staffId === input.staffId);
  if (!teacher || teacher.expiry !== input.expiry) return { error: "The certificate record has changed. Refresh the page and check the expiry." };
  if (!isValidEmail(teacher.email)) return { error: "Add the teacher’s own email address on their profile first." };
  if (teachers.some(t => t !== teacher && t.email === teacher.email)) return { error: "This address is shared by two teachers. Check the teacher’s own email address first." };
  const firstName = input.firstName.trim();
  if (!firstName || firstName.length > 60) return { error: "Check the name in the greeting." };
  const endorser = input.endorser;
  if (endorser) {
    const person = teachers.find(t => t.staffId === endorser.staffId);
    if (endorser.staffId !== "external" && (!person || person.expiry < nzTodayDateString())) return { error: "Check the endorser’s current certificate." };
    if (teacher === person || teacher.email === endorser.email.trim().toLowerCase() || endorser.registration === teacher.registration)
      return { error: "Choose a different person to endorse this application." };
    if (!endorser.name.trim() || endorser.name.length > 100 || !/^\d{3,10}$/.test(endorser.registration) || !isValidEmail(endorser.email))
      return { error: "Check the endorser’s full name, registration number and email address." };
  }
  const id = certificateDraftId(teacher.staffId, teacher.expiry);
  const sender = await senderValues();
  const message = certificateDesign({
    firstName, category: teacher.category, expiry: teacher.expiry, endorser, today: nzTodayDateString(),
    senderName: sender.sender_name || me.full_name, senderRole: sender.sender_role ?? "", centreName: sender.centre_name ?? "",
  });
  const design = normalizeDesign(message.design);
  const db = createClient();
  const { error } = await db.from("email_messages").insert({
    id, created_by: me.id, template_key: CERTIFICATE_KEY, staff_id: teacher.staffId,
    reminder_event_date: teacher.expiry, recipient_name: teacher.name, recipient_email: teacher.email,
    subject: message.subject, preview_text: message.previewText, body: designToText(design), design, status: "draft", attachments: [],
  });
  if (error) {
    if (error.code !== "23505") return { error: "The renewal draft couldn’t be saved. Please try again." };
    const { data } = await db.from("email_messages").select("id").eq("id", id).eq("staff_id", teacher.staffId).eq("template_key", CERTIFICATE_KEY).maybeSingle();
    if (!data) return { error: "Check Email history before preparing another reminder." };
  }
  revalidatePath("/dashboard");
  revalidatePath("/email/history");
  return { id };
}
