import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile } from "@/lib/data/profiles";
import { decryptToken, encryptToken, tokenKeyProblem } from "@/lib/inbox/token-crypto";
import { GmailError, GoogleReconnectNeeded, gmailGet, googleConfigured, refreshGoogleToken, scopesAllowChanges } from "@/lib/inbox/google";
import { htmlToText, replyRecipients, quoteText, forwardBlock, replySubject, forwardSubject } from "@/lib/inbox/mime";
import {
  EMPTY_STATUS,
  charsetOf,
  cleanSubject,
  collectParts,
  decodeBase64Url,
  hasRemoteImages,
  headerMap,
  isThreadId,
  listParams,
  messageInView,
  parseFrom,
  viewDescription,
  inboxFullTime,
  attachmentUrl,
  referencedCids,
  replaceCids,
  VIEWABLE_TYPES,
  type GmailPart,
  type InboxFilter,
  type InboxStatus,
  type InboxSummaryItem,
  type InboxView,
} from "@/lib/inbox/view";

// The Business Inbox's server side. Everything here runs only after
// getInboxAccess() says the signed-in person may see the inbox; the two
// tables (inbox_connection, inbox_access) are closed to browsers entirely
// (migration 0082), so they're read with the service-role client.
//
// Reading lives here; changes (send, read/unread, archive, Trash) are in
// lib/actions/inbox.ts. Email bodies are fetched from Gmail when a
// conversation is opened and are never stored.

/** How stale the saved unread count may be before a page view or the
 * twice-a-minute check asks Gmail again. */
const SYNC_AFTER_MS = 25_000;
const UNREAD_COUNT_LIMIT = 100;
/** How many listed conversations are checked for a really-unread message on each sync. */
const VERIFY_LIMIT = 30;
const METADATA_HEADERS = ["From", "To", "Cc", "Subject", "Date", "Delivered-To", "X-Original-To"];

type Profile = Awaited<ReturnType<typeof getCurrentProfile>>;

export type InboxAccess = { allowed: boolean; canManage: boolean; userId: string | null };

/** Admins can always see the inbox; anyone else only with a row in
 * inbox_access. Fails closed: any error means no access. */
export async function getInboxAccess(profile?: Profile): Promise<InboxAccess> {
  const p = profile === undefined ? await getCurrentProfile() : profile;
  if (!p) return { allowed: false, canManage: false, userId: null };
  if (p.role === "admin") return { allowed: true, canManage: true, userId: p.id };
  try {
    const { data, error } = await createAdminClient().from("inbox_access").select("user_id").eq("user_id", p.id).maybeSingle();
    return { allowed: !error && Boolean(data), canManage: false, userId: p.id };
  } catch {
    return { allowed: false, canManage: false, userId: p.id };
  }
}

export type ConnectionRow = {
  google_email: string;
  scopes: string | null;
  refresh_token_encrypted: string;
  access_token_encrypted: string | null;
  access_token_expires_at: string | null;
  connected_at: string;
  connected_by: string | null;
  view_mode: InboxView["mode"] | null;
  view_address: string | null;
  view_label_id: string | null;
  view_label_name: string | null;
  view_confirmed_at: string | null;
  status: "connected" | "needs_reconnect";
  last_synced_at: string | null;
  last_attempt_at: string | null;
  last_error: string | null;
  summary: { unreadCount: number; unreadCapped: boolean; recent: InboxSummaryItem[] } | null;
};

function missingTable(message: string | undefined): boolean {
  return /inbox_connection|inbox_access/.test(message ?? "") && /does not exist|schema cache|not find/i.test(message ?? "");
}

/** The connection row, or null when there isn't one. `notReady` when the
 * 0082 update hasn't been applied. */
export async function loadConnection(): Promise<{ row: ConnectionRow | null; notReady: boolean }> {
  const { data, error } = await createAdminClient().from("inbox_connection").select("*").eq("id", true).maybeSingle();
  if (error) {
    if (missingTable(error.message)) return { row: null, notReady: true };
    throw new Error(error.message);
  }
  return { row: (data as ConnectionRow) ?? null, notReady: false };
}

