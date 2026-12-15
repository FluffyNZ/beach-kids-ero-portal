import "server-only";
// Photos (0123): reads for the gallery. Admin logins only (can_manage_photos
// in the database, and checked here first): anyone else gets nothing, so no
// photo, link or child's name reaches their browser. Images are only ever
// served as short-lived signed links.
import * as React from "react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, getProfilesMap } from "@/lib/data/profiles";
import { shiftRooms } from "@/lib/roster-activity";
import { PHOTO_BUCKET, PHOTO_PAGE_SIZE, SIGNED_URL_SECONDS, CENTRE_WIDE, nzDate, type ChildPermission, type InternalPermission, type PhotoFilters } from "@/lib/photos/rules";

const perRequest: <F extends (...args: any[]) => any>(fn: F) => F = (React as any).cache ?? ((fn: any) => fn);
const CHILD_PHOTO_BUCKET = process.env.NEXT_PUBLIC_CHILD_PHOTOS_BUCKET || "child-photos";

export const canManagePhotos = perRequest(async function canManagePhotos(): Promise<boolean> {
  const me = await getCurrentProfile();
  return me?.role === "admin" && (me as { active?: boolean }).active !== false;
});

export type PhotoRow = {
  id: string;
  taken_at: string;
  taken_on: string;
  taken_at_source: string;
  width: number | null;
  height: number | null;
  thumb_path: string;
  display_path: string;
  original_path: string;
  original_bytes: number;
  display_bytes: number;
  thumb_bytes: number;
  centre_wide: boolean;
  no_children: boolean;
  activity_title: string | null;
  caption: string | null;
  uploaded_by: string | null;
  uploaded_at: string;
  deleted_at: string | null;
};

export type GridPhoto = { id: string; taken_at: string; taken_on: string; thumbUrl: string | null; width: number | null; height: number | null; tagged: number; deletedAt: string | null; activity: string | null };
export type PhotoCursor = { takenAt: string; id: string } | null;

export type PhotoChild = { id: string; name: string; roomId: string | null; status: string; photoUrl: string | null };
export type PhotoRoom = { id: string; name: string; color: string | null };
export type PhotoAlbum = { id: string; title: string; description: string | null; albumDate: string | null; count: number; coverUrl: string | null; coverPhotoId: string | null };
export type PhotoContext = { rooms: PhotoRoom[]; children: PhotoChild[]; uploaders: Array<{ id: string; name: string }>; albums: PhotoAlbum[]; me: { id: string; name: string } };

async function sign(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = Array.from(new Set(paths.filter(Boolean)));
  if (!unique.length) return out;
  const { data } = await createClient().storage.from(PHOTO_BUCKET).createSignedUrls(unique, SIGNED_URL_SECONDS);
  for (const r of (data ?? []) as Array<{ path: string | null; signedUrl: string | null }>) if (r.path && r.signedUrl) out.set(r.path, r.signedUrl);
  return out;
}

/** One page of the gallery (newest first), with signed thumbnail links. */
export async function listPhotos(f: PhotoFilters, cursor: PhotoCursor = null, limit = PHOTO_PAGE_SIZE): Promise<{ items: GridPhoto[]; next: PhotoCursor }> {
  if (!(await canManagePhotos())) return { items: [], next: null };
  const supabase = createClient();
  const { data, error } = await (supabase as any).rpc("list_photos", {
    p_view: f.view === "deleted" ? "deleted" : f.view === "untagged" ? "untagged" : "all",
    p_child: f.child,
    p_room: f.room && f.room !== CENTRE_WIDE ? f.room : null,
    p_centre_wide: f.room === CENTRE_WIDE,
    p_from: f.from,
    p_to: f.to,
    p_uploader: f.uploader,
    p_album: f.album,
    p_before_taken: cursor?.takenAt ?? null,
    p_before_id: cursor?.id ?? null,
    p_limit: limit + 1,
  });
  if (error) throw new Error(`Couldn't load photos: ${error.message}`);
  const rows = ((data ?? []) as PhotoRow[]).slice(0, limit);
  const more = ((data ?? []) as PhotoRow[]).length > limit;
  const ids = rows.map((r) => r.id);
  const [urls, tags] = await Promise.all([
    sign(rows.map((r) => r.thumb_path)),
    ids.length ? supabase.from("photo_children").select("photo_id").in("photo_id", ids) : Promise.resolve({ data: [] as any[] }),
  ]);
  const tagCount = new Map<string, number>();
  for (const t of ((tags as any).data ?? []) as Array<{ photo_id: string }>) tagCount.set(t.photo_id, (tagCount.get(t.photo_id) ?? 0) + 1);
  const last = rows[rows.length - 1];
  return {
    items: rows.map((r) => ({ id: r.id, taken_at: r.taken_at, taken_on: r.taken_on, thumbUrl: urls.get(r.thumb_path) ?? null, width: r.width, height: r.height, tagged: tagCount.get(r.id) ?? 0, deletedAt: r.deleted_at, activity: r.activity_title })),
    next: more && last ? { takenAt: last.taken_at, id: last.id } : null,
  };
}

