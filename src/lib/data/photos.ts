import "server-only";
// Photos (0123): reads for the gallery. Admin logins only (can_manage_photos
// in the database, and checked here first): anyone else gets nothing, so no
// photo, link or child's name reaches their browser. Images are only ever
// served as short-lived signed links.
import * as React from "react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, getProfilesMap } from "@/lib/data/profiles";
import { getPhotoAccess } from "@/lib/data/photo-access";
import { shiftRooms } from "@/lib/roster-activity";
import { PHOTO_BUCKET, PHOTO_PAGE_SIZE, SIGNED_URL_SECONDS, CENTRE_WIDE, nzDate, type ChildPermission, type InternalPermission, type PhotoFilters } from "@/lib/photos/rules";
import { IMAGE_PURPOSES, childUses, latestDecisions, type ChildUses } from "@/lib/photos/permissions";
import { mosaicLayout, takeMoments, type MomentRow } from "@/lib/photos/moments";

const perRequest: <F extends (...args: any[]) => any>(fn: F) => F = (React as any).cache ?? ((fn: any) => fn);
const CHILD_PHOTO_BUCKET = process.env.NEXT_PUBLIC_CHILD_PHOTOS_BUCKET || "child-photos";
const STAFF_PHOTO_BUCKET = process.env.NEXT_PUBLIC_STAFF_PHOTOS_BUCKET || "staff-photos";

/** Admin logins, and logins with "Manage all photos" (0125). */
export const canManagePhotos = perRequest(async function canManagePhotos(): Promise<boolean> {
  return (await getPhotoAccess()).manage;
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
  /** Every child tagged, with what their family has agreed to for each use. */
  uses: ChildUses[];
  albums: Array<{ id: string; title: string }>;
  activity: string | null;
  caption: string | null;
  bytes: number;
  deletedAt: string | null;
  history: Array<{ action: string; at: string; who: string }>;
  /** Staff view (stage 3): no editing, permissions, albums or history. */
  limited?: boolean;
  canDownload?: boolean;
  /** Stage 4: where it's been used (null until 0126 is run). Managers only. */
  usage?: Array<import("@/lib/photos/uses").PhotoUsage & { usedByName: string | null; createdByName: string | null }> | null;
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
  const [urls, uses] = await Promise.all([sign([p.display_path]), getChildPhotoPermissions(childIds)]);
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
    uses: children.map((c) => uses.find((u) => u.childId === c.id)).filter((u): u is ChildUses => Boolean(u)),
    albums: ((albumRows ?? []) as any[]).map((a) => ({ id: a.id as string, title: a.title as string })),
    activity: p.activity_title ?? null,
    caption: p.caption ?? null,
    bytes: Number(p.original_bytes ?? 0) + Number(p.display_bytes ?? 0) + Number(p.thumb_bytes ?? 0),
    deletedAt: p.deleted_at ?? null,
    history: ((events ?? []) as any[]).map((e) => ({ action: e.action, at: e.at, who: e.actor ? profiles.get(e.actor)?.full_name ?? "Former login" : "Unknown" })),
    limited: false,
    canDownload: true,
  };
}

/** A photo as staff see it (stage 3): only if the database lets this login
 * see it, and only what they need — when, where, who, and the moment's words. */