export function viewOf(row: ConnectionRow | null): InboxView | null {
  if (!row || !row.view_confirmed_at || !row.view_mode) return null;
  if (row.view_mode === "mailbox") return { mode: "mailbox" };
  if (row.view_mode === "address" && row.view_address) return { mode: "address", address: row.view_address };
  if (row.view_mode === "label" && row.view_label_id) return { mode: "label", labelId: row.view_label_id, labelName: row.view_label_name ?? "label" };
  return null;
}

async function patchConnection(values: Record<string, unknown>) {
  await createAdminClient().from("inbox_connection").update(values).eq("id", true);
}

/** A working Gmail access token, refreshed (and re-saved) when needed. A
 * refusal from Google marks the connection "needs reconnect". */
export async function accessTokenFor(row: ConnectionRow): Promise<string> {
  if (row.access_token_encrypted && row.access_token_expires_at && new Date(row.access_token_expires_at).getTime() > Date.now() + 60_000) {
    return decryptToken(row.access_token_encrypted);
  }
  try {
    const fresh = await refreshGoogleToken(decryptToken(row.refresh_token_encrypted));
    await patchConnection({ access_token_encrypted: encryptToken(fresh.accessToken), access_token_expires_at: fresh.expiresAt });
    row.access_token_encrypted = encryptToken(fresh.accessToken);
    row.access_token_expires_at = fresh.expiresAt;
    return fresh.accessToken;
  } catch (err) {
    if (err instanceof GoogleReconnectNeeded) await markNeedsReconnect(row, err.message);
    throw err;
  }
}

async function markNeedsReconnect(row: ConnectionRow, message: string) {
  row.status = "needs_reconnect";
  row.last_error = message;
  // The saved count and senders are cleared too, so nothing out of date is
  // shown as if it were current.
  row.summary = null;
  await patchConnection({ status: "needs_reconnect", last_error: message, summary: null, access_token_encrypted: null, access_token_expires_at: null });
}

/** Runs a Gmail call, turning a refused sign-in into "needs reconnect". */
export async function withGmail<T>(row: ConnectionRow, fn: (token: string) => Promise<T>): Promise<T> {
  const token = await accessTokenFor(row);
  try {
    return await fn(token);
  } catch (err) {
    if (err instanceof GoogleReconnectNeeded) await markNeedsReconnect(row, err.message);
    throw err;
  }
}

export type GmailMessage = { id: string; threadId: string; labelIds?: string[]; internalDate?: string; snippet?: string; payload?: GmailPart };
export type GmailThread = { id: string; messages?: GmailMessage[] };

/** One conversation's row for a list: newest message in the shared view. */
export function summariseThread(thread: GmailThread, view: InboxView): InboxSummaryItem | null {
  return summarise(thread, view);
}

function summarise(thread: GmailThread, view: InboxView): InboxSummaryItem | null {
  const inView = (thread.messages ?? []).filter((m) => messageInView(view, headerMap(m.payload?.headers), m.labelIds));
  if (inView.length === 0) return null;
  const newest = inView.reduce((a, b) => (Number(b.internalDate ?? 0) >= Number(a.internalDate ?? 0) ? b : a));
  // Who to show: the newest incoming message's sender (a reply sent from
  // the mailbox itself shouldn't hide who wrote in).
  const incoming = inView.filter((m) => !(m.labelIds ?? []).includes("SENT"));
  const from = parseFrom(headerMap((incoming.length ? incoming.reduce((a, b) => (Number(b.internalDate ?? 0) >= Number(a.internalDate ?? 0) ? b : a)) : newest).payload?.headers).from);
  const first = inView[0];
  return {
    threadId: thread.id,
    fromName: from.name,
    fromEmail: from.email,
    subject: cleanSubject(headerMap(first.payload?.headers).subject),
    at: new Date(Number(newest.internalDate ?? 0)).toISOString(),
    unread: inView.some((m) => (m.labelIds ?? []).includes("UNREAD")),
    messageCount: inView.length,
    toLabel: incoming.length ? null : parseFrom(headerMap(newest.payload?.headers).to?.split(",")[0]).name,
  };
}

