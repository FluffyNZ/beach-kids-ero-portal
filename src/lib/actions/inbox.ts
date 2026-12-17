"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getInboxAccess,
  getInboxStatus,
  loadConnection,
  messagesInView,
  previewView,
  sendSetupFor,
  syncInbox,
  threadVisible,
  viewOf,
  withGmail,
  type ConnectionRow,
  type GmailMessage,
  type GmailThread,
} from "@/lib/data/inbox";
import { decryptToken } from "@/lib/inbox/token-crypto";
import { GmailError, GoogleReconnectNeeded, gmailGet, gmailPost, revokeGoogleToken, scopesAllowChanges } from "@/lib/inbox/google";
import { buildMime, composeEmailParts, formatAddress, parseRecipients, toBase64Url, type MimeAttachment } from "@/lib/inbox/mime";
import { getSignatureSetup } from "@/lib/data/email-signatures";
import { maySendWith } from "@/lib/signatures/access";
import { renderChoice } from "@/lib/signatures/compose";
import { headerMap, isThreadId, normaliseAddress, viewDescription, type GmailPart, type InboxStatus, type InboxSummaryItem, type InboxView } from "@/lib/inbox/view";

/** The twice-a-minute check made by every open Earlydesk page for people
 * with inbox access. Returns null (and reveals nothing) for anyone else. */
export async function refreshInboxStatus(): Promise<InboxStatus | null> {
  return getInboxStatus({ refresh: true });
}

export type ViewInput = { mode: "mailbox" | "address" | "label"; address?: string; labelId?: string; labelName?: string };

function toView(input: ViewInput): InboxView | string {
  if (input.mode === "mailbox") return { mode: "mailbox" };
  if (input.mode === "address") {
    const address = normaliseAddress(input.address);
    return address ? { mode: "address", address } : "Enter the centre's email address, like hello@beachkids.co.nz.";
  }
  if (input.mode === "label") {
    const labelId = (input.labelId ?? "").trim();
    return labelId && /^[A-Za-z0-9_\-]+$/.test(labelId) ? { mode: "label", labelId, labelName: (input.labelName ?? "").trim() || labelId } : "Choose a Gmail label.";
  }
  return "Choose which emails to share.";
}

async function requireManager(): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  const access = await getInboxAccess();
  if (!access.canManage || !access.userId) return { ok: false, error: "Only an admin can change the Business Inbox." };
  return { ok: true, userId: access.userId };
}

export type PreviewResult =
  | { success: true; description: string; count: number; capped: boolean; sample: InboxSummaryItem[] }
  | { success: false; error: string };

/** Shows an admin what a proposed shared view contains. Changes nothing. */
export async function previewInboxView(input: ViewInput): Promise<PreviewResult> {
  const who = await requireManager();
  if (!who.ok) return { success: false, error: who.error };
  const view = toView(input);
  if (typeof view === "string") return { success: false, error: view };
  try {
    const p = await previewView(view);
    return { success: true, description: viewDescription(view), ...p };
  } catch (err) {
    if (err instanceof GoogleReconnectNeeded) return { success: false, error: "Google no longer accepts the saved sign-in. Reconnect the mailbox, then try again." };
    return { success: false, error: err instanceof Error ? err.message : "Couldn't check the mailbox." };
  }
}

/** Saves the shared view after the admin has seen the preview. Only from
 * this point do the sidebar count, Home card and inbox show anything. */
export async function confirmInboxView(input: ViewInput): Promise<{ success: true } | { success: false; error: string }> {
  const who = await requireManager();
  if (!who.ok) return { success: false, error: who.error };
  const view = toView(input);
  if (typeof view === "string") return { success: false, error: view };
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("inbox_connection")
    .update({
      view_mode: view.mode,
      view_address: view.mode === "address" ? view.address : null,
      view_label_id: view.mode === "label" ? view.labelId : null,
      view_label_name: view.mode === "label" ? view.labelName : null,
      view_confirmed_at: new Date().toISOString(),
      view_confirmed_by: who.userId,
      // Counts from a previous view mustn't be shown under the new one.
      summary: null,
      last_synced_at: null,
      last_attempt_at: null,
    })
    .eq("id", true)
    .select("*");
  if (error) return { success: false, error: error.message };
  if (!data || data.length === 0) return { success: false, error: "Connect a mailbox first." };
  try {
    await syncInbox(data[0] as any, { force: true });
  } catch {
    /* the next minute's check will try again */
  }
  revalidatePath("/", "layout");
  return { success: true };
}

