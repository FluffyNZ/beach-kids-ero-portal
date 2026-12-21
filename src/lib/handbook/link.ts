import "server-only";
import { getPublishedHandbook } from "@/lib/data/handbook-public";
import { handbookHref } from "@/lib/email-design/model";

// The public address of the centre's whānau handbook, for emails. Asked
// afresh each time (the same signed-out check the public page uses), so an
// email only ever links to a handbook that is published right now, and a new
// edition carries through without anyone changing a template.

/** The centre's own handbook address (each centre has its own; Beach Kids is "beach-kids"). */
export const CENTRE_HANDBOOK_SLUG = "beach-kids";

function siteOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
  return configured && /^https:\/\//i.test(configured) ? configured : "https://earlydesk.nz";
}

/** The link to the published handbook and when it was last updated, or null while none is published (or it can't be checked). Never throws. */
export async function publishedHandbookLink(slug: string = CENTRE_HANDBOOK_SLUG): Promise<{ url: string; updated: string } | null> {
  try {
    const content = await getPublishedHandbook(slug);
    if (!content) return null;
    const url = handbookHref(`${siteOrigin()}/handbook/${slug}`);
    return url ? { url, updated: content.updated } : null;
  } catch {
    return null;
  }
}

/** The {{handbook_url}} value for filling in an email: the address, or "" while no handbook is published.
 * Kept for a minute, so a send to many families asks once. */
let recent: { at: number; url: string } | null = null;
export async function handbookUrlValue(): Promise<string> {
  if (recent && Date.now() - recent.at < 60_000) return recent.url;
  const url = (await publishedHandbookLink())?.url ?? "";
  recent = { at: Date.now(), url };
  return url;
}