/** Rooms, children (with their profile photo), uploaders and albums for pickers and filters. */
export const getPhotoContext = perRequest(async function getPhotoContext(): Promise<PhotoContext | null> {
  if (!(await canManagePhotos())) return null;
  const supabase = createClient();
  const me = await getCurrentProfile();
  const [{ data: rooms }, { data: kids }, { data: up }, albums, profiles] = await Promise.all([
    supabase.from("roster_rooms").select("id, name, color, sort_order").order("sort_order"),
    supabase.from("children").select("id, full_name, preferred_name, room_id, status, photo_storage_path").order("full_name"),
    (supabase.from("photos") as any).select("uploaded_by").not("uploaded_by", "is", null).limit(5000),
    getAlbums(),
    getProfilesMap(),
  ]);
  const childRows = (kids ?? []) as Array<{ id: string; full_name: string; preferred_name: string | null; room_id: string | null; status: string; photo_storage_path: string | null }>;
  const photoPaths = childRows.map((c) => c.photo_storage_path).filter(Boolean) as string[];
  const childUrls = new Map<string, string>();
  if (photoPaths.length) {
    const { data } = await supabase.storage.from(CHILD_PHOTO_BUCKET).createSignedUrls(photoPaths, SIGNED_URL_SECONDS);
    for (const r of (data ?? []) as Array<{ path: string | null; signedUrl: string | null }>) if (r.path && r.signedUrl) childUrls.set(r.path, r.signedUrl);
  }
  const uploaderIds = Array.from(new Set([...(((up ?? []) as any[]).map((r) => r.uploaded_by) as string[]), ...(me?.id ? [me.id] : [])]));
  return {
    rooms: shiftRooms(((rooms ?? []) as PhotoRoom[]).map((r) => ({ id: r.id, name: r.name, color: r.color ?? null }))),
    children: childRows.map((c) => ({
      id: c.id,
      name: c.preferred_name && !c.full_name.startsWith(c.preferred_name) ? `${c.full_name} (${c.preferred_name})` : c.full_name,
      roomId: c.room_id,
      status: c.status,
      photoUrl: c.photo_storage_path ? childUrls.get(c.photo_storage_path) ?? null : null,
    })),
    uploaders: uploaderIds.map((id) => ({ id, name: profiles.get(id)?.full_name ?? "Former login" })).sort((a, b) => a.name.localeCompare(b.name)),
    albums,
    me: { id: me?.id ?? "", name: me?.full_name ?? "You" },
  };
});

export async function getAlbums(): Promise<PhotoAlbum[]> {
  if (!(await canManagePhotos())) return [];
  const supabase = createClient();
  const [{ data: albums }, { data: summary }] = await Promise.all([
    (supabase.from("photo_albums") as any).select("*").order("album_date", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }),
    (supabase as any).rpc("photo_summary"),
  ]);
  const stats = new Map<string, { count: number; latest: string | null }>(((summary as any)?.albums ?? []).map((a: any) => [a.album_id, { count: Number(a.count), latest: a.latest ?? null }]));
  const coverId = (a: any) => a.cover_photo_id ?? stats.get(a.id)?.latest ?? null;
  const ids = Array.from(new Set(((albums ?? []) as any[]).map(coverId).filter(Boolean))) as string[];
  const { data: covers } = ids.length ? await (supabase.from("photos") as any).select("id, thumb_path, deleted_at").in("id", ids) : { data: [] };
  const pathById = new Map<string, string>(((covers ?? []) as any[]).filter((c) => !c.deleted_at).map((c) => [c.id, c.thumb_path]));
  const urls = await sign(Array.from(pathById.values()));
  return ((albums ?? []) as any[]).map((a) => {
    const cid = coverId(a);
    const path = cid ? pathById.get(cid) ?? (stats.get(a.id)?.latest ? pathById.get(stats.get(a.id)!.latest!) : undefined) : undefined;
    return { id: a.id, title: a.title, description: a.description ?? null, albumDate: a.album_date ?? null, count: stats.get(a.id)?.count ?? 0, coverUrl: path ? urls.get(path) ?? null : null, coverPhotoId: a.cover_photo_id ?? null };
  });
}

export type PhotoSummary = {
  active: number;
  deleted: number;
  untagged: number;
  bytes: number;
  centreWide: number;
  children: Array<{ childId: string; count: number; latestUrl: string | null }>;
  rooms: Array<{ roomId: string; count: number; latestUrl: string | null }>;
};