/** Removes the connection: tells Google to revoke Earlydesk's access and
 * deletes the saved sign-in and counts. Nothing in Gmail changes. */
export async function disconnectInbox(): Promise<{ success: true } | { success: false; error: string }> {
  const who = await requireManager();
  if (!who.ok) return { success: false, error: who.error };
  try {
    const { row } = await loadConnection();
    if (row) {
      try {
        await revokeGoogleToken(decryptToken(row.refresh_token_encrypted));
      } catch {
        /* deleted below regardless */
      }
    }
  } catch {
    /* nothing to revoke */
  }
  const { error } = await createAdminClient().from("inbox_connection").delete().eq("id", true);
  if (error) return { success: false, error: error.message };
  revalidatePath("/", "layout");
  return { success: true };
}

/** Lets an admin give or remove inbox access for a non-admin login.
 * Admins always have access. */
export async function setInboxAccess(userId: string, allowed: boolean): Promise<{ success: true } | { success: false; error: string }> {
  const who = await requireManager();
  if (!who.ok) return { success: false, error: who.error };
  const admin = createAdminClient();
  const { data: target } = await admin.from("profiles").select("id, role").eq("id", userId).maybeSingle();
  if (!target) return { success: false, error: "That account wasn't found." };
  if ((target as any).role === "admin") return { success: false, error: "Admins can always see the inbox." };
  const res = allowed
    ? await admin.from("inbox_access").upsert({ user_id: userId, granted_by: who.userId, granted_at: new Date().toISOString() }, { onConflict: "user_id" })
    : await admin.from("inbox_access").delete().eq("user_id", userId);
  if (res.error) return { success: false, error: res.error.message };
  revalidatePath("/settings/business-inbox");
  return { success: true };
}

// ---------------------------------------------------------------------------
// Managing the mailbox: read/unread, archive, Trash (+ Undo), sending.
//
// Every action re-checks that the person has inbox access, that the
// connection allows changes (gmail.modify), and that each message it
// touches is in the shared view — for an alias, someone's personal
// messages in the same Gmail conversation are never read, archived,
// trashed or answered from here. Nothing is ever permanently deleted.
// ---------------------------------------------------------------------------

type ActionResult<T = {}> = ({ success: true; status: InboxStatus | null } & T) | { success: false; error: string; status?: InboxStatus | null; reconnect?: boolean };

type Ctx = { row: ConnectionRow; view: InboxView; userId: string };

async function actionContext(): Promise<{ ok: true; ctx: Ctx } | { ok: false; result: { success: false; error: string; reconnect?: boolean } }> {
  const access = await getInboxAccess();
  if (!access.allowed || !access.userId) return { ok: false, result: { success: false, error: "You don't have access to the Business Inbox." } };
  const { row } = await loadConnection();
  const view = viewOf(row);
  if (!row || !view) return { ok: false, result: { success: false, error: "The Business Inbox isn't set up." } };
  if (row.status !== "connected") return { ok: false, result: { success: false, error: "The mailbox needs reconnecting first.", reconnect: true } };
  if (!scopesAllowChanges(row.scopes)) {
    return { ok: false, result: { success: false, error: "The mailbox is connected read-only. An admin needs to reconnect it with Google to allow this.", reconnect: true } };
  }
  return { ok: true, ctx: { row, view, userId: access.userId } };
}

async function loadShown(token: string, view: InboxView, threadId: string): Promise<GmailMessage[] | null> {
  if (!isThreadId(threadId)) return null;
  let thread: GmailThread;
  try {
    thread = await gmailGet<GmailThread>(token, `/threads/${threadId}`, { format: "metadata", metadataHeaders: ["From", "To", "Cc", "Delivered-To", "X-Original-To", "Subject"] });
  } catch (err) {
    if (err instanceof GmailError && err.status === 404) return null;
    throw err;
  }
  const shown = messagesInView(thread, view);
  return threadVisible(view, shown) || shown.some((m) => (m.labelIds ?? []).includes("TRASH")) ? shown : null;
}