async function threadMetadata(token: string, id: string): Promise<GmailThread> {
  return gmailGet<GmailThread>(token, `/threads/${id}`, { format: "metadata", metadataHeaders: METADATA_HEADERS });
}

/** Asks Gmail for the unread count and the three newest unread
 * conversations, and saves them. Only one check runs at a time: if another
 * page asked in the last SYNC_AFTER_MS, the saved result is used. */
export async function syncInbox(row: ConnectionRow, opts: { force?: boolean } = {}): Promise<ConnectionRow> {
  const view = viewOf(row);
  if (!view || row.status !== "connected") return row;
  const now = new Date();
  const cutoff = new Date(now.getTime() - SYNC_AFTER_MS).toISOString();
  if (!opts.force) {
    if (row.last_synced_at && row.last_synced_at > cutoff) return row;
    const { data: claimed } = await createAdminClient()
      .from("inbox_connection")
      .update({ last_attempt_at: now.toISOString() })
      .eq("id", true)
      .or(`last_attempt_at.is.null,last_attempt_at.lt."${cutoff}"`)
      .select("id");
    if (!claimed || claimed.length === 0) return row;
  }
  try {
    const summary = await withGmail(row, async (token) => {
      const params = listParams(view, "unread");
      const list = await gmailGet<{ threads?: Array<{ id: string }>; nextPageToken?: string }>(token, "/threads", {
        labelIds: params.labelIds,
        q: params.q,
        maxResults: UNREAD_COUNT_LIMIT,
      });
      const ids = (list.threads ?? []).map((t) => t.id);
      // Gmail's list can include a conversation that has nothing unread in
      // it any more (its labels are matched across the whole conversation,
      // and its search index can lag behind). Count only conversations that
      // really have an unread message in the shared view — the same rule the
      // list uses to show a conversation as unread — so the number always
      // matches what people can see. Up to VERIFY_LIMIT are checked; any
      // beyond that are counted as Gmail reports them.
      const toCheck = ids.slice(0, VERIFY_LIMIT);
      const unreadItems: InboxSummaryItem[] = [];
      for (let i = 0; i < toCheck.length; i += 5) {
        const batch = await Promise.all(toCheck.slice(i, i + 5).map(async (id) => summariseThread(await threadMetadata(token, id), view)));
        batch.forEach((item) => {
          if (item && item.unread) unreadItems.push(item);
        });
      }
      const unchecked = Math.max(0, ids.length - toCheck.length);
      return { unreadCount: unreadItems.length + unchecked, unreadCapped: Boolean(list.nextPageToken), recent: unreadItems.slice(0, 3) };
    });
    const syncedAt = new Date().toISOString();
    await patchConnection({ summary, last_synced_at: syncedAt, last_error: null, status: "connected" });
    return { ...row, summary, last_synced_at: syncedAt, last_error: null };
  } catch (err) {
    if (err instanceof GoogleReconnectNeeded) return row; // already marked
    const message = err instanceof Error ? err.message : "Couldn't check the mailbox.";
    await patchConnection({ last_error: message });
    return { ...row, last_error: message };
  }
}

