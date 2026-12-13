import "server-only";
// The link in an invoice email that opens the family's payment page.
//
// It is an opaque, signed link for ONE invoice: the invoice's random id, an
// expiry, and a signature made with a secret only the server has. It holds
// no name, amount or invoice number, can't be guessed or altered, and
// stops working when it expires or the secret is changed. Opening it only
// ever shows payment details: it can't create a charge or change anything.

const DAY = 86_400;
export const PAY_LINK_DAYS = 120;

function secret(): string | null {
  const own = process.env.PAY_LINK_SECRET?.trim();
  if (own) return own;
  // No extra setup needed: derive the signing key from a secret the server already holds.
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return service ? `earlydesk-pay-link-v1:${service}` : null;
}

const b64url = (bytes: Uint8Array) => {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function sign(message: string, key: string): Promise<string> {
  const enc = new TextEncoder();
  const k = await globalThis.crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await globalThis.crypto.subtle.sign("HMAC", k, enc.encode(message))));
}

/** The token for an invoice's payment page, or null when the server has no signing secret. */
export async function payToken(invoiceId: string, now: Date = new Date()): Promise<string | null> {
  const key = secret();
  if (!key || !/^[0-9a-f-]{36}$/i.test(invoiceId)) return null;
  const id = invoiceId.replace(/-/g, "").toLowerCase();
  const exp = (Math.floor(now.getTime() / 1000) + PAY_LINK_DAYS * DAY).toString(36);
  return `${id}.${exp}.${await sign(`${id}.${exp}`, key)}`;
}

export async function payUrl(invoiceId: string, origin = "https://www.earlydesk.nz", now: Date = new Date()): Promise<string | null> {
  const token = await payToken(invoiceId, now);
  return token ? `${origin}/pay/${token}` : null;
}

export type PayTokenCheck = { ok: true; invoiceId: string } | { ok: false; reason: "invalid" | "expired" };

export async function checkPayToken(token: string, now: Date = new Date()): Promise<PayTokenCheck> {
  const key = secret();
  const m = /^([0-9a-f]{32})\.([0-9a-z]{1,10})\.([A-Za-z0-9_-]{43})$/.exec(token ?? "");
  if (!key || !m) return { ok: false, reason: "invalid" };
  const expected = await sign(`${m[1]}.${m[2]}`, key);
  // Compare every character, so the time taken doesn't hint at how much matched.
  let diff = expected.length ^ m[3].length;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ (m[3].charCodeAt(i) || 0);
  if (diff !== 0) return { ok: false, reason: "invalid" };
  if (parseInt(m[2], 36) * 1000 < now.getTime()) return { ok: false, reason: "expired" };
  const h = m[1];
  return { ok: true, invoiceId: `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` };
}
