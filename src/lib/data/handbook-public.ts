import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { cleanHandbook, HANDBOOK_SLUG, type HandbookContent } from "@/lib/handbook/content";

// Reads the published handbook for the public page.
//
// This deliberately does NOT use the signed-in person's session, the
// service-role key or any cookie. It asks the database as a signed-out
// visitor, through the one function a signed-out visitor is allowed to run
// (handbook_public, migration 0144). So the page shows exactly the same
// thing to everyone, and even a mistake in this file could not read a
// draft, a child, a staff member or a financial record: the database would
// refuse.

/** The published handbook at this address (null = the plain /handbook
 * address), or null when there's none, it isn't published, or it couldn't
 * be read. Never throws. */
export async function getPublishedHandbook(slug: string | null): Promise<HandbookContent | null> {
  if (slug !== null && !HANDBOOK_SLUG.test(slug)) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  try {
    const supabase = createSupabaseClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      // Always ask afresh. Without this the site would keep an earlier
      // answer, and a take-down or a new edition wouldn't show.
      global: { fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, cache: "no-store" }) },
    });
    const { data, error } = await supabase.rpc("handbook_public", { p_slug: slug });
    if (error || !data || typeof data !== "object") return null;
    const row = data as { content?: unknown; publishedAt?: unknown };
    return cleanHandbook(row.content, typeof row.publishedAt === "string" ? row.publishedAt : null, slug ?? "handbook");
  } catch {
    return null;
  }
}