function statusFrom(row: ConnectionRow | null, access: InboxAccess, extra: { notReady?: boolean } = {}): InboxStatus {
  const base = { ...EMPTY_STATUS, canManage: access.canManage, canChange: Boolean(row && scopesAllowChanges(row.scopes)) };
  if (!googleConfigured()) return { ...base, state: "not_configured" };
  if (extra.notReady) return { ...base, state: "not_ready" };
  if (!row) return { ...base, state: "not_connected" };
  const view = viewOf(row);
  const common = { ...base, email: row.google_email, viewLabel: view ? viewDescription(view) : null };
  if (row.status === "needs_reconnect") return { ...common, state: "needs_reconnect", problem: row.last_error };
  if (!view) return { ...common, state: "needs_setup" };
  return {
    ...common,
    state: "ok",
    unreadCount: row.summary?.unreadCount ?? 0,
    unreadCapped: row.summary?.unreadCapped ?? false,
    recent: row.summary?.recent ?? [],
    lastSyncedAt: row.last_synced_at,
    problem: row.last_error,
  };
}

/** What the sidebar badge and Home card show. `refresh` asks Gmail when the
 * saved numbers are older than 45 seconds; without it only the saved
 * numbers are read (used by the page layout so pages never wait on Gmail).
 * Returns null for anyone without inbox access. */
export async function getInboxStatus(opts: { refresh?: boolean; profile?: Profile } = {}): Promise<InboxStatus | null> {
  const access = await getInboxAccess(opts.profile);
  if (!access.allowed) return null;
  if (!googleConfigured()) return statusFrom(null, access);
  let loaded: Awaited<ReturnType<typeof loadConnection>>;
  try {
    loaded = await loadConnection();
  } catch (err) {
    return { ...EMPTY_STATUS, state: "ok", canManage: access.canManage, canChange: false, problem: "Couldn't load the inbox just now." };
  }
  let row = loaded.row;
  if (row && opts.refresh) row = await syncInbox(row);
  return statusFrom(row, access, { notReady: loaded.notReady });
}

// ---------------------------------------------------------------------------
// The full list and one conversation
// ---------------------------------------------------------------------------

export type InboxListResult = {
  status: InboxStatus;
  items: InboxSummaryItem[];
  nextPageToken: string | null;
  error: string | null;
};

export async function listInboxThreads(filter: InboxFilter, pageToken: string | null): Promise<InboxListResult | null> {
  const status = await getInboxStatus({ refresh: true });
  if (!status) return null;
  if (status.state !== "ok") return { status, items: [], nextPageToken: null, error: null };
  const { row } = await loadConnection();
  const view = viewOf(row);
  if (!row || !view) return { status, items: [], nextPageToken: null, error: null };
  try {
    return await withGmail(row, async (token) => {
      const params = listParams(view, filter);
      const list = await gmailGet<{ threads?: Array<{ id: string }>; nextPageToken?: string }>(token, "/threads", {
        labelIds: params.labelIds,
        q: params.q,
        maxResults: 25,
        pageToken: pageToken ?? undefined,
      });
      const threads = await Promise.all((list.threads ?? []).map((t) => threadMetadata(token, t.id)));
      const items = threads
        .map((t) => summariseThread(t, view))
        .filter((t): t is InboxSummaryItem => Boolean(t))
        .filter((t) => filter !== "unread" || t.unread)
        .sort((a, b) => (a.at < b.at ? 1 : -1));
      return { status, items, nextPageToken: list.nextPageToken ?? null, error: null };
    });
  } catch (err) {
    if (err instanceof GoogleReconnectNeeded) {
      return { status: { ...status, state: "needs_reconnect", unreadCount: 0, recent: [] }, items: [], nextPageToken: null, error: null };
    }
    return { status, items: [], nextPageToken: null, error: err instanceof Error ? err.message : "Couldn't load the inbox." };
  }
}

export type ComposeDraft = { to: string; cc: string; subject: string; quote: string };

