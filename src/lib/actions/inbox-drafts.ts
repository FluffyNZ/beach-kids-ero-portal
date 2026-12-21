"use server";

// Saved Business Inbox drafts (Email redesign, stage 5; migration 0155).
// Only what the person typed is kept, for them alone, in the connected
// mailbox it belongs to. Every call checks inbox access again; a draft for
// another mailbox or person is never returned or changed. These are
// Earlydesk drafts, not Gmail drafts. Discarding one never touches Gmail.

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getInboxAccess, loadConnection } from "@/lib/data/inbox";
import { isThreadId } from "@/lib/inbox/view";

export type InboxDraftInput = {
  id?: string | null;
  /** The version this tab last saved or loaded (null for a new draft). */
  version?: number | null;
  kind: "send" | "reply" | "reply_all" | "forward";
  threadId?: string | null;
  messageId?: string | null;
  from: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
};
export type InboxDraftRecord = Required<Omit<InboxDraftInput, "version" | "id">> & { id: string; version: number; savedAt: string };
export type InboxDraftSave = { ok: true; id: string; version: number; savedAt: string } | { ok: false; error: string; conflict?: { savedAt: string } };

const NOT_READY = "Saving business drafts needs the latest database update (0155). Your text is still on this page.";
const notReady = (m: string | undefined) => /inbox_drafts|does not exist|schema cache/i.test(m ?? "");
const ID = /^[0-9a-f-]{36}$/i;
const GMAIL_ID = /^[A-Za-z0-9_-]{1,100}$/;

async function who(): Promise<{ userId: string; mailbox: string } | { error: string }> {
  const access = await getInboxAccess();
  if (!access.allowed || !access.userId) return { error: "This needs Business Inbox access." };
  const { row } = await loadConnection().catch(() => ({ row: null }));
  if (!row?.google_email) return { error: "The Business Inbox isn't connected, so drafts can't be saved here." };
  return { userId: access.userId, mailbox: String(row.google_email).toLowerCase() };
}

const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);

/** Saves what's typed. A newer save from another tab is never overwritten: it's reported instead. */
export async function saveInboxDraft(input: InboxDraftInput): Promise<InboxDraftSave> {
  const me = await who();
  if ("error" in me) return { ok: false, error: me.error };
  if (!["send", "reply", "reply_all", "forward"].includes(input.kind)) return { ok: false, error: "That isn't a kind of email that can be saved." };
  if (input.kind !== "send" && (!isThreadId(input.threadId ?? "") || !GMAIL_ID.test(input.messageId ?? ""))) return { ok: false, error: "This reply's conversation couldn't be found." };
  const fields = {
    kind: input.kind,
    thread_id: input.kind === "send" ? null : input.threadId,
    message_id: input.kind === "send" ? null : input.messageId,
    from_address: clip(input.from, 320).trim().toLowerCase() || null,
    to_text: clip(input.to, 4000),
    cc_text: clip(input.cc, 4000),
    bcc_text: clip(input.bcc, 4000),
    subject: clip(input.subject, 1000),
    body: clip(input.body, 100000),
  };
  const db = createAdminClient() as any;
  const now = new Date().toISOString();
  if (input.id) {
    if (!ID.test(input.id) || input.version == null) return { ok: false, error: "This draft couldn't be found." };
    const { data, error } = await db
      .from("inbox_drafts")
      .update({ ...fields, version: input.version + 1, updated_at: now })
      .eq("id", input.id)
      .eq("author_id", me.userId)
      .eq("mailbox", me.mailbox)
      .eq("version", input.version)
      .is("closed_at", null)
      .select("id, version, updated_at")
      .maybeSingle();
    if (error) return { ok: false, error: notReady(error.message) ? NOT_READY : `Couldn't save: ${error.message}` };
    if (!data) {
      const { data: cur } = await db.from("inbox_drafts").select("version, updated_at, closed_at").eq("id", input.id).eq("author_id", me.userId).maybeSingle();
      if (!cur) return { ok: false, error: "This draft no longer exists." };
      if (cur.closed_at) return { ok: false, error: "This draft was sent or discarded somewhere else." };
      return { ok: false, error: "A newer version of this draft was saved in another tab or device. Nothing was overwritten.", conflict: { savedAt: cur.updated_at } };
    }
    return { ok: true, id: data.id, version: data.version, savedAt: data.updated_at };
  }
  const { data, error } = await db.from("inbox_drafts").insert({ ...fields, author_id: me.userId, mailbox: me.mailbox, version: 1, created_at: now, updated_at: now }).select("id, version, updated_at").single();
  if (error) {
    if (error.code === "23505" || /duplicate key|one_per_thread/.test(error.message ?? "")) {
      const { data: cur } = await db.from("inbox_drafts").select("updated_at").eq("author_id", me.userId).eq("mailbox", me.mailbox).eq("thread_id", fields.thread_id).eq("kind", fields.kind).is("closed_at", null).maybeSingle();
      return { ok: false, error: "You already have a saved draft for this conversation. Open it from Email → Drafts so nothing is lost.", conflict: { savedAt: cur?.updated_at ?? now } };
    }
    return { ok: false, error: notReady(error.message) ? NOT_READY : `Couldn't save: ${error.message}` };
  }
  revalidatePath("/email/drafts");
  return { ok: true, id: data.id, version: data.version, savedAt: data.updated_at };
}

