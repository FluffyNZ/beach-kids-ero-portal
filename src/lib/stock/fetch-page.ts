import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// Fetches one public web page or image that a signed-in staff member asked
// for (Get product details / Refresh from supplier). Guarded so it can only
// reach the public internet: http(s) on the normal ports, no logins in the
// address, and never a private, local or cloud-metadata address — checked
// again on every redirect. Small, slow or oversized responses are cut off.

export type FetchedPage =
  | { ok: true; status: number; finalUrl: string; contentType: string; body: Uint8Array }
  | { ok: false; error: string; status?: number; finalUrl?: string };

const MAX_REDIRECTS = 4;

/** Private, loopback, link-local, carrier-grade NAT, multicast and reserved ranges. */
export function isBlockedAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isBlockedAddress(mapped[1]);
    return x === "::" || x === "::1" || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || /^ff/.test(x) || x.startsWith("64:ff9b:") || x.startsWith("2001:db8");
  }
  return true;
}

/** Only ordinary public web addresses. */
export function checkPublicUrl(raw: string): { ok: true; url: URL } | { ok: false; error: string } {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, error: "That doesn’t look like a web address. Paste the full link, starting with https://" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, error: "Use a web link starting with https://" };
  if (url.username || url.password) return { ok: false, error: "Remove the login details from the link." };
  if (url.port && url.port !== "80" && url.port !== "443") return { ok: false, error: "That link uses an unusual port, so it can’t be read." };
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".") && !isIP(host)) {
    return { ok: false, error: "Only public supplier websites can be read." };
  }
  if (isIP(host) && isBlockedAddress(host)) return { ok: false, error: "Only public supplier websites can be read." };
  return { ok: true, url };
}

type LookupFn = (host: string) => Promise<string[]>;
const defaultLookup: LookupFn = async (host) => (await lookup(host, { all: true, verbatim: true })).map((r) => r.address);

export async function fetchPublic(
  raw: string,
  { accept, maxBytes, timeoutMs = 8000, lookupFn = defaultLookup }: { accept: string; maxBytes: number; timeoutMs?: number; lookupFn?: LookupFn }
): Promise<FetchedPage> {
  let current = raw;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const checked = checkPublicUrl(current);
      if (!checked.ok) return { ok: false, error: checked.error, finalUrl: current };
      const host = checked.url.hostname.replace(/^\[|\]$/g, "");
      let addresses: string[];
      try {
        addresses = isIP(host) ? [host] : await lookupFn(host);
      } catch {
        return { ok: false, error: "That website couldn’t be found. Check the link." };
      }
      if (!addresses.length || addresses.some(isBlockedAddress)) return { ok: false, error: "Only public supplier websites can be read." };

      const res = await fetch(checked.url, {
        redirect: "manual",
        signal: controller.signal,
        headers: {
          accept,
          "accept-language": "en-NZ,en;q=0.8",
          "user-agent": "Mozilla/5.0 (compatible; EarlydeskStockList/1.0; one page requested by Beach Kids staff)",
        },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        current = new URL(res.headers.get("location")!, checked.url).toString();
        continue;
      }
      const contentType = res.headers.get("content-type") ?? "";
      const declared = Number(res.headers.get("content-length") ?? 0);
      if (declared > maxBytes) return { ok: false, error: "That file is too large to read.", status: res.status, finalUrl: checked.url.toString() };
      const reader = res.body?.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > maxBytes) {
            await reader.cancel();
            return { ok: false, error: "That page is too large to read.", status: res.status, finalUrl: checked.url.toString() };
          }
          chunks.push(value);
        }
      }
      const body = new Uint8Array(size);
      let offset = 0;
      for (const c of chunks) {
        body.set(c, offset);
        offset += c.byteLength;
      }
      return { ok: true, status: res.status, finalUrl: checked.url.toString(), contentType, body };
    }
    return { ok: false, error: "That link redirects too many times." };
  } catch (err) {
    if ((err as Error)?.name === "AbortError") return { ok: false, error: "The supplier’s website took too long to respond. Try again, or fill in the details yourself." };
    return { ok: false, error: "The supplier’s website couldn’t be reached. Try again, or fill in the details yourself." };
  } finally {
    clearTimeout(timer);
  }
}

/** Page bytes as text, using the charset the site declares. */
export function decodeText(page: { contentType: string; body: Uint8Array }): string {
  const charset = page.contentType.match(/charset=([^;]+)/i)?.[1]?.trim().toLowerCase() ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(page.body);
  } catch {
    return new TextDecoder("utf-8").decode(page.body);
  }
}
