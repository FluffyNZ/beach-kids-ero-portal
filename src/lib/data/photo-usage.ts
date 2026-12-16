import "server-only";
// Photos (stage 4): where photos have been used (photo_uses, 0126), for the
// photo viewer, a child's Photos tab and Photos → Where used. Logins that
// manage photos only (the database's own rule). Each use is checked against
// the children's permissions NOW, so content affected by a withdrawn or
// declined permission stands out.
import { createClient } from "@/lib/supabase/server";
import { getProfilesMap } from "@/lib/data/profiles";
import { canManagePhotos, loadChildUses } from "@/lib/data/photos";
import { usageConcerns, type PhotoUsage, type UseKind, type UseStatus } from "@/lib/photos/uses";
import type { PhotoUseKey } from "@/lib/photos/permissions";

export type UsageRow = PhotoUsage & { usedByName: string | null; createdByName: string | null; thumbUrl?: string | null };

async function hydrate(rows: any[], opts: { thumbs?: boolean } = {}): Promise<UsageRow[]> {
  if (!rows.length) return [];
  const supabase = createClient();
  const photoIds = Array.from(new Set(rows.map((r) => r.photo_id as string)));
  const [{ data: tags }, profiles] = await Promise.all([(supabase.from("photo_children") as any).select("photo_id, child_id").in("photo_id", photoIds), getProfilesMap()]);
  const nowTags = new Map<string, string[]>();
  for (const t of (tags ?? []) as any[]) nowTags.set(t.photo_id, [...(nowTags.get(t.photo_id) ?? []), t.child_id]);
  const allKids = Array.from(new Set(rows.flatMap((r) => [...((r.child_ids ?? []) as string[]), ...(nowTags.get(r.photo_id) ?? [])])));
  const perms = await loadChildUses(allKids);
  let thumbs = new Map<string, string>();
  if (opts.thumbs) {
    const { data: ph } = await (supabase.from("photos") as any).select("id, thumb_path").in("id", photoIds);
    const paths = ((ph ?? []) as any[]).map((p) => p.thumb_path);
    const { data: signed } = paths.length ? await supabase.storage.from("centre-photos").createSignedUrls(paths, 60 * 30) : { data: [] };
    const byPath = new Map<string, string>();
    for (const s of (signed ?? []) as any[]) if (s.path && s.signedUrl) byPath.set(s.path, s.signedUrl);
    thumbs = new Map(((ph ?? []) as any[]).map((p) => [p.id, byPath.get(p.thumb_path) ?? ""]));
  }
  const name = (id: string | null) => (id ? profiles.get(id)?.full_name ?? "Former login" : null);
  return rows.map((r) => {
    const childIds = Array.from(new Set([...((r.child_ids ?? []) as string[]), ...(nowTags.get(r.photo_id) ?? [])]));
    return {
      id: r.id,
      photoId: r.photo_id,
      kind: r.use_kind as UseKind,
      status: (r.status ?? "draft") as UseStatus,
      permissionUse: (r.permission_use ?? null) as PhotoUseKey | null,
      label: r.ref_label ?? null,
      link: r.ref_link ?? null,
      audience: r.audience ?? null,
      childIds,
      ownChildId: r.own_child_id ?? null,
      usedAt: r.used_at ?? null,
      usedBy: r.used_by ?? null,
      createdAt: r.created_at,
      createdBy: r.created_by ?? null,
      usedByName: name(r.used_by ?? null),
      createdByName: name(r.created_by ?? null),
      concerns: usageConcerns({ permissionUse: (r.permission_use ?? null) as PhotoUseKey | null, childIds, ownChildId: r.own_child_id ?? null, perms }),
      ...(opts.thumbs ? { thumbUrl: thumbs.get(r.photo_id) || null } : {}),
    };
  });
}

// Named columns: before 0126 the old table has no status, so this errors and
// the screens say the update is needed rather than "not used anywhere".
const COLS = "id, photo_id, use_kind, ref_id, status, permission_use, ref_label, ref_link, audience, child_ids, own_child_id, used_at, used_by, created_at, created_by";

const ORDER = (a: UsageRow, b: UsageRow) => String(b.usedAt ?? b.createdAt).localeCompare(String(a.usedAt ?? a.createdAt));

/** Where one photo has been used. Null until 0126 is run. */
export async function getPhotoUsage(photoId: string): Promise<UsageRow[] | null> {
  if (!(await canManagePhotos())) return [];
  const { data, error } = await (createClient().from("photo_uses") as any).select(COLS).eq("photo_id", photoId).order("created_at", { ascending: false }).limit(100);
  if (error) return null;
  return (await hydrate((data ?? []) as any[])).sort(ORDER);
}

/** Where photos of one child have been used (then or tagged since). */
export async function getChildUsage(childId: string): Promise<UsageRow[] | null> {
  if (!(await canManagePhotos())) return [];
  const supabase = createClient();
  const { data: tagged } = await (supabase.from("photo_children") as any).select("photo_id").eq("child_id", childId).limit(2000);
  const photoIds = ((tagged ?? []) as any[]).map((t) => t.photo_id);
  const [a, b] = await Promise.all([
    (supabase.from("photo_uses") as any).select(COLS).contains("child_ids", [childId]).limit(300),
    photoIds.length ? (supabase.from("photo_uses") as any).select(COLS).in("photo_id", photoIds.slice(0, 500)).limit(300) : Promise.resolve({ data: [], error: null }),
  ]);
  if (a.error) return null;
  const rows = new Map<string, any>();
  for (const r of [...((a.data ?? []) as any[]), ...(((b as any).data ?? []) as any[])]) rows.set(r.id, r);
  return (await hydrate(Array.from(rows.values()), { thumbs: true })).sort(ORDER);
}

/** Every use, newest first; with `concernsOnly`, just those affected by a permission now missing. */
export async function getUsageOverview(opts: { concernsOnly?: boolean; limit?: number } = {}): Promise<UsageRow[] | null> {
  if (!(await canManagePhotos())) return [];
  const { data, error } = await (createClient().from("photo_uses") as any).select(COLS).order("created_at", { ascending: false }).limit(Math.min(opts.limit ?? 300, 1000));
  if (error) return null;
  const rows = (await hydrate((data ?? []) as any[], { thumbs: true })).sort(ORDER);
  return opts.concernsOnly ? rows.filter((r) => r.concerns.length > 0) : rows;
}