function toRecord(r: any): InboxDraftRecord {
  return { id: r.id, version: r.version, savedAt: r.updated_at, kind: r.kind, threadId: r.thread_id, messageId: r.message_id, from: r.from_address ?? "", to: r.to_text, cc: r.cc_text, bcc: r.bcc_text, subject: r.subject, body: r.body };
}

/** One of your own open drafts in the connected mailbox (to resume it). */
export async function getInboxDraft(id: string): Promise<InboxDraftRecord | null> {
  const me = await who();
  if ("error" in me || !ID.test(id ?? "")) return null;
  const { data } = await (createAdminClient() as any).from("inbox_drafts").select("*").eq("id", id).eq("author_id", me.userId).eq("mailbox", me.mailbox).is("closed_at", null).maybeSingle();
  return data ? toRecord(data) : null;
}

/** Your open draft for a conversation, if any (so a reply resumes instead of starting again). */
export async function getInboxDraftForThread(threadId: string): Promise<InboxDraftRecord | null> {
  const me = await who();
  if ("error" in me || !isThreadId(threadId ?? "")) return null;
  const { data } = await (createAdminClient() as any).from("inbox_drafts").select("*").eq("author_id", me.userId).eq("mailbox", me.mailbox).eq("thread_id", threadId).is("closed_at", null).order("updated_at", { ascending: false }).limit(1);
  return data?.[0] ? toRecord(data[0]) : null;
}

/** Your open drafts, newest first (Email → Drafts). */
export async function listInboxDrafts(): Promise<InboxDraftRecord[]> {
  const me = await who();
  if ("error" in me) return [];
  const { data, error } = await (createAdminClient() as any).from("inbox_drafts").select("*").eq("author_id", me.userId).eq("mailbox", me.mailbox).is("closed_at", null).order("updated_at", { ascending: false }).limit(200);
  if (error) return [];
  return ((data ?? []) as any[]).map(toRecord);
}

/** Discard (or close after sending). Only this draft; the conversation in Gmail isn't touched. */
export async function closeInboxDraft(input: { id: string; reason: "sent" | "discarded" }): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await who();
  if ("error" in me) return { ok: false, error: me.error };
  if (!ID.test(input.id ?? "")) return { ok: false, error: "This draft couldn't be found." };
  const { data, error } = await (createAdminClient() as any)
    .from("inbox_drafts")
    .update({ closed_at: new Date().toISOString(), closed_reason: input.reason === "sent" ? "sent" : "discarded" })
    .eq("id", input.id)
    .eq("author_id", me.userId)
    .is("closed_at", null)
    .select("id");
  if (error) return { ok: false, error: notReady(error.message) ? NOT_READY : `Couldn't do that: ${error.message}` };
  if (!(data ?? []).length) return { ok: false, error: "This draft was already sent or discarded." };
  revalidatePath("/email/drafts");
  return { ok: true };
}
