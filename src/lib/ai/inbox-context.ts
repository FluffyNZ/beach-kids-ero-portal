// AI Reply (Business Inbox): what of a conversation goes to the AI. Only the
// email being replied to and up to two earlier messages, each without the
// older emails quoted inside it, cut to a sensible length. Pure and
// client-safe, so the screen can say exactly what's shared.

export const AI_THREAD_LIMITS = { earlier: 2, perMessage: 4000 } as const;

/** Drops the older emails quoted at the bottom of a reply ("On … wrote:",
 * lines starting with ">", "-----Original Message-----", forwarded blocks). */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const next = lines[i + 1] ?? "";
    if (/^\s*>/.test(l)) continue;
    if (/^\s*On .{3,200}wrote:\s*$/i.test(l) || (/^\s*On .{3,200}$/i.test(l) && /wrote:\s*$/i.test(next))) break;
    if (/^-{2,}\s*(Original Message|Forwarded message)\s*-{2,}/i.test(l.trim())) break;
    if (/^From: .+/i.test(l) && /^(Sent|Date): .+/i.test(next)) break;
    out.push(l);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export type ThreadMessageForAi = { id: string; fromName: string; fromEmail: string; sentByUs: boolean; at: string; text: string };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n[…cut short…]` : s);

/** The text sent as the (untrusted) email: earlier messages first, oldest
 * first, then the one being replied to. Null if that message isn't found. */
export function conversationForAi(messages: ThreadMessageForAi[], targetId: string): { text: string; count: number; sender: { name: string; email: string; sentByUs: boolean } } | null {
  const i = messages.findIndex((m) => m.id === targetId);
  if (i < 0) return null;
  const pick = [...messages.slice(Math.max(0, i - AI_THREAD_LIMITS.earlier), i), messages[i]];
  const parts = pick.map((m, n) => {
    const who = m.sentByUs ? "the centre" : m.fromName && m.fromName !== m.fromEmail ? m.fromName : "the sender";
    const label = n === pick.length - 1 ? `THE EMAIL TO REPLY TO (from ${who})` : `Earlier in the conversation (from ${who})`;
    return `${label}:\n${clip(stripQuoted(m.text) || "(no text)", AI_THREAD_LIMITS.perMessage)}`;
  });
  const t = messages[i];
  return { text: parts.join("\n\n"), count: pick.length, sender: { name: t.fromName, email: t.fromEmail, sentByUs: t.sentByUs } };
}

/** A first name to greet, from the sender's display name. Null when the
 * name is just an address or looks like an organisation. */
export function greetingName(fromName: string, fromEmail: string): string | null {
  const name = (fromName ?? "").trim().replace(/^["']|["']$/g, "");
  if (!name || name.includes("@") || name.toLowerCase() === fromEmail.toLowerCase()) return null;
  if (/\b(ltd|limited|team|office|admin|info|noreply|no-reply|ministry|council|support|accounts)\b/i.test(name)) return null;
  const first = name.includes(",") ? name.split(",")[1].trim().split(/\s+/)[0] : name.split(/\s+/)[0];
  return first && /^[\p{L}'’-]{2,30}$/u.test(first) ? first : null;
}