export type InboxMessage = {
  id: string;
  fromName: string;
  fromEmail: string;
  to: string;
  cc: string;
  at: string;
  unread: boolean;
  /** Sent from this mailbox. */
  sentByUs: boolean;
  body: { kind: "html"; html: string; remoteImages: boolean } | { kind: "text"; text: string } | { kind: "none" };
  /** Attached files (not the pictures built into the email), each with
   * Earlydesk addresses to view it in the browser (pictures and PDFs only)
   * or download it. */
  attachments: Array<{ filename: string; mimeType: string; size: number; viewUrl: string | null; downloadUrl: string; isImage: boolean }>;
  /** Pre-filled Reply / Reply all / Forward for this message. */
  drafts: { reply: ComposeDraft; replyAll: ComposeDraft; forward: ComposeDraft };
};

export type FromChoice = { email: string; name: string | null };

/** Who Earlydesk can send as, from the mailbox's Gmail "Send mail as"
 * addresses. For an alias (shared view "only emails to …") only that
 * address is offered, so a reply never goes out from someone's own
 * address. `blocked` says why sending isn't possible, if it isn't. */
export type SendSetup = { choices: FromChoice[]; defaultFrom: string | null; blocked: string | null; own: string[] };

export type InboxThread = {
  status: InboxStatus;
  threadId: string;
  subject: string;
  messages: InboxMessage[];
  /** Messages in the Gmail conversation that aren't in the shared view
   * (e.g. a personal reply in an alias's thread). Not shown. */
  hiddenCount: number;
  send: SendSetup;
};

const MAX_BODY_BYTES = 1_500_000;

export async function partText(token: string, messageId: string, part: GmailPart): Promise<string> {
  let data = part.body?.data;
  if (!data && part.body?.attachmentId && (part.body.size ?? 0) <= MAX_BODY_BYTES) {
    const att = await gmailGet<{ data?: string }>(token, `/messages/${messageId}/attachments/${part.body.attachmentId}`);
    data = att.data;
  }
  if (!data) return "";
  return decodeBase64Url(data, charsetOf(part));
}

type SendAsEntry = { sendAsEmail: string; displayName?: string; isPrimary?: boolean; verificationStatus?: string };

export async function sendSetupFor(token: string, row: ConnectionRow, view: InboxView): Promise<SendSetup> {
  let entries: SendAsEntry[] = [];
  try {
    entries = (await gmailGet<{ sendAs?: SendAsEntry[] }>(token, "/settings/sendAs")).sendAs ?? [];
  } catch (err) {
    if (err instanceof GoogleReconnectNeeded) throw err;
    entries = [{ sendAsEmail: row.google_email, isPrimary: true }];
  }
  const usable = entries.filter((e) => e.isPrimary || !e.verificationStatus || e.verificationStatus === "accepted");
  const own = Array.from(new Set([row.google_email, ...entries.map((e) => e.sendAsEmail)].map((e) => e.toLowerCase())));
  const choice = (e: SendAsEntry): FromChoice => ({ email: e.sendAsEmail.toLowerCase(), name: e.displayName?.trim() || null });
  if (!scopesAllowChanges(row.scopes)) {
    return { choices: [], defaultFrom: null, blocked: "The mailbox is connected read-only. An admin needs to reconnect it to allow sending.", own };
  }
  if (view.mode === "address") {
    const match = usable.find((e) => e.sendAsEmail.toLowerCase() === view.address);
    if (!match) {
      return {
        choices: [],
        defaultFrom: null,
        blocked: `To send from Earlydesk, ${view.address} needs adding in Gmail under Settings → Accounts → “Send mail as” — otherwise replies would go out from ${row.google_email}.`,
        own,
      };
    }
    return { choices: [choice(match)], defaultFrom: view.address, blocked: null, own };
  }
  const choices = usable.map(choice);
  const primary = usable.find((e) => e.isPrimary)?.sendAsEmail.toLowerCase() ?? row.google_email.toLowerCase();
  return { choices: choices.length ? choices : [{ email: row.google_email, name: null }], defaultFrom: primary, blocked: null, own };
}

/** Whether a conversation may be opened at all in the shared view: some
 * message in it is in the view and is in the Inbox or was sent from the
 * mailbox (label views go by the label alone). */