function failure(err: unknown): { success: false; error: string; reconnect?: boolean } {
  if (err instanceof GoogleReconnectNeeded) return { success: false, error: err.message, reconnect: true };
  return { success: false, error: err instanceof Error ? err.message : "Gmail couldn't do that just now." };
}

async function logActivity(values: Record<string, unknown>): Promise<string | null> {
  const { data } = await createAdminClient().from("inbox_activity").insert(values).select("id");
  return ((data as any[]) ?? [])[0]?.id ?? null;
}

/** After a change, ask Gmail for fresh counts straight away so the badge
 * and Home card match. */
async function freshStatus(row: ConnectionRow): Promise<InboxStatus | null> {
  try {
    await syncInbox(row, { force: true });
  } catch {
    /* the next check will catch up */
  }
  return getInboxStatus({ refresh: false });
}

/** Called once a conversation is on screen (not on Home, not on hover or
 * link prefetch): marks its unread messages read in Gmail. */
export async function markThreadRead(threadId: string): Promise<ActionResult> {
  const c = await actionContext();
  if (!c.ok) return c.result;
  const { row, view } = c.ctx;
  try {
    const changed = await withGmail(row, async (token) => {
      const shown = await loadShown(token, view, threadId);
      if (!shown) throw new Error("This conversation isn't in the shared inbox.");
      const ids = shown.filter((m) => (m.labelIds ?? []).includes("UNREAD")).map((m) => m.id);
      if (ids.length) await gmailPost(token, "/messages/batchModify", { ids, removeLabelIds: ["UNREAD"] });
      return ids.length;
    });
    return { success: true, status: changed ? await freshStatus(row) : await getInboxStatus({ refresh: false }) };
  } catch (err) {
    return failure(err);
  }
}

/** Marks the newest incoming message unread again (as Gmail does). */
export async function markThreadUnread(threadId: string): Promise<ActionResult> {
  const c = await actionContext();
  if (!c.ok) return c.result;
  const { row, view, userId } = c.ctx;
  try {
    const id = await withGmail(row, async (token) => {
      const shown = await loadShown(token, view, threadId);
      if (!shown) throw new Error("This conversation isn't in the shared inbox.");
      const incoming = shown.filter((m) => !(m.labelIds ?? []).includes("SENT"));
      const target = (incoming.length ? incoming : shown).reduce((a, b) => (Number(b.internalDate ?? 0) >= Number(a.internalDate ?? 0) ? b : a));
      await gmailPost(token, "/messages/batchModify", { ids: [target.id], addLabelIds: ["UNREAD"] });
      return target.id;
    });
    await logActivity({ kind: "mark_unread", mailbox: row.google_email, thread_id: threadId, message_ids: [id], user_id: userId });
    return { success: true, status: await freshStatus(row) };
  } catch (err) {
    return failure(err);
  }
}

/** Takes the conversation out of the Inbox (it stays in Gmail's All Mail). */
export async function archiveThread(threadId: string): Promise<ActionResult> {
  const c = await actionContext();
  if (!c.ok) return c.result;
  const { row, view, userId } = c.ctx;
  try {
    const ids = await withGmail(row, async (token) => {
      const shown = await loadShown(token, view, threadId);
      if (!shown) throw new Error("This conversation isn't in the shared inbox.");
      const inInbox = shown.filter((m) => (m.labelIds ?? []).includes("INBOX")).map((m) => m.id);
      if (inInbox.length) await gmailPost(token, "/messages/batchModify", { ids: inInbox, removeLabelIds: ["INBOX"] });
      return inInbox;
    });
    await logActivity({ kind: "archive", mailbox: row.google_email, thread_id: threadId, message_ids: ids, user_id: userId });
    return { success: true, status: await freshStatus(row) };
  } catch (err) {
    return failure(err);
  }
}

/** Moves the conversation's shared messages to Gmail's Trash (Gmail empties
 * Trash after 30 days). Returns an id for Undo. Never deletes for good. */
