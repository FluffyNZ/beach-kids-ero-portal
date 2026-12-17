"use server";

// AI Reply in the Business Inbox (AI stage 2). Writes a DRAFT reply into the
// reply box; the person reads it, changes it and presses Send themselves.
// Only for someone who can see the Business Inbox AND has a manager or admin
// login. The conversation is read again here from Gmail (never taken from
// the browser), so only emails in the shared inbox can be used, and only the
// email being answered plus up to two earlier ones are sent to the AI.

import { createClient } from "@/lib/supabase/server";
import { getInboxThread } from "@/lib/data/inbox";
import { htmlToText } from "@/lib/inbox/mime";
import { conversationForAi, greetingName } from "@/lib/ai/inbox-context";
import { writeEmailDraft, type WriteResult } from "@/lib/ai/writing";
import { LIMITS } from "@/lib/ai/writing-rules";

export type AiReplyResult = WriteResult & { shared?: string[] };

const firstName = (n: string | null | undefined) => (n ?? "").trim().split(/\s+/)[0] || null;

/** First names of the current children linked to this email address (a
 * family contact, bill payer or primary contact). Nothing else about them. */
async function childFirstNamesFor(email: string): Promise<string[]> {
  const e = email.trim().toLowerCase();
  if (!e || !e.includes("@")) return [];
  const like = e.replace(/[\\%_]/g, (c) => `\\${c}`); // exact match, case ignored ("_" is common in addresses)
  const supabase = createClient();
  const [{ data: payers }, { data: contacts }, { data: primary }] = await Promise.all([
    supabase.from("bill_payers").select("id").ilike("email", like),
    supabase.from("family_contacts").select("bill_payer_id").ilike("email", like),
    supabase.from("children").select("id, full_name, preferred_name, status").ilike("primary_contact_email", like),
  ]);
  const payerIds = Array.from(new Set([...((payers ?? []) as any[]).map((p) => p.id), ...((contacts ?? []) as any[]).map((c) => c.bill_payer_id)].filter(Boolean)));
  const { data: kids } = payerIds.length ? await supabase.from("children").select("id, full_name, preferred_name, status").in("bill_payer_id", payerIds) : { data: [] as any[] };
  const all = new Map<string, any>();
  for (const k of [...((kids ?? []) as any[]), ...((primary ?? []) as any[])]) if (k.status === "active") all.set(k.id, k);
  return Array.from(all.values())
    .map((k) => firstName(k.preferred_name) ?? firstName(k.full_name))
    .filter((n): n is string => Boolean(n))
    .slice(0, 5);
}

export async function aiReplyDraft(input: {
  threadId: string;
  messageId: string;
  instructions: string;
  /** The reply as it is now (above the quoted email), when changing it. */
  previous?: string | null;
  /** Whose sign-off to use (a staff member with one saved), or null for the centre's. */
  signAs: string | null;
  /** A formatted signature is chosen in the composer: write no sign-off (it would be there twice). */
  signatureAdded?: boolean;
  /** That signature's greeting and name, to recognise a copy at the end of the draft. */
  signatureWords?: string[];
}): Promise<AiReplyResult> {
  const result = await getInboxThread(input.threadId);
  if (result.kind === "no_access") return { ok: false, reason: "refused", error: "You don't have access to the Business Inbox." };
  if (result.kind !== "ok") return { ok: false, reason: "error", error: result.kind === "not_found" ? "This conversation isn't in the shared Business Inbox." : "Couldn't open this conversation from Gmail. Try again in a minute." };

  const messages = result.thread.messages.map((m) => ({
    id: m.id,
    fromName: m.fromName,
    fromEmail: m.fromEmail,
    sentByUs: m.sentByUs,
    at: m.at,
    text: m.body.kind === "text" ? m.body.text : m.body.kind === "html" ? htmlToText(m.body.html) : "",
  }));
  const convo = conversationForAi(messages, input.messageId);
  if (!convo) return { ok: false, reason: "error", error: "Couldn't find the email you're replying to." };
  const fromFamily = convo.sender.sentByUs ? [] : await childFirstNamesFor(convo.sender.email);
  const name = convo.sender.sentByUs ? null : greetingName(convo.sender.name, convo.sender.email);

  const shared = [
    convo.count === 1 ? "the email you're replying to" : `the email you're replying to and ${convo.count - 1} earlier ${convo.count === 2 ? "message" : "messages"}`,
    name ? `their first name (${name})` : null,
    fromFamily.length ? `their ${fromFamily.length === 1 ? "child's first name" : "children's first names"} (${fromFamily.join(", ")})` : null,
    input.instructions.trim() ? "your instructions" : null,
    "the centre's writing style and knowledge",
  ].filter((s): s is string => Boolean(s));

  const res = await writeEmailDraft({
    feature: "inbox_reply",
    task: input.previous
      ? "Improve the draft reply below as the staff member asks. It's a reply in an email conversation, so leave the subject empty."
      : "Write a reply to the email below, from the centre. It's a reply in an existing conversation, so leave the subject empty.",
    instructions: input.instructions.slice(0, LIMITS.instruction),
    details: fromFamily.length ? [{ label: fromFamily.length === 1 ? "Their child at the centre (first name)" : "Their children at the centre (first names)", value: fromFamily.join(", ") }] : [],
    untrusted: { label: "email conversation", text: convo.text },
    recipientFirstName: name,
    staffId: input.signatureAdded ? null : input.signAs,
    signatureAdded: Boolean(input.signatureAdded),
    signatureWords: (input.signatureWords ?? []).filter((w) => typeof w === "string").map((w) => w.slice(0, 120)).slice(0, 4),
    previous: input.previous ? { subject: result.thread.subject, body: input.previous } : null,
  });
  return res.ok ? { ...res, shared } : res;
}