export function threadVisible(view: InboxView, shown: GmailMessage[]): boolean {
  if (shown.length === 0) return false;
  if (view.mode === "label") return true;
  return shown.some((m) => (m.labelIds ?? []).some((l) => l === "INBOX" || l === "SENT"));
}

export function messagesInView(thread: GmailThread, view: InboxView): GmailMessage[] {
  return (thread.messages ?? []).filter((m) => messageInView(view, headerMap(m.payload?.headers), m.labelIds));
}

export type ThreadResult = { kind: "ok"; thread: InboxThread } | { kind: "no_access" } | { kind: "not_found" } | { kind: "status"; status: InboxStatus } | { kind: "error"; status: InboxStatus; message: string };

/** One conversation, read from Gmail with format=full. Reading it here
 * doesn't change it in Gmail — the page marks it read separately, once
 * it's actually on screen. Only messages in the shared view are returned;
 * a conversation with none of them is "not found". */
export async function getInboxThread(threadId: string): Promise<ThreadResult> {
  const status = await getInboxStatus({ refresh: false });
  if (!status) return { kind: "no_access" };
  if (status.state !== "ok") return { kind: "status", status };
  if (!isThreadId(threadId)) return { kind: "not_found" };
  const { row } = await loadConnection();
  const view = viewOf(row);
  if (!row || !view) return { kind: "status", status };
  try {
    return await withGmail(row, async (token) => {
      let thread: GmailThread;
      try {
        thread = await gmailGet<GmailThread>(token, `/threads/${threadId}`, { format: "full" });
      } catch (err) {
        if (err instanceof GmailError && err.status === 404) return { kind: "not_found" } as const;
        throw err;
      }
      const all = thread.messages ?? [];
      const shown = messagesInView(thread, view);
      if (!threadVisible(view, shown)) return { kind: "not_found" } as const;
      const send = await sendSetupFor(token, row, view);
      const messages: InboxMessage[] = [];
      for (const m of shown) {
        const h = headerMap(m.payload?.headers);
        const from = parseFrom(h.from);
        const parts = collectParts(m.payload);
        let body: InboxMessage["body"] = { kind: "none" };
        let plain = "";
        let builtIn = new Set<string>();
        if (parts.html) {
          let html = await partText(token, m.id, parts.html);
          if (html.trim()) {
            // Pictures built into the email (cid:) load through Earlydesk's
            // attachment address; they aren't listed as attachments.
            const wanted = referencedCids(html);
            const map = new Map<string, string>();
            for (const f of parts.files) {
              const cid = f.contentId?.toLowerCase();
              if (cid && wanted.has(cid) && VIEWABLE_TYPES.includes(f.mimeType)) map.set(cid, attachmentUrl(thread.id, m.id, f.partId, "inline"));
            }
            builtIn = new Set(Array.from(map.keys()));
            html = replaceCids(html, map);
            body = { kind: "html", html, remoteImages: hasRemoteImages(html) };
            plain = htmlToText(html);
          }
        }
        if (parts.text) {
          const text = await partText(token, m.id, parts.text);
          if (text.trim()) {
            if (body.kind === "none") body = { kind: "text", text };
            plain = text;
          }
        }
        const at = new Date(Number(m.internalDate ?? 0)).toISOString();
        const sentByUs = (m.labelIds ?? []).includes("SENT");
        const subject = cleanSubject(h.subject);
        const original = { from: h.from ?? "", to: h.to ?? "", cc: h.cc ?? "", replyTo: h["reply-to"] ?? "", sentByUs };
        const r1 = replyRecipients(original, send.own, false);
        const r2 = replyRecipients(original, send.own, true);
        const quote = plain ? quoteText(plain, from.name === from.email ? from.email : `${from.name} <${from.email}>`, inboxFullTime(at)) : "";
        messages.push({
          id: m.id,
          fromName: from.name,
          fromEmail: from.email,
          to: h.to ?? "",
          cc: h.cc ?? "",
          at,
          unread: (m.labelIds ?? []).includes("UNREAD"),
          sentByUs,
          body,
          attachments: parts.files
            .filter((f) => !(f.contentId && builtIn.has(f.contentId.toLowerCase())))
            .map((f) => ({
              filename: f.filename,
              mimeType: f.mimeType,
              size: f.size,
              isImage: f.mimeType.startsWith("image/") && VIEWABLE_TYPES.includes(f.mimeType),
              viewUrl: VIEWABLE_TYPES.includes(f.mimeType) ? attachmentUrl(thread.id, m.id, f.partId, "inline") : null,
              downloadUrl: attachmentUrl(thread.id, m.id, f.partId, "download"),
            })),
          drafts: {
            reply: { to: r1.to.join(", "), cc: "", subject: replySubject(subject), quote },
            replyAll: { to: r2.to.join(", "), cc: r2.cc.join(", "), subject: replySubject(subject), quote },
            forward: {
              to: "",
              cc: "",
              subject: forwardSubject(subject),
              quote: forwardBlock({ from: h.from ?? from.email, to: h.to ?? "", cc: h.cc ?? "", when: inboxFullTime(at), subject, text: plain }),
            },
          },
        });
      }
      return {
        kind: "ok",
        thread: { status, threadId: thread.id, subject: cleanSubject(headerMap(shown[0].payload?.headers).subject), messages, hiddenCount: all.length - shown.length, send },
      } as const;
    });
  } catch (err) {
    if (err instanceof GoogleReconnectNeeded) return { kind: "status", status: { ...status, state: "needs_reconnect", unreadCount: 0, recent: [] } };
    return { kind: "error", status, message: err instanceof Error ? err.message : "Couldn't open this conversation." };
  }
}