export async function trashThread(threadId: string): Promise<ActionResult<{ undoId: string | null }>> {
  const c = await actionContext();
  if (!c.ok) return c.result;
  const { row, view, userId } = c.ctx;
  try {
    const moved = await withGmail(row, async (token) => {
      const shown = await loadShown(token, view, threadId);
      if (!shown) throw new Error("This conversation isn't in the shared inbox.");
      const live = shown.filter((m) => !(m.labelIds ?? []).includes("TRASH"));
      for (const m of live) await gmailPost(token, `/messages/${m.id}/trash`, {});
      return { ids: live.map((m) => m.id), inbox: live.filter((m) => (m.labelIds ?? []).includes("INBOX")).map((m) => m.id) };
    });
    const undoId = await logActivity({ kind: "trash", mailbox: row.google_email, thread_id: threadId, message_ids: moved.ids, inbox_message_ids: moved.inbox, user_id: userId });
    return { success: true, undoId, status: await freshStatus(row) };
  } catch (err) {
    return failure(err);
  }
}

/** Undo for Move to Trash: puts back exactly the messages that were moved,
 * into the Inbox if that's where they were. */
export async function undoTrash(undoId: string): Promise<ActionResult<{ threadId: string }>> {
  const c = await actionContext();
  if (!c.ok) return c.result;
  const { row, view, userId } = c.ctx;
  if (!/^[0-9a-f-]{36}$/i.test(undoId)) return { success: false, error: "Nothing to undo." };
  const admin = createAdminClient();
  const { data } = await admin.from("inbox_activity").select("*").eq("id", undoId).maybeSingle();
  const act = data as any;
  if (!act || act.kind !== "trash" || act.mailbox !== row.google_email) return { success: false, error: "Nothing to undo." };
  if (act.status === "undone") return { success: true, threadId: act.thread_id, status: await getInboxStatus({ refresh: false }) };
  if (Date.now() - new Date(act.created_at).getTime() > 29 * 86400_000) return { success: false, error: "That was too long ago — Gmail may have emptied it from Trash." };
  try {
    await withGmail(row, async (token) => {
      const shown = await loadShown(token, view, act.thread_id);
      const allowed = new Set((shown ?? []).map((m) => m.id));
      const ids = (act.message_ids as string[]).filter((id) => allowed.has(id));
      for (const id of ids) await gmailPost(token, `/messages/${id}/untrash`, {});
      const inbox = (act.inbox_message_ids as string[]).filter((id) => allowed.has(id));
      if (inbox.length) await gmailPost(token, "/messages/batchModify", { ids: inbox, addLabelIds: ["INBOX"] });
    });
    await admin.from("inbox_activity").update({ status: "undone", updated_at: new Date().toISOString() }).eq("id", undoId);
    await logActivity({ kind: "untrash", mailbox: row.google_email, thread_id: act.thread_id, message_ids: act.message_ids, user_id: userId });
    return { success: true, threadId: act.thread_id, status: await freshStatus(row) };
  } catch (err) {
    return failure(err);
  }
}

export type SendInput = {
  /** A new random id for each email the person is about to send: sending
   * twice with the same id (double-click, retry) only sends once. */
  requestKey: string;
  kind: "send" | "reply" | "reply_all" | "forward";
  threadId?: string | null;
  /** The message being replied to or forwarded. */
  messageId?: string | null;
  from: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  /** What was typed (the message only). */
  body: string;
  /** The quoted email (reply) or forwarded message, as Earlydesk drafted it. Goes under the signature. */
  quote?: string;
  /** The signature chosen in the composer, or null for none. Checked again here before sending. */
  signatureId?: string | null;
  /** Forward: include the original's attachments. */
  includeAttachments?: boolean;
};

const MAX_ATTACHMENT_BYTES = 18_000_000;

/** Sends a new email, reply, reply all or forward through Gmail, so it's in
 * Gmail's Sent and (for replies) in the same conversation. */
