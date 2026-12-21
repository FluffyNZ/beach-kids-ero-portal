import "server-only";
import { buildFamilyEmail } from "@/lib/email/family-email";
import { getResendClient } from "@/lib/email/resend-client";
import { hasUnresolvedPlaceholders } from "@/lib/email/template-email";
import type { Design } from "@/lib/email-design/model";
import { designToText } from "@/lib/email-design/render";
import { WELCOME_TEMPLATE_KEY } from "@/lib/email-design/presets";

// Welcome emails, stage 2: delivering ONE person's copy. The record kept in
// Email history is `stored`; what's delivered is `live`. They're the same
// unless the copy carries a personal sign-in code: then `stored` shows dots
// where `live` has the digits, so the code is never written to the database,
// a log or an error message. It exists only in memory for this one send.

export type WelcomeDelivery = { ok: true; messageId: string } | { ok: false; error: string; messageId: string | null; alreadySent?: boolean; uncertain?: boolean };

const RAW_FIELD = /\{\{\w+\}\}/;

export async function deliverWelcomeCopy(
  db: any,
  input: {
    onboardingId: string;
    familyId: string;
    /** Set when the copy is about one child only. */
    childId: string | null;
    userId: string | null;
    recipient: { name: string; email: string };
    stored: { subject: string; previewText: string; design: Design };
    /** The delivered design when it differs from the stored one (a sign-in code). */
    liveDesign?: Design;
    /** Which email this copy is (the welcome unless said): how email history names it. */
    templateKey?: string;
  }
): Promise<WelcomeDelivery> {
  const live = input.liveDesign ?? input.stored.design;
  const check = `${input.stored.subject} ${input.stored.previewText} ${JSON.stringify(input.stored.design)}`;
  if (RAW_FIELD.test(check) || hasUnresolvedPlaceholders(check)) return { ok: false, error: "A detail in this copy isn't filled in, so it wasn't sent.", messageId: null };

  const now = new Date().toISOString();
  // The record first. One per person per welcome: the database refuses a second unless the first failed.
  const { data: row, error: insertError } = await db
    .from("email_messages")
    .insert({
      template_key: input.templateKey ?? WELCOME_TEMPLATE_KEY,
      bill_payer_id: input.familyId,
      child_id: input.childId,
      recipient_name: input.recipient.name,
      recipient_email: input.recipient.email,
      subject: input.stored.subject,
      preview_text: input.stored.previewText,
      body: designToText(input.stored.design),
      design: input.stored.design,
      status: "sending",
      approved_at: now,
      approved_by: input.userId,
      created_by: input.userId,
      send_claimed_at: now,
      last_send_attempt_at: now,
      send_attempts: 1,
      onboarding_email_id: input.onboardingId,
    })
    .select("id")
    .single();
  if (insertError || !row) {
    if (insertError?.code === "23505" || /duplicate key|one_per_onboarding_recipient/i.test(insertError?.message ?? "")) return { ok: false, error: "Already sent, or being sent right now.", messageId: null, alreadySent: true };
    return { ok: false, error: `Couldn't record this copy, so it wasn't sent: ${insertError?.message ?? "unknown error"}`, messageId: null };
  }
  const id = String(row.id);
  const fail = async (message: string): Promise<WelcomeDelivery> => {
    await db.from("email_messages").update({ status: "failed", error_message: message.slice(0, 500) }).eq("id", id);
    return { ok: false, error: message, messageId: id };
  };
  try {
    const message = await buildFamilyEmail({ subject: input.stored.subject, body: designToText(live), attachments: [], design: live, previewText: input.stored.previewText }, db);
    // Only this person: no cc, no bcc. The key means a repeated request can't deliver twice.
    const { data, error } = await getResendClient().emails.send(
      { ...message, to: [input.recipient.email], tags: [{ name: "earlydesk_welcome", value: "true" }] } as any,
      { idempotencyKey: `earlydesk-welcome-${id}` } as any
    );
    if (error) return fail(`The sending service refused it: ${error.message ?? "no reason given"}`);
    if (!data?.id) return fail("The sending service didn't confirm it.");
    await db.from("email_messages").update({ status: "sent", sent_at: new Date().toISOString(), provider_message_id: data.id, error_message: null }).eq("id", id);
    return { ok: true, messageId: id };
  } catch (err) {
    // No answer (a timeout or a lost connection): it may or may not have gone.
    // Left "sending", never counted as failed or sent: it's checked again with
    // the same delivery key (which can't deliver twice), or confirmed by
    // someone, before anything else is tried.
    void err;
    return { ok: false, error: "The sending service didn't answer, so it isn't known whether this copy went. It will be checked before anything is tried again.", messageId: id, uncertain: true };
  }
}