export async function getPhotoSummary(): Promise<PhotoSummary | null> {
  if (!(await canManagePhotos())) return null;
  const supabase = createClient();
  const { data, error } = await (supabase as any).rpc("photo_summary");
  if (error || !data) return null;
  const s = data as any;
  const latest = [...(s.children ?? []), ...(s.rooms ?? [])].map((x: any) => x.latest).filter(Boolean);
  const thumbs = latest.length ? ((await (supabase.from("photos") as any).select("id, thumb_path").in("id", Array.from(new Set(latest)))).data ?? []) : [];
  const pathById = new Map<string, string>((thumbs as any[]).map((t) => [t.id, t.thumb_path]));
  const urls = await sign(Array.from(pathById.values()));
  const url = (id: string | null) => (id && pathById.has(id) ? urls.get(pathById.get(id)!) ?? null : null);
  return {
    active: Number(s.active ?? 0),
    deleted: Number(s.deleted ?? 0),
    untagged: Number(s.untagged ?? 0),
    bytes: Number(s.bytes ?? 0),
    centreWide: Number(s.centre_wide ?? 0),
    children: (s.children ?? []).map((c: any) => ({ childId: c.child_id, count: Number(c.count), latestUrl: url(c.latest) })),
    rooms: (s.rooms ?? []).map((r: any) => ({ roomId: r.room_id, count: Number(r.count), latestUrl: url(r.latest) })),
  };
}

export type PhotoDetail = {
  id: string;
  takenAt: string;
  takenOn: string;
  takenAtSource: string;
  width: number | null;
  height: number | null;
  displayUrl: string | null;
  uploadedBy: string;
  uploadedAt: string;
  rooms: string[];
  centreWide: boolean;
  noChildren: boolean;
  children: Array<{ id: string; name: string; roomThen: string | null }>;
  permissions: ChildPermission[];
  albums: Array<{ id: string; title: string }>;
  activity: string | null;
  caption: string | null;
  bytes: number;
  deletedAt: string | null;
  history: Array<{ action: string; at: string; who: string }>;
};

export async function getPhotoDetail(id: string): Promise<PhotoDetail | null> {
  if (!(await canManagePhotos())) return null;
  const supabase = createClient();
  const { data: p } = await (supabase.from("photos") as any).select("*").eq("id", id).maybeSingle();
  if (!p) return null;
  const [{ data: rooms }, { data: kids }, { data: albums }, { data: events }, profiles] = await Promise.all([
    (supabase.from("photo_rooms") as any).select("room_id").eq("photo_id", id),
    (supabase.from("photo_children") as any).select("child_id, room_id_then").eq("photo_id", id),
    (supabase.from("photo_album_items") as any).select("album_id").eq("photo_id", id),
    (supabase.from("photo_events") as any).select("action, at, actor").eq("photo_id", id).order("at", { ascending: false }).limit(12),
    getProfilesMap(),
  ]);
  const childIds = ((kids ?? []) as any[]).map((k) => k.child_id);
  const [{ data: childRows }, { data: perms }] = await Promise.all([
    childIds.length ? supabase.from("children").select("id, full_name, marketing_photo_consent").in("id", childIds) : Promise.resolve({ data: [] as any[] }),
    childIds.length ? (supabase.from("child_photo_permissions") as any).select("child_id, internal_storage").in("child_id", childIds) : Promise.resolve({ data: [] as any[] }),
  ]);
  const albumIds = ((albums ?? []) as any[]).map((a) => a.album_id as string);
  const { data: albumRows } = albumIds.length ? await (supabase.from("photo_albums") as any).select("id, title").in("id", albumIds) : { data: [] };
  const ctx = await getPhotoContext();
  const roomName = new Map((ctx?.rooms ?? []).map((r) => [r.id, r.name]));
  const nameOf = new Map(((childRows ?? []) as any[]).map((c) => [c.id, c.full_name as string]));
  const permOf = new Map(((perms ?? []) as any[]).map((x) => [x.child_id, x.internal_storage as InternalPermission]));
  const consentOf = new Map(((childRows ?? []) as any[]).map((c) => [c.id, c.marketing_photo_consent as boolean | null]));
  const urls = await sign([p.display_path]);
  const children = ((kids ?? []) as any[])
    .map((k) => ({ id: k.child_id as string, name: nameOf.get(k.child_id) ?? "A child", roomThen: k.room_id_then ? roomName.get(k.room_id_then) ?? null : null }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    id: p.id,
    takenAt: p.taken_at,
    takenOn: p.taken_on,
    takenAtSource: p.taken_at_source,
    width: p.width,
    height: p.height,
    displayUrl: urls.get(p.display_path) ?? null,
    uploadedBy: p.uploaded_by ? profiles.get(p.uploaded_by)?.full_name ?? "Former login" : "Unknown",
    uploadedAt: p.uploaded_at,
    rooms: ((rooms ?? []) as any[]).map((r) => r.room_id as string),
    centreWide: Boolean(p.centre_wide),
    noChildren: Boolean(p.no_children),
    children,
    permissions: children.map((c) => ({ childId: c.id, name: c.name, internal: permOf.get(c.id) ?? "unknown", marketing: consentOf.get(c.id) ?? null })),
    albums: ((albumRows ?? []) as any[]).map((a) => ({ id: a.id as string, title: a.title as string })),
    activity: p.activity_title ?? null,
    caption: p.caption ?? null,
    bytes: Number(p.original_bytes ?? 0) + Number(p.display_bytes ?? 0) + Number(p.thumb_bytes ?? 0),
    deletedAt: p.deleted_at ?? null,
    history: ((events ?? []) as any[]).map((e) => ({ action: e.action, at: e.at, who: e.actor ? profiles.get(e.actor)?.full_name ?? "Former login" : "Unknown" })),
  };
}

export { nzDate };