export async function sendInboxMessage(input: SendInput): Promise<ActionResult<{ threadId: string; messageId: string; alreadySent?: boolean }>> {
  const c = await actionContext();
  if (!c.ok) return c.result;
  const { row, view, userId } = c.ctx;
  if (!/^[0-9a-f-]{36}$/i.test(input.requestKey ?? "")) return { success: false, error: "Something went wrong preparing this email. Reload the page and try again." };
  const kinds = ["send", "reply", "reply_all", "forward"] as const;
  if (!kinds.includes(input.kind)) return { success: false, error: "Unknown kind of email." };
  const to = parseRecipients(input.to ?? "");
  const cc = parseRecipients(input.cc ?? "");
  const bcc = parseRecipients(input.bcc ?? "");
  const bad = [...to.bad, ...cc.bad, ...bcc.bad];
  if (bad.length) return { success: false, error: `Check this address: ${bad[0]}` };
  if (to.ok.length + cc.ok.length + bcc.ok.length === 0) return { success: false, error: "Add who it's going to." };
  if (to.ok.length + cc.ok.length + bcc.ok.length > 50) return { success: false, error: "That's more than 50 recipients — send it from Gmail instead." };
  const subject = (input.subject ?? "").trim();
  if (!subject) return { success: false, error: "Add a subject." };
  if (subject.length > 500 || (input.body ?? "").length + (input.quote ?? "").length > 200_000) return { success: false, error: "That email is too long to send from here." };
  if (input.signatureId != null && !/^[0-9a-f-]{36}$/i.test(input.signatureId)) return { success: false, error: "Choose a signature, or No signature." };
  const replying = input.kind !== "send";
  if (replying && (!input.threadId || !isThreadId(input.threadId) || !input.messageId || !/^[0-9a-z]{1,64}$/i.test(input.messageId))) {
    return { success: false, error: "Couldn't find the email you're replying to." };
  }

  const admin = createAdminClient();
  // Claim the request key first: a second click / retry finds this row.
  const { error: claimError } = await admin.from("inbox_activity").insert({
    kind: input.kind,
    request_key: input.requestKey,
    status: "pending",
    mailbox: row.google_email,
    thread_id: replying ? input.threadId : null,
    user_id: userId,
  });
  if (claimError) {
    const { data: prev } = await admin.from("inbox_activity").select("*").eq("request_key", input.requestKey).maybeSingle();
    const p = prev as any;
    if (!p) return { success: false, error: claimError.message };
    if (p.status === "done") return { success: true, alreadySent: true, threadId: p.thread_id, messageId: (p.message_ids ?? [])[0] ?? "", status: await getInboxStatus({ refresh: false }) };
    if (p.status === "pending") return { success: false, error: "This email is already being sent. Check the conversation in a moment before sending again." };
    if (p.status === "failed" && /^unknown:/.test(p.error ?? "")) {
      return { success: false, error: "Earlydesk couldn't confirm whether this email went. Check Sent before sending it again." };
    }
    // A clear failure last time (Gmail said no): safe to try again.
    const { data: reclaimed } = await admin.from("inbox_activity").update({ status: "pending", error: null, updated_at: new Date().toISOString() }).eq("request_key", input.requestKey).eq("status", "failed").select("id");
    if (!reclaimed || (reclaimed as any[]).length === 0) return { success: false, error: "This email is already being sent." };
  }

  let handedToGmail = false;
  let signatureId: string | null = null;
  try {
    const sent = await withGmail(row, async (token) => {
      const setup = await sendSetupFor(token, row, view);
      if (setup.blocked) throw new Error(setup.blocked);
      const fromChoice = setup.choices.find((f) => f.email === (input.from ?? "").trim().toLowerCase());
      if (!fromChoice) throw new Error("Choose who it's from.");

      let inReplyTo: string | null = null;
      let references: string | null = null;
      const attachments: MimeAttachment[] = [];
      if (replying) {
        const thread = await gmailGet<GmailThread>(token, `/threads/${input.threadId}`, { format: "full" });
        const shown = messagesInView(thread, view);
        const target = shown.find((m) => m.id === input.messageId);
        if (!target || !threadVisible(view, shown)) throw new Error("Couldn't find the email you're replying to in the shared inbox.");
        const h = headerMap(target.payload?.headers);
        if (input.kind !== "forward") {
          inReplyTo = h["message-id"] ?? null;
          references = [h.references, h["message-id"]].filter(Boolean).join(" ") || null;
        } else if (input.includeAttachments) {
          const parts = collectAttachmentParts(target.payload);
          let total = 0;
          for (const p of parts) {
            total += p.size;
            if (total > MAX_ATTACHMENT_BYTES) throw new Error("The attachments are too big to forward from here — forward it from Gmail instead.");
            const att = await gmailGet<{ data?: string }>(token, `/messages/${target.id}/attachments/${p.attachmentId}`);
            if (att.data) attachments.push({ filename: p.filename, mimeType: p.mimeType, base64: att.data.replace(/-/g, "+").replace(/_/g, "/") });
          }
        }
      }

      // The signature is worked out again here from the saved signatures,
      // and only one this person may use from this address is accepted.
      let signature: { html: string; text: string } | null = null;
      if (input.signatureId) {
        const sigs = await getSignatureSetup();
        const design = sigs?.designs.find((d) => d.id === input.signatureId) ?? null;
        if (!sigs || !design || !maySendWith(design, { staffId: sigs.myStaffId }, fromChoice.email)) throw new Error("That signature can't be used from this address. Choose another one, or No signature.");
        const drawn = renderChoice(sigs, design, fromChoice.email, input.kind);
        if (drawn.html) {
          signature = { html: drawn.html, text: drawn.text };
          signatureId = design.id;
        }
      }
      const parts = composeEmailParts({ body: input.body ?? "", signature, quote: input.quote ?? "", kind: input.kind });

      const raw = buildMime({
        from: formatAddress(fromChoice.email, fromChoice.name),
        to: to.ok,
        cc: cc.ok,
        bcc: bcc.ok,
        subject,
        text: parts.text,
        html: parts.html,
        inReplyTo,
        references,
        attachments,
      });
      // Forwards start their own conversation, as in Gmail.
      handedToGmail = true;
      const res = await gmailPost<{ id: string; threadId: string }>(token, "/messages/send", {
        raw: toBase64Url(raw),
        ...(replying && input.kind !== "forward" ? { threadId: input.threadId } : {}),
      });
      // In a label view, label the sent message too so it shows in the
      // conversation here.
      if (view.mode === "label") await gmailPost(token, "/messages/batchModify", { ids: [res.id], addLabelIds: [view.labelId] }).catch(() => {});
      return res;
    });
    await admin
      .from("inbox_activity")
      .update({ status: "done", thread_id: sent.threadId, message_ids: [sent.id], updated_at: new Date().toISOString(), ...(signatureId ? { signature_id: signatureId } : {}) })
      .eq("request_key", input.requestKey);
    return { success: true, threadId: sent.threadId, messageId: sent.id, status: await freshStatus(row) };
  } catch (err) {
    // No reply from Gmail at all: it may or may not have gone.
    const unknown = handedToGmail && err instanceof GmailError && err.status === undefined;
    const message = err instanceof Error ? err.message : "Couldn't send.";
    await admin
      .from("inbox_activity")
      .update({ status: "failed", error: `${unknown ? "unknown: " : ""}${message}`.slice(0, 500), updated_at: new Date().toISOString() })
      .eq("request_key", input.requestKey);
    if (unknown) return { success: false, error: "Earlydesk couldn't reach Gmail, so it can't tell whether this email went. Check the conversation (or Gmail Sent) before sending again." };
    return failure(err);
  }
}

/** The forward's attachments: parts with a filename and an attachment id. */
function collectAttachmentParts(payload: GmailPart | undefined): Array<{ filename: string; mimeType: string; size: number; attachmentId: string }> {
  const out: Array<{ filename: string; mimeType: string; size: number; attachmentId: string }> = [];
  const walk = (p: GmailPart | undefined) => {
    if (!p) return;
    if (p.filename && p.body?.attachmentId) out.push({ filename: p.filename, mimeType: p.mimeType ?? "application/octet-stream", size: p.body.size ?? 0, attachmentId: p.body.attachmentId });
    (p.parts ?? []).forEach(walk);
  };
  walk(payload);
  return out;
}
