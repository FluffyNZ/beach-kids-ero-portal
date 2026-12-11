// Rules for "Send test email" that don't need the server: which addresses
// count, and what to say when the sending service refuses a test. Pure.

export function normaliseAddress(a: string | null | undefined): string {
  return (a ?? "").trim().toLowerCase();
}

/** Earlydesk account emails first (the signed-in person's own first), then
 * any extra addresses in EMAIL_TEST_ADDRESSES (comma or space separated),
 * without duplicates. */
export function authorisedTestAddresses(input: { me: string | null; accounts: string[]; extra: string | undefined | null }): string[] {
  const out: string[] = [];
  const add = (a: string | null | undefined) => {
    const n = normaliseAddress(a);
    if (n && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(n) && !out.includes(n)) out.push(n);
  };
  add(input.me);
  input.accounts.forEach(add);
  (input.extra ?? "").split(/[,\s]+/).forEach(add);
  return out;
}

/** The sender's own address, e.g. "onboarding@resend.dev" from "Beach Kids <onboarding@resend.dev>". */
export function senderAddress(from: string): string {
  const m = from.match(/<([^>]+)>/);
  return normaliseAddress(m ? m[1] : from);
}

export function isTestSender(from: string): boolean {
  return /@resend\.dev$/i.test(senderAddress(from));
}

/** A plain explanation of why the sending service didn't accept a test,
 * including what Beach Kids still needs to set up when that's the cause. */
export function explainTestSendError(message: string, from: string, to: string): string {
  const m = message ?? "";
  const ownOnly = m.match(/only send testing emails to your own email address \(([^)]+)\)/i);
  if (ownOnly || (isTestSender(from) && /testing emails|verify a domain/i.test(m))) {
    const owner = ownOnly?.[1];
    return [
      `The sending service didn't accept a test to ${to}.`,
      `Earlydesk is still using the service's test sender (${senderAddress(from)}), which only delivers to the sending account's own address${owner ? ` (${owner})` : ""}.`,
      "To send tests and family emails to other addresses, Beach Kids needs a verified sender: add beachkids.co.nz as a domain in Resend, add the DNS records it gives you, and once it shows as verified set CONTACT_FROM_EMAIL in Vercel (for example \"Beach Kids <hello@beachkids.co.nz>\"), then redeploy.",
    ].join(" ");
  }
  if (/domain is not verified|not verified/i.test(m)) {
    return `The sending service didn't accept a test to ${to}: the sender domain for ${senderAddress(from)} isn't verified yet. Finish verifying it in Resend (Domains), then try again. Details: ${m}`;
  }
  if (/api key|unauthori[sz]ed|RESEND_API_KEY/i.test(m)) {
    return `The sending service didn't accept a test to ${to}: Earlydesk's sending key isn't working. Check RESEND_API_KEY in Vercel. Details: ${m}`;
  }
  if (/rate limit|too many/i.test(m)) return `The sending service is busy (too many emails at once). Wait a minute and send the test again.`;
  return `The sending service didn't accept a test to ${to}. Details: ${m}`;
}
