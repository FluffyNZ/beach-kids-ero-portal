"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCodeEmail, childNamesFor } from "@/lib/sign-in-codes/code-email";
import { SIGN_IN_CODE_PREVIEW, SIGN_IN_CODE_SUBJECT, SIGN_IN_CODE_TEMPLATE_KEY, signInCodeDesign } from "@/lib/email-design/presets";
import { designToText } from "@/lib/email-design/render";
import { buildFamilyEmail } from "@/lib/email/family-email";
import { getResendClient } from "@/lib/email/resend-client";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { explainTestSendError, normaliseAddress } from "@/lib/email/test-email";
import { PIN_HIDDEN, pinOk } from "@/lib/onboarding/welcome";

// "Your sign-in code" email. Admin logins only. Checked again from the records at every step.
// The code is read only when the real email is sent, goes only in that one email, and is never
// stored: the saved copy, the history, tests and logs all show dots instead.

type Result = { ok: true; note: string } | { ok: false; error: string };
const NOT_ALLOWED = "Sign-in code emails are only available to admin logins.";

const designFor = (f: Parameters<typeof childNamesFor>[0], shown: string) => signInCodeDesign({ firstName: f.firstName, childNames: childNamesFor(f), shown, centre: f.centre });

export async function sendSignInCodeTest(input: { personId: string; to: string }): Promise<Result> {
  const data = await getCodeEmail(input.personId);
  if (data.state === "not_authorised") return { ok: false, error: NOT_ALLOWED };
  if (data.state !== "ready") return { ok: false, error: "That person wasn't found." };
  const to = normaliseAddress(input.to);
  const allowed = await getAuthorisedTestAddresses();
  if (!allowed.includes(to)) return { ok: false, error: `${input.to || "That address"} isn't an authorised test address. Choose one from the list.` };
  if (data.facts.email && to === data.facts.email) return { ok: false, error: "A test can't go to the person's own address." };
  const design = designFor(data.facts, PIN_HIDDEN);
  let from = "";
  try {
    const message = await buildFamilyEmail({ subject: `[Test] ${SIGN_IN_CODE_SUBJECT}`, body: designToText(design), attachments: [], design, previewText: SIGN_IN_CODE_PREVIEW }, createClient() as any);
    from = message.from;
    const { error } = await getResendClient().emails.send({ ...message, to: [to] } as any);
    if (error) return { ok: false, error: explainTestSendError(error.message ?? String(error), from, to) };
  } catch (err) {
    return { ok: false, error: explainTestSendError(err instanceof Error ? err.message : String(err), from, to) };
  }
  return { ok: true, note: `Test sent to ${to}, with dots where the code goes. Nothing went to ${data.facts.firstName}.` };
}

export async function sendSignInCodeEmail(input: { personId: string; confirmedEmail: string }): Promise<Result> {
  const data = await getCodeEmail(input.personId);
  if (data.state === "not_authorised") return { ok: false, error: NOT_ALLOWED };
  if (data.state !== "ready") return { ok: false, error: "That person wasn't found." };
  const f = data.facts;
  if (f.problems.length) return { ok: false, error: `Nothing was sent. ${f.problems[0]}` };
  // The address checked on screen must still be the one on file.
  if (!f.email || normaliseAddress(input.confirmedEmail) !== f.email) return { ok: false, error: "Their email address has changed since you checked it. Nothing was sent." };
  const db = createClient() as any;
  // No second copy from a double click or a second tab: one in the last ten minutes is enough.
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: recent } = await db.from("email_messages").select("id").eq("template_key", SIGN_IN_CODE_TEMPLATE_KEY).ilike("recipient_email", f.email).in("status", ["sending", "sent"]).gte("created_at", since).limit(1);
  if ((recent ?? []).length) return { ok: false, error: `${f.firstName} was sent their code in the last few minutes, so nothing more was sent.` };
  const rev = await db.rpc("sign_in_code_reveal", { p_person: f.personId, p_purpose: "Sign-in code email" });
  const code = String(rev.data ?? "");
  if (rev.error || !pinOk(code)) return { ok: false, error: "There's no current sign-in code on file for them any more. Nothing was sent." };
  const stored = designFor(f, PIN_HIDDEN);
  const now = new Date().toISOString();
  const { data: me } = await db.auth.getUser();
  const { data: row, error: insertError } = await db.from("email_messages").insert({
    template_key: SIGN_IN_CODE_TEMPLATE_KEY, recipient_name: f.name, recipient_email: f.email, subject: SIGN_IN_CODE_SUBJECT, preview_text: SIGN_IN_CODE_PREVIEW,
    body: designToText(stored), design: stored, status: "sending", approved_at: now, approved_by: me?.user?.id ?? null, created_by: me?.user?.id ?? null,
    send_claimed_at: now, last_send_attempt_at: now, send_attempts: 1,
  }).select("id").single();
  if (insertError || !row) return { ok: false, error: `Couldn't record the email, so it wasn't sent: ${insertError?.message ?? "unknown error"}` };
  const id = String(row.id);
  const fail = async (m: string): Promise<Result> => { await db.from("email_messages").update({ status: "failed", error_message: m.slice(0, 500) }).eq("id", id); return { ok: false, error: m }; };
  try {
    const live = designFor(f, code);
    const message = await buildFamilyEmail({ subject: SIGN_IN_CODE_SUBJECT, body: designToText(live), attachments: [], design: live, previewText: SIGN_IN_CODE_PREVIEW }, db);
    const { data: sent, error } = await getResendClient().emails.send({ ...message, to: [f.email] } as any, { idempotencyKey: `earlydesk-code-${id}` } as any);
    if (error) return fail(`The sending service refused it: ${error.message ?? "no reason given"}`);
    if (!sent?.id) return fail("The sending service didn't confirm it.");
    await db.from("email_messages").update({ status: "sent", sent_at: new Date().toISOString(), provider_message_id: sent.id, error_message: null }).eq("id", id);
  } catch (err) {
    return fail(err instanceof Error ? err.message.slice(0, 300) : "Something went wrong sending it.");
  }
  revalidatePath("/children/contacts/sign-in-codes");
  return { ok: true, note: `Sent to ${f.email}. The code was only in that email; the saved copy shows dots.` };
}
