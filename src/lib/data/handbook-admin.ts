import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isManagementLogin } from "@/lib/data/profiles";
import { HANDBOOK_DEFAULT } from "@/lib/handbook/default";

// Settings → Whānau handbook (0144): the working draft, what's published, and every published
// version. Manager and admin logins. Reads only; changes go through lib/actions/handbook.ts.

export const handbookNotReady = (m: string | undefined) => /handbook/.test(m ?? "") && /does not exist|schema cache|not find/i.test(m ?? "");

export type HandbookAdmin =
  | { state: "not_authorised" }
  | { state: "needs_update" }
  | { state: "error"; message: string }
  | {
      state: "ready";
      id: string;
      name: string;
      version: number;
      /** The working copy; the starting wording when nothing has been saved yet. */
      draft: unknown;
      draftIsStarter: boolean;
      draftSavedAt: string | null;
      published: { id: string; content: unknown; at: string } | null;
      history: Array<{ id: string; at: string; note: string | null; live: boolean }>;
      slugs: string[];
    };

export async function getHandbookAdmin(): Promise<HandbookAdmin> {
  if (!(await isManagementLogin())) return { state: "not_authorised" };
  const db = createClient() as any;
  const h = await db.from("handbooks").select("id, name, version, draft, draft_saved_at, published_version_id").eq("is_default", true).maybeSingle();
  if (h.error) return handbookNotReady(h.error.message) ? { state: "needs_update" } : { state: "error", message: h.error.message };
  if (!h.data) return { state: "needs_update" };
  const [versions, addresses] = await Promise.all([
    db.from("handbook_versions").select("id, content, published_at, note").eq("handbook_id", h.data.id).order("published_at", { ascending: false }).limit(50),
    db.from("handbook_addresses").select("slug").eq("handbook_id", h.data.id),
  ]);
  const list = (versions.data ?? []) as any[];
  const live = list.find((v) => v.id === h.data.published_version_id) ?? null;
  return {
    state: "ready",
    id: h.data.id, name: h.data.name, version: h.data.version,
    draft: h.data.draft ?? HANDBOOK_DEFAULT, draftIsStarter: !h.data.draft, draftSavedAt: h.data.draft_saved_at ?? null,
    published: live ? { id: live.id, content: live.content, at: live.published_at } : null,
    history: list.map((v) => ({ id: v.id, at: v.published_at, note: v.note ?? null, live: v.id === h.data.published_version_id })),
    slugs: ((addresses.data ?? []) as any[]).map((a) => a.slug),
  };
}