/** For the New email page: who can be sent as. */
export async function getComposeSetup(): Promise<{ status: InboxStatus; send: SendSetup | null; error: string | null } | null> {
  const status = await getInboxStatus({ refresh: false });
  if (!status) return null;
  if (status.state !== "ok") return { status, send: null, error: null };
  const { row } = await loadConnection();
  const view = viewOf(row);
  if (!row || !view) return { status, send: null, error: null };
  try {
    return { status, send: await withGmail(row, (token) => sendSetupFor(token, row, view)), error: null };
  } catch (err) {
    if (err instanceof GoogleReconnectNeeded) return { status: { ...status, state: "needs_reconnect" }, send: null, error: null };
    return { status, send: null, error: err instanceof Error ? err.message : "Couldn't check the mailbox." };
  }
}

// ---------------------------------------------------------------------------
// Settings → Business Inbox (admins)
// ---------------------------------------------------------------------------

export type InboxSettings = {
  configured: { google: boolean; key: boolean; keyProblem: "missing" | "wrong_length" | null };
  notReady: boolean;
  status: InboxStatus;
  connection: null | {
    email: string;
    connectedAt: string;
    connectedByName: string | null;
    view: InboxView | null;
    viewConfirmedAt: string | null;
  };
  /** The connected account's own address and its "send mail as" aliases,
   * and its own Gmail labels — choices for the shared view. */
  choices: { addresses: string[]; labels: Array<{ id: string; name: string }>; error: string | null };
  accounts: Array<{ id: string; name: string; email: string; role: "admin" | "manager"; hasAccess: boolean; isYou: boolean }>;
};

