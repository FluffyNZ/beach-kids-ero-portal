import { NextRequest } from "next/server";
import { getInboxAccess, loadConnection, messagesInView, threadVisible, viewOf, withGmail, type GmailMessage, type GmailThread } from "@/lib/data/inbox";
import { GmailError, GoogleReconnectNeeded, gmailGet } from "@/lib/inbox/google";
import { VIEWABLE_TYPES, isThreadId, type GmailPart } from "@/lib/inbox/view";

export const dynamic = "force-dynamic";

// A file from an email in the Business Inbox: a picture built into the email
// (shown in place) or an attachment (viewed or downloaded).
//
// Same rules as everything else in the inbox: signed in (middleware), with
// inbox access, and only from a message that's in the shared view — a
// personal email in the same Gmail account can't be reached this way, even
// with a hand-made link. Pictures and PDFs can be shown in the browser;
// anything else (including SVG and HTML files, which could run code) only
// downloads.

const MAX_BYTES = 25_000_000;

function notFound(message = "Not found") {
  return new Response(message, { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

function findPart(p: GmailPart | undefined, partId: string): GmailPart | null {
  if (!p) return null;
  if (p.partId === partId) return p;
  for (const c of p.parts ?? []) {
    const hit = findPart(c, partId);
    if (hit) return hit;
  }
  return null;
}

function fromBase64Url(data: string): Uint8Array {
  const b64 = data.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function contentDisposition(kind: "inline" | "attachment", filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\\r\n]/g, "_") || "attachment";
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const threadId = q.get("t") ?? "";
  const messageId = q.get("m") ?? "";
  const partId = q.get("p") ?? "";
  const wantsInline = q.get("inline") === "1";
  if (!isThreadId(threadId) || !/^[0-9a-z]{1,64}$/i.test(messageId) || !/^[0-9.]{1,20}$/.test(partId)) return notFound();

  const access = await getInboxAccess();
  if (!access.allowed) return notFound();
  const { row } = await loadConnection();
  const view = viewOf(row);
  if (!row || !view || row.status !== "connected") return notFound("The Business Inbox isn't connected.");

  try {
    return await withGmail(row, async (token) => {
      const thread = await gmailGet<GmailThread>(token, `/threads/${threadId}`, { format: "metadata", metadataHeaders: ["From", "To", "Cc", "Delivered-To", "X-Original-To"] });
      const shown = messagesInView(thread, view);
      const inTrash = shown.some((m) => (m.labelIds ?? []).includes("TRASH"));
      if (!shown.some((m) => m.id === messageId) || !(threadVisible(view, shown) || inTrash)) return notFound();

      const message = await gmailGet<GmailMessage>(token, `/messages/${messageId}`, { format: "full" });
      if (message.threadId !== threadId) return notFound();
      const part = findPart(message.payload, partId);
      if (!part || !(part.body?.attachmentId || part.body?.data)) return notFound();
      if ((part.body?.size ?? 0) > MAX_BYTES) return notFound("That file is too big to open here — open it in Gmail.");

      const data = part.body?.data ?? (await gmailGet<{ data?: string }>(token, `/messages/${messageId}/attachments/${part.body!.attachmentId}`)).data;
      if (!data) return notFound();
      const bytes = fromBase64Url(data);

      const type = (part.mimeType ?? "").toLowerCase();
      const viewable = VIEWABLE_TYPES.includes(type);
      const inline = wantsInline && viewable;
      const filename = part.filename || `attachment-${partId}`;
      return new Response(bytes as unknown as BodyInit, {
        status: 200,
        headers: {
          "Content-Type": inline ? type : "application/octet-stream",
          "Content-Disposition": contentDisposition(inline ? "inline" : "attachment", filename),
          "Content-Length": String(bytes.byteLength),
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, max-age=300",
          "Referrer-Policy": "no-referrer",
        },
      });
    });
  } catch (err) {
    if (err instanceof GoogleReconnectNeeded) return notFound("The mailbox needs reconnecting.");
    if (err instanceof GmailError && err.status === 404) return notFound();
    return new Response("Couldn't get that file from Gmail just now. Try again in a moment.", { status: 502, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
}