export async function getStaffPhotoDetail(id: string): Promise<PhotoDetail | null> {
  const access = await getPhotoAccess();
  if (!access.ready || !(access.view || access.upload)) return null;
  const supabase = createClient();
  const { data: p } = await (supabase.from("photos") as any).select("id, taken_at, taken_on, taken_at_source, width, height, display_path, uploaded_by, uploaded_at, centre_wide, no_children, activity_title, caption, deleted_at, post_id").eq("id", id).maybeSingle();
  if (!p) return null;
  const [{ data: rooms }, { data: kids }, { data: post }] = await Promise.all([
    (supabase.from("photo_rooms") as any).select("room_id").eq("photo_id", id),
    (supabase.from("photo_children") as any).select("child_id, room_id_then").eq("photo_id", id),
    p.post_id ? (supabase.from("photo_posts") as any).select("title, caption, author_name").eq("id", p.post_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const childIds = ((kids ?? []) as any[]).map((k) => k.child_id as string);
  const { data: names } = childIds.length ? await (supabase.from("children_daily") as any).select("id, full_name").in("id", childIds) : { data: [] };
  const nameOf = new Map(((names ?? []) as any[]).map((c) => [c.id, c.full_name as string]));
  const urls = await sign([p.display_path]);
  const po = post as { title?: string | null; caption?: string | null; author_name?: string | null } | null;
  return {
    id: p.id,
    takenAt: p.taken_at,
    takenOn: p.taken_on,
    takenAtSource: p.taken_at_source,
    width: p.width,
    height: p.height,
    displayUrl: urls.get(p.display_path) ?? null,
    uploadedBy: p.uploaded_by === access.profileId ? "You" : po?.author_name ?? "A staff member",
    uploadedAt: p.uploaded_at,
    rooms: ((rooms ?? []) as any[]).map((r) => r.room_id as string),
    centreWide: Boolean(p.centre_wide),
    noChildren: Boolean(p.no_children),
    children: childIds.map((cid) => ({ id: cid, name: nameOf.get(cid) ?? "A child", roomThen: null })).sort((a, b) => a.name.localeCompare(b.name)),
    permissions: [],
    uses: [],
    albums: [],
    activity: po?.title ?? p.activity_title ?? null,
    caption: po?.caption ?? p.caption ?? null,
    bytes: 0,
    deletedAt: p.deleted_at ?? null,
    history: [],
    limited: true,
    canDownload: access.download || p.uploaded_by === access.profileId,
  };
}

// ---------------------------------------------------------------------------
// Stage 2: permissions for each use, Moments on Home, a child's photos
// ---------------------------------------------------------------------------

/** What each child's family has agreed to, for every way a photo might be
 * used, read from the child's own records (never copied). Missing is
 * "not recorded", never approval. */
export async function getChildPhotoPermissions(childIds: string[]): Promise<ChildUses[]> {
  if (!(await canManagePhotos())) return [];
  return loadChildUses(childIds);
}

/** Each child's state for every photo use, from their records. No access
 * check here: callers check first (the records' own rules still apply). */
export async function loadChildUses(childIds: string[], client?: any): Promise<ChildUses[]> {
  const ids = Array.from(new Set(childIds.filter(Boolean))).slice(0, 200);
  if (!ids.length) return [];
  const supabase = client ?? createClient();
  const [{ data: kids }, { data: internal }, { data: events }] = await Promise.all([
    supabase.from("children").select("id, full_name, status, marketing_photo_consent").in("id", ids),
    (supabase.from("child_photo_permissions") as any).select("child_id, internal_storage").in("child_id", ids),
    (supabase.from("child_permission_events") as any).select("child_id, purpose, decision, seq, entered_at").in("child_id", ids).in("purpose", IMAGE_PURPOSES),
  ]);
  const internalOf = new Map(((internal ?? []) as any[]).map((r) => [r.child_id, r.internal_storage]));
  const decisions = latestDecisions((events ?? []) as any[]);
  return ((kids ?? []) as any[])
    .map((k) => ({
      childId: k.id as string,
      name: k.full_name as string,
      left: k.status !== "active",
      uses: childUses({ internal: internalOf.get(k.id) ?? null, marketing: k.marketing_photo_consent ?? null, decisions: decisions.get(k.id) ?? new Map() }),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type MomentPhoto = GridPhoto & { featureUrl: string | null };
export type Moment = {
  key: string;
  uploadedAt: string;
  uploader: { name: string; photoUrl: string | null };
  activity: string | null;
  caption: string | null;
  rooms: string[];
  count: number;
  childCount: number;
  photos: MomentPhoto[];
};
export type MomentsPage = { moments: Moment[]; next: string | null };

/** Recent uploads, a few sessions at a time (newest first). Only photos the
 * signed-in person can see; anyone without photo access gets nothing. */
export async function getMoments(before: string | null = null, limit = 3): Promise<MomentsPage> {
  if (!(await canManagePhotos())) return { moments: [], next: null };
  const supabase = createClient();
  const PAGE = 400;
  let q = (supabase.from("photos") as any)
    .select("id, uploaded_at, uploaded_by, upload_batch, taken_at, taken_on, activity_title, caption, thumb_path, display_path, width, height, centre_wide, deleted_at")
    .is("deleted_at", null)
    .order("uploaded_at", { ascending: false })
    .limit(PAGE);
  if (before && !Number.isNaN(Date.parse(before))) q = q.lt("uploaded_at", before);
  const { data, error } = await q;
  if (error) throw new Error(`Couldn't load recent photos: ${error.message}`);
  const rows = (data ?? []) as Array<MomentRow & { taken_on: string; thumb_path: string; display_path: string; width: number | null; height: number | null; deleted_at: string | null }>;
  const { moments: groups, more } = takeMoments(rows, rows.length === PAGE, limit);
  if (!groups.length) return { moments: [], next: null };
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const ids = groups.flatMap((g) => g.photoIds);
  const uploaderIds = Array.from(new Set(groups.map((g) => g.uploadedBy).filter(Boolean))) as string[];
  const [tags, rooms, centre, profiles] = await Promise.all([
    inChunks(ids, (part) => (supabase.from("photo_children") as any).select("photo_id, child_id").in("photo_id", part)),
    inChunks(ids, (part) => (supabase.from("photo_rooms") as any).select("photo_id, room_id").in("photo_id", part)),
    supabase.from("roster_rooms").select("id, name"),
    uploaderIds.length ? supabase.from("profiles").select("id, full_name, staff_id").in("id", uploaderIds) : Promise.resolve({ data: [] as any[] }),
  ]);
  const profileRows = ((profiles as any).data ?? []) as Array<{ id: string; full_name: string | null; staff_id: string | null }>;
  const staffIds = profileRows.map((r) => r.staff_id).filter(Boolean) as string[];
  const { data: staffRows } = staffIds.length ? await supabase.from("staff").select("id, full_name, photo_storage_path").in("id", staffIds) : { data: [] as any[] };
  const staffById = new Map(((staffRows ?? []) as any[]).map((s) => [s.id, s]));
  const staffPaths = ((staffRows ?? []) as any[]).map((s) => s.photo_storage_path).filter(Boolean) as string[];
  const staffUrls = new Map<string, string>();
  if (staffPaths.length) {
    const { data: signed } = await supabase.storage.from(STAFF_PHOTO_BUCKET).createSignedUrls(staffPaths, SIGNED_URL_SECONDS);
    for (const r of (signed ?? []) as Array<{ path: string | null; signedUrl: string | null }>) if (r.path && r.signedUrl) staffUrls.set(r.path, r.signedUrl);
  }
  const roomName = new Map(((centre.data ?? []) as any[]).map((r) => [r.id, r.name as string]));
  // Larger pictures for the big spaces of each layout; thumbnails for the rest.
  const big: string[] = [];
  const small: string[] = [];
  for (const g of groups) {
    const { layout, shown } = mosaicLayout(g.photoIds.length);
    g.photoIds.slice(0, shown).forEach((id, i) => {
      const r = rowById.get(id)!;
      if (i === 0 || (layout === "two" && i === 1)) big.push(r.display_path);
      else small.push(r.thumb_path);
    });
  }
  const urls = await sign([...big, ...small]);
  const tagRows = tags as Array<{ photo_id: string; child_id: string }>;
  const roomRows = rooms as Array<{ photo_id: string; room_id: string }>;
  const moments: Moment[] = groups.map((g) => {
    const inMoment = new Set(g.photoIds);
    const prof = profileRows.find((p) => p.id === g.uploadedBy);
    const staff = prof?.staff_id ? staffById.get(prof.staff_id) : null;
    const roomIds = Array.from(new Set(roomRows.filter((r) => inMoment.has(r.photo_id)).map((r) => r.room_id)));
    const centreWide = g.photoIds.some((id) => (rowById.get(id) as any)?.centre_wide);
    const { shown } = mosaicLayout(g.photoIds.length);
    return {
      key: g.key,
      uploadedAt: g.uploadedAt,
      uploader: { name: staff?.full_name ?? prof?.full_name ?? (g.uploadedBy ? "Former login" : "Unknown"), photoUrl: staff?.photo_storage_path ? staffUrls.get(staff.photo_storage_path) ?? null : null },
      activity: g.activity,
      caption: g.caption,
      rooms: [...roomIds.map((id) => roomName.get(id) ?? "A room"), ...(centreWide ? ["Centre-wide"] : [])],
      count: g.photoIds.length,
      childCount: new Set(tagRows.filter((t) => inMoment.has(t.photo_id)).map((t) => t.child_id)).size,
      photos: g.photoIds.map((id, i) => {
        const r = rowById.get(id)!;
        const tagged = tagRows.filter((t) => t.photo_id === id).length;
        const featureUrl = i < shown ? urls.get(r.display_path) ?? null : null;
        return { id, taken_at: r.taken_at, taken_on: r.taken_on, thumbUrl: i < shown ? urls.get(r.thumb_path) ?? featureUrl : null, featureUrl, width: r.width, height: r.height, tagged, deletedAt: null, activity: r.activity_title };
      }),
    };
  });
  const last = groups[groups.length - 1];
  return { moments, next: more ? last.oldestUpload : null };
}

async function inChunks(ids: string[], run: (part: string[]) => PromiseLike<{ data: any[] | null }>): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await run(ids.slice(i, i + 150));
    out.push(...(data ?? []));
  }
  return out;
}

export type ChildPhotoFacets = {
  /** False until 0124 is run: months, rooms and albums can't be listed yet. */
  ready: boolean;
  total: number;
  months: Array<{ month: string; count: number }>;
  rooms: Array<{ roomId: string; count: number }>;
  centreWide: number;
  albums: Array<{ albumId: string; count: number }>;
};

/** How many photos a child is tagged in, and the months, rooms and albums they're in. */
export async function getChildPhotoFacets(childId: string): Promise<ChildPhotoFacets | null> {
  if (!(await canManagePhotos())) return null;
  const supabase = createClient();
  const { data, error } = await (supabase as any).rpc("child_photo_facets", { p_child: childId });
  if (error || !data) {
    const summary = await getPhotoSummary();
    if (!summary) return null;
    return { ready: false, total: summary.children.find((c) => c.childId === childId)?.count ?? 0, months: [], rooms: [], centreWide: 0, albums: [] };
  }
  const d = data as any;
  return {
    ready: true,
    total: Number(d.total ?? 0),
    months: ((d.months ?? []) as any[]).map((m) => ({ month: String(m.month), count: Number(m.count) })),
    rooms: ((d.rooms ?? []) as any[]).map((r) => ({ roomId: String(r.room_id), count: Number(r.count) })),
    centreWide: Number(d.centre_wide ?? 0),
    albums: ((d.albums ?? []) as any[]).map((a) => ({ albumId: String(a.album_id), count: Number(a.count) })),
  };
}

/** The child's latest photos and how many there are (for their Overview). */
export async function getRecentChildPhotos(childId: string, limit = 6): Promise<{ total: number; items: GridPhoto[] } | null> {
  if (!(await canManagePhotos())) return null;
  try {
    const [page, facets] = await Promise.all([listPhotos({ view: "all", child: childId, room: null, from: null, to: null, uploader: null, album: null }, null, limit), getChildPhotoFacets(childId)]);
    return { total: facets?.total ?? page.items.length, items: page.items };
  } catch {
    return null;
  }
}

/** Album titles (for filter lists), without loading covers. */
export async function getAlbumTitles(ids: string[]): Promise<Array<{ id: string; title: string }>> {
  if (!ids.length || !(await canManagePhotos())) return [];
  const { data } = await (createClient().from("photo_albums") as any).select("id, title").in("id", ids.slice(0, 200));
  return ((data ?? []) as any[]).map((a) => ({ id: a.id as string, title: a.title as string })).sort((a, b) => a.title.localeCompare(b.title));
}

export { nzDate };