export async function getInboxSettings(): Promise<InboxSettings | null> {
  const profile = await getCurrentProfile();
  const access = await getInboxAccess(profile);
  if (!access.canManage || !profile) return null;
  const admin = createAdminClient();
  const keyProblem = tokenKeyProblem();
  const configured = { google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET), key: keyProblem === null, keyProblem };

  let loaded: Awaited<ReturnType<typeof loadConnection>> = { row: null, notReady: false };
  try {
    loaded = await loadConnection();
  } catch {
    /* shown as not connected */
  }
  const row = loaded.row;
  const [{ data: profiles }, grants] = await Promise.all([
    admin.from("profiles").select("id, full_name, email, role").order("full_name", { ascending: true }),
    loaded.notReady ? Promise.resolve({ data: [] as any[] }) : admin.from("inbox_access").select("user_id"),
  ]);
  const granted = new Set(((grants.data ?? []) as any[]).map((g) => g.user_id));
  const accounts = ((profiles ?? []) as any[]).map((p) => ({
    id: p.id,
    name: p.full_name,
    email: p.email,
    role: (p.role === "admin" ? "admin" : "manager") as "admin" | "manager",
    hasAccess: p.role === "admin" || granted.has(p.id),
    isYou: p.id === profile.id,
  }));

  const choices: InboxSettings["choices"] = { addresses: [], labels: [], error: null };
  if (row && row.status === "connected" && configured.google && configured.key) {
    try {
      await withGmail(row, async (token) => {
        const [sendAs, labels] = await Promise.all([
          gmailGet<{ sendAs?: Array<{ sendAsEmail: string }> }>(token, "/settings/sendAs").catch(() => ({ sendAs: [] })),
          gmailGet<{ labels?: Array<{ id: string; name: string; type: string }> }>(token, "/labels"),
        ]);
        const addrs = new Set<string>([row.google_email.toLowerCase(), ...(sendAs.sendAs ?? []).map((s) => s.sendAsEmail.toLowerCase())]);
        choices.addresses = Array.from(addrs);
        choices.labels = (labels.labels ?? []).filter((l) => l.type === "user").map((l) => ({ id: l.id, name: l.name })).sort((a, b) => a.name.localeCompare(b.name));
      });
    } catch (err) {
      choices.error = err instanceof Error ? err.message : "Couldn't read the mailbox's addresses and labels.";
    }
  }

  const byName = row?.connected_by ? accounts.find((a) => a.id === row.connected_by)?.name ?? null : null;
  return {
    configured,
    notReady: loaded.notReady,
    status: statusFrom(row, access, { notReady: loaded.notReady }),
    connection: row
      ? { email: row.google_email, connectedAt: row.connected_at, connectedByName: byName, view: viewOf(row) ?? draftView(row), viewConfirmedAt: row.view_confirmed_at }
      : null,
    choices,
    accounts,
  };
}

/** A view saved but not yet confirmed isn't used for anything; shown only
 * as the starting choice in Settings. */
function draftView(row: ConnectionRow): InboxView | null {
  if (row.view_mode === "address" && row.view_address) return { mode: "address", address: row.view_address };
  if (row.view_mode === "label" && row.view_label_id) return { mode: "label", labelId: row.view_label_id, labelName: row.view_label_name ?? "" };
  if (row.view_mode === "mailbox") return { mode: "mailbox" };
  return null;
}

/** For the confirm step: how many conversations a proposed view would
 * share, with the five newest, so an admin can check before anyone sees
 * them. */
export async function previewView(view: InboxView): Promise<{ count: number; capped: boolean; sample: InboxSummaryItem[] }> {
  const { row } = await loadConnection();
  if (!row) throw new Error("Connect a mailbox first.");
  if (row.status !== "connected") throw new GoogleReconnectNeeded("Reconnect the mailbox first.");
  return withGmail(row, async (token) => {
    const params = listParams(view, "all");
    const list = await gmailGet<{ threads?: Array<{ id: string }>; nextPageToken?: string }>(token, "/threads", {
      labelIds: params.labelIds,
      q: params.q,
      maxResults: 100,
    });
    const ids = (list.threads ?? []).map((t) => t.id);
    const sample = (await Promise.all(ids.slice(0, 5).map((id) => threadMetadata(token, id))))
      .map((t) => summariseThread(t, view))
      .filter((t): t is InboxSummaryItem => Boolean(t));
    return { count: ids.length, capped: Boolean(list.nextPageToken), sample };
  });
}
