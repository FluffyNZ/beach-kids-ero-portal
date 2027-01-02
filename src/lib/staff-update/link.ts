import "server-only";
// A staff member's own private page, opened from their email with nobody
// signed in (0167, su_by_link). The link is checked by the database on every
// call, through the service key, and can only ever reach that one person's
// update. Opening a page changes nothing: mail scanners open links too.
import { createAdminClient } from "@/lib/supabase/admin";
import type { LinkEnd } from "./types";

export const TOKEN = /^[0-9a-f]{64}$/;
export type LinkRead<T> = { kind: "ok"; data: T } | { kind: "end"; why: LinkEnd["state"] } | { kind: "failed" };

export async function byLink<T>(token: string, what: string, p: Record<string, unknown> = {}): Promise<LinkRead<T> & { error?: { code?: string; message?: string } }> {
  if (!TOKEN.test(token)) return { kind: "end", why: "unknown" };
  try {
    const { data, error } = await (createAdminClient() as any).rpc("su_by_link", { p_token: token, p_do: what, p });
    if (error || !data) return { kind: "failed", error: error ?? undefined };
    return data.state === "ok" ? { kind: "ok", data: data as T } : { kind: "end", why: data.state };
  } catch {
    return { kind: "failed" };
  }
}

const BUCKET = process.env.NEXT_PUBLIC_POLICIES_BUCKET || "policies";
/** False when the document can't be fetched right now. Nobody is asked to sign for something they can't open. */
export async function canOpenFile(path: string | null | undefined): Promise<boolean> {
  if (!path) return false;
  const { data, error } = await (createAdminClient() as any).storage.from(BUCKET).createSignedUrl(path, 60);
  return !error && Boolean(data?.signedUrl);
}
export const CANT_OPEN = "The document can't be opened right now, so it can't be signed yet. What you wrote is still here. Try again soon, or ask for a paper copy.";
