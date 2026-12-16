"use server";
import { getChildUsage, getPhotoUsage } from "@/lib/data/photo-usage";

// Photos (0123): changes to photos and albums. Admin logins only (the
// database refuses anyone else too). Every change is written to the photo's
// history (photo_events). Nothing here shares a photo outside the centre.
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getPhotoAccess } from "@/lib/data/photo-access";
import { canManagePhotos, getMoments, getPhotoContext, getPhotoDetail, getStaffPhotoDetail, listPhotos, type GridPhoto, type MomentsPage, type PhotoContext, type PhotoCursor, type PhotoDetail } from "@/lib/data/photos";
import { nzLocalToIso } from "@/lib/photos/exif";
import { PHOTO_BUCKET, isDate, isUuid, nzDate, pathsMatch, parseFilters } from "@/lib/photos/rules";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const NOT_ALLOWED = "Photos are for admin logins only.";
const NOT_READY = "Photos need the latest database update (migration 0123) to be run in Supabase first.";

function refresh() {
  revalidatePath("/photos");
  revalidatePath("/photos/upload");
  revalidatePath("/dashboard");
  revalidatePath("/children/[id]", "page");
}

async function me(): Promise<string | null> {
  if (!(await canManagePhotos())) return null;
  return (await getCurrentProfile())?.id ?? null;
}

async function log(rows: Array<{ photo_id?: string | null; album_id?: string | null; action: string; detail?: unknown }>, actor: string) {
  if (!rows.length) return;
  await (createClient().from("photo_events") as any).insert(rows.map((r) => ({ photo_id: r.photo_id ?? null, album_id: r.album_id ?? null, action: r.action, detail: r.detail ?? null, actor })));
}

const ids = (list: unknown, max = 500): string[] => (Array.isArray(list) ? Array.from(new Set(list.filter(isUuid))).slice(0, max) : []);
const text = (s: unknown, n: number) => (typeof s === "string" ? s.replace(/\r\n/g, "\n").trim().slice(0, n) || null : null);

// ---- Uploading ---------------------------------------------------------------------

/** Which of these fingerprints are already stored (so they're not uploaded twice). */
export async function checkPhotoDuplicates(hashes: string[]): Promise<Result<{ existing: Array<{ hash: string; id: string; deleted: boolean }> }>> {
  if (!(await me())) return { ok: false, error: NOT_ALLOWED };
  const list = Array.from(new Set((hashes ?? []).filter((h) => /^[0-9a-f]{64}$/.test(h)))).slice(0, 200);
  if (!list.length) return { ok: true, existing: [] };
  const { data, error } = await (createClient().from("photos") as any).select("id, content_hash, deleted_at").in("content_hash", list);
  if (error) return { ok: false, error: /does not exist|relation/i.test(error.message) ? NOT_READY : "Couldn't check for duplicates." };
  return { ok: true, existing: ((data ?? []) as any[]).map((r) => ({ hash: r.content_hash, id: r.id, deleted: Boolean(r.deleted_at) })) };
}

export type RecordPhotoInput = {
  id: string;
  paths: { original: string; display: string; thumb: string };
  hash: string;
  takenAt: string;
  takenAtSource: "camera" | "file" | "upload" | "manual";
  width: number;
  height: number;
  sourceType: string;
  sourceName: string;
  roomIds: string[];
  centreWide: boolean;
  childIds: string[];
  noChildren: boolean;
  activity: string | null;
  caption: string | null;
  albumId: string | null;
  batch: string | null;
};

/** Records a photo whose three files have been uploaded. Checks the files
 * are really there (and their sizes), then links rooms, children and album. */
export async function recordPhoto(input: RecordPhotoInput): Promise<Result<{ id: string }> | { ok: false; error: string; duplicateOf?: string }> {
  const actor = await me();
  if (!actor) return { ok: false, error: NOT_ALLOWED };
  if (!isUuid(input.id) || !pathsMatch(input.id, input.paths) || !/^[0-9a-f]{64}$/.test(input.hash)) return { ok: false, error: "That upload didn't look right. Try again." };
  const takenAt = Number.isNaN(Date.parse(input.takenAt)) ? new Date().toISOString() : new Date(Math.min(Date.parse(input.takenAt), Date.now() + 86400000)).toISOString();
  const supabase = createClient();
  // The files themselves, and their real sizes.
  const base = input.paths.original.slice(0, input.paths.original.lastIndexOf("/"));
  const { data: files, error: listError } = await supabase.storage.from(PHOTO_BUCKET).list(base);
  const size = (path: string) => {
    const f = ((files ?? []) as any[]).find((x) => `${base}/${x.name}` === path);
    return f ? Number(f.metadata?.size ?? 0) : null;
  };
  const sizes = { original: size(input.paths.original), display: size(input.paths.display), thumb: size(input.paths.thumb) };
  if (listError || sizes.original === null || sizes.display === null || sizes.thumb === null) return { ok: false, error: "The photo's files didn't all arrive. Press Retry." };
  const { error } = await (supabase.from("photos") as any).insert({
    id: input.id,
    original_path: input.paths.original,
    display_path: input.paths.display,
    thumb_path: input.paths.thumb,
    width: Number.isFinite(input.width) && input.width > 0 ? Math.round(input.width) : null,
    height: Number.isFinite(input.height) && input.height > 0 ? Math.round(input.height) : null,
    original_bytes: sizes.original,
    display_bytes: sizes.display,
    thumb_bytes: sizes.thumb,
    source_type: text(input.sourceType, 60),
    source_name: text(input.sourceName, 255),
    content_hash: input.hash,
    taken_at: takenAt,
    taken_on: nzDate(takenAt),
    taken_at_source: ["camera", "file", "upload", "manual"].includes(input.takenAtSource) ? input.takenAtSource : "upload",
    centre_wide: Boolean(input.centreWide),
    no_children: Boolean(input.noChildren) && !ids(input.childIds).length,
    activity_title: text(input.activity, 120),
    caption: text(input.caption, 2000),
    upload_batch: isUuid(input.batch) ? input.batch : null,
    uploaded_by: actor,
    updated_by: actor,
  });
  if (error) {
    if (/content_hash|duplicate key/i.test(error.message)) {
      const { data: dup } = await (supabase.from("photos") as any).select("id").eq("content_hash", input.hash).maybeSingle();
      // The files just uploaded aren't needed.
      await supabase.storage.from(PHOTO_BUCKET).remove([input.paths.original, input.paths.display, input.paths.thumb]);
      return { ok: false, error: "This photo is already in the gallery.", duplicateOf: dup?.id };
    }
    return { ok: false, error: /does not exist|relation/i.test(error.message) ? NOT_READY : "The photo couldn't be saved. Press Retry." };
  }
  await setRooms(input.id, ids(input.roomIds, 20));
  await tagChildren([input.id], ids(input.childIds, 100), actor);
  if (isUuid(input.albumId)) await (supabase.from("photo_album_items") as any).insert({ album_id: input.albumId, photo_id: input.id, added_by: actor });
  await log([{ photo_id: input.id, action: "upload", detail: { children: ids(input.childIds).length, album: input.albumId ?? null } }], actor);
  refresh();
  return { ok: true, id: input.id };
}

async function setRooms(photoId: string, roomIds: string[]) {
  const supabase = createClient();
  await (supabase.from("photo_rooms") as any).delete().eq("photo_id", photoId);
  if (roomIds.length) await (supabase.from("photo_rooms") as any).insert(roomIds.map((room_id) => ({ photo_id: photoId, room_id })));
}

/** Tags children on photos, keeping each child's room at the time. */
async function tagChildren(photoIds: string[], childIds: string[], actor: string): Promise<number> {
  if (!photoIds.length || !childIds.length) return 0;
  const supabase = createClient();
  const [{ data: kids }, { data: existing }] = await Promise.all([
    supabase.from("children").select("id, room_id").in("id", childIds),
    (supabase.from("photo_children") as any).select("photo_id, child_id").in("photo_id", photoIds),
  ]);
  const roomOf = new Map(((kids ?? []) as any[]).map((k) => [k.id, k.room_id ?? null]));
  const have = new Set(((existing ?? []) as any[]).map((r) => `${r.photo_id}|${r.child_id}`));
  const rows = photoIds.flatMap((p) => childIds.filter((c) => roomOf.has(c) && !have.has(`${p}|${c}`)).map((c) => ({ photo_id: p, child_id: c, room_id_then: roomOf.get(c), tagged_by: actor })));
  if (!rows.length) return 0;
  const { error } = await (supabase.from("photo_children") as any).insert(rows);
  if (error) return 0;
  await (supabase.from("photos") as any).update({ no_children: false, updated_at: new Date().toISOString(), updated_by: actor }).in("id", photoIds);
  await log(rows.map((r) => ({ photo_id: r.photo_id, action: "tag", detail: { child_id: r.child_id } })), actor);
  return rows.length;
}

// ---- Browsing ----------------------------------------------------------------------

export async function loadPhotoPage(search: Record<string, string>, cursor: PhotoCursor): Promise<Result<{ items: GridPhoto[]; next: PhotoCursor }>> {
  if (!(await me())) return { ok: false, error: NOT_ALLOWED };
  const r = await listPhotos(parseFilters(search ?? {}), cursor && isUuid(cursor.id) && !Number.isNaN(Date.parse(cursor.takenAt)) ? cursor : null);
  return { ok: true, ...r };
}

export async function getPhotoForViewer(id: string): Promise<Result<{ photo: PhotoDetail }>> {
  if (!isUuid(id)) return { ok: false, error: "Photo not found." };
  // Managers get everything; staff (stage 3) only photos they can see, with less detail.
  const manager = await me();
  const photo = manager ? await getPhotoDetail(id) : await getStaffPhotoDetail(id);
  // Stage 4: where it's been used (managers only).
  if (photo && manager) photo.usage = await getPhotoUsage(id);
  return photo ? { ok: true, photo } : { ok: false, error: "Photo not found. It may have been deleted, or it isn't one you can see." };
}

/** A short-lived link to download the full-size photo (recorded in its history). */
export async function downloadPhoto(id: string): Promise<Result<{ url: string }>> {
  // Managers, or staff with "Download photos" (the database checks the file too).
  const access = await getPhotoAccess();
  const actor = (await me()) ?? (access.view && access.profileId ? access.profileId : null);
  if (!actor) return { ok: false, error: NOT_ALLOWED };
  const { data: p } = await (createClient().from("photos") as any).select("id, original_path, taken_on").eq("id", isUuid(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!p) return { ok: false, error: "Photo not found." };
  const { data, error } = await createClient().storage.from(PHOTO_BUCKET).createSignedUrl(p.original_path, 120, { download: `beach-kids-${p.taken_on}-${String(p.id).slice(0, 8)}.jpg` });
  if (error || !data?.signedUrl) return { ok: false, error: "Couldn't make a download link. Try again." };
  await log([{ photo_id: p.id, action: "download" }], actor);
  return { ok: true, url: data.signedUrl };
}

/** Short-lived download links for several photos at once (each recorded in
 * its history). Up to 50 at a time. */
export async function downloadPhotos(photoIds: string[]): Promise<Result<{ files: Array<{ id: string; url: string; name: string }> }>> {
  const actor = await me();
  if (!actor) return { ok: false, error: NOT_ALLOWED };
  const list = ids(photoIds, 50);
  if (!list.length) return { ok: false, error: "Choose some photos first." };
  const { data } = await (createClient().from("photos") as any).select("id, original_path, taken_on, deleted_at").in("id", list);
  const rows = ((data ?? []) as any[]).filter((p) => !p.deleted_at);
  const files: Array<{ id: string; url: string; name: string }> = [];
  for (const p of rows) {
    const name = `beach-kids-${p.taken_on}-${String(p.id).slice(0, 8)}.jpg`;
    const { data: link } = await createClient().storage.from(PHOTO_BUCKET).createSignedUrl(p.original_path, 120, { download: name });
    if (link?.signedUrl) files.push({ id: p.id, url: link.signedUrl, name });
  }
  if (!files.length) return { ok: false, error: "Couldn't make download links. Try again." };
  await log(files.map((f) => ({ photo_id: f.id, action: "download" })), actor);
  return { ok: true, files };
}

// ---- Stage 2: Home and children's profiles ---------------------------------------------

/** More moments for Home (older than `before`). */
export async function loadMoments(before: string | null): Promise<Result<MomentsPage>> {
  if (!(await me())) return { ok: false, error: NOT_ALLOWED };
  try {
    return { ok: true, ...(await getMoments(before && !Number.isNaN(Date.parse(before)) ? before : null, 3)) };
  } catch {
    return { ok: false, error: "Couldn't load more photos. Try again." };
  }
}

/** Rooms, children and albums for the viewer, loaded when a photo is first opened. */
export async function loadPhotoContext(): Promise<Result<{ ctx: PhotoContext }>> {
  if (!(await me())) {
    // Staff (stage 3): just room names for the viewer; no children list, albums or uploaders.
    const a = await getPhotoAccess();
    if (!a.view && !a.upload) return { ok: false, error: NOT_ALLOWED };
    const { data: rooms } = await createClient().from("roster_rooms").select("id, name, color, sort_order").order("sort_order");
    const prof = await getCurrentProfile();
    return { ok: true, ctx: { rooms: ((rooms ?? []) as any[]).map((r) => ({ id: r.id, name: r.name, color: r.color ?? null })), children: [], uploaders: [], albums: [], me: { id: prof?.id ?? "", name: prof?.full_name ?? "You" } } };
  }
  const ctx = await getPhotoContext();
  return ctx ? { ok: true, ctx } : { ok: false, error: NOT_READY };
}

/** A child's Photos tab: the first page (with the tab's filters) and the context, loaded when the tab opens. */
export async function loadChildPhotoTab(childId: string, search: Record<string, string>): Promise<Result<{ initial: { items: GridPhoto[]; next: PhotoCursor }; ctx: PhotoContext; usage: Awaited<ReturnType<typeof getChildUsage>> }>> {
  if (!(await me())) return { ok: false, error: NOT_ALLOWED };
  if (!isUuid(childId)) return { ok: false, error: "Child not found." };
  const ctx = await getPhotoContext();
  if (!ctx) return { ok: false, error: NOT_READY };
  if (!ctx.children.some((c) => c.id === childId)) return { ok: false, error: "Child not found." };
  const f = { ...parseFilters(search ?? {}), view: "all" as const, child: childId, uploader: null };
  try {
    const [initial, usage] = await Promise.all([listPhotos(f), getChildUsage(childId)]);
    return { ok: true, initial, ctx, usage };
  } catch {
    return { ok: false, error: NOT_READY };
  }
}

// ---- Editing -------------------------------------------------------------------------

export type PhotoEdit = {
  activity?: string | null;
  caption?: string | null;
  takenOn?: string;
  roomIds?: string[];
  centreWide?: boolean;
  childIds?: string[];
  noChildren?: boolean;
};

export async function updatePhoto(id: string, edit: PhotoEdit): Promise<Result> {
  const actor = await me();
  if (!actor) return { ok: false, error: NOT_ALLOWED };
  if (!isUuid(id)) return { ok: false, error: "Photo not found." };
  const supabase = createClient();
  const { data: p } = await (supabase.from("photos") as any).select("id, taken_at, taken_on").eq("id", id).maybeSingle();
  if (!p) return { ok: false, error: "Photo not found." };
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString(), updated_by: actor };
  const changed: string[] = [];
  if ("activity" in edit) { patch.activity_title = text(edit.activity, 120); changed.push("activity"); }
  if ("caption" in edit) { patch.caption = text(edit.caption, 2000); changed.push("caption"); }
  if ("centreWide" in edit) { patch.centre_wide = Boolean(edit.centreWide); changed.push("centre_wide"); }
  if (edit.takenOn !== undefined && edit.takenOn !== p.taken_on) {
    if (!isDate(edit.takenOn) || edit.takenOn > nzDate(new Date(Date.now() + 86400000).toISOString())) return { ok: false, error: "Choose a real date, not in the future." };
    // Keep the time of day (New Zealand time); move the date.
    const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Pacific/Auckland", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date(p.taken_at));
    patch.taken_at = nzLocalToIso(`${edit.takenOn}T${time}`);
    patch.taken_on = edit.takenOn;
    patch.taken_at_source = "manual";
    changed.push("date");
  }
  if (edit.childIds !== undefined) {
    const want = ids(edit.childIds, 100);
    const { data: have } = await (supabase.from("photo_children") as any).select("child_id").eq("photo_id", id);
    const haveIds = ((have ?? []) as any[]).map((r) => r.child_id as string);
    const remove = haveIds.filter((c) => !want.includes(c));
    if (remove.length) {
      await (supabase.from("photo_children") as any).delete().eq("photo_id", id).in("child_id", remove);
      await log(remove.map((c) => ({ photo_id: id, action: "untag", detail: { child_id: c } })), actor);
    }
    await tagChildren([id], want.filter((c) => !haveIds.includes(c)), actor);
    if (want.length) patch.no_children = false;
  }
  if ("noChildren" in edit && edit.noChildren) {
    const { data: have } = await (supabase.from("photo_children") as any).select("child_id").eq("photo_id", id);
    if (((have ?? []) as any[]).length) return { ok: false, error: "Remove the tagged children first, or leave 'No children in this photo' unticked." };
    patch.no_children = true;
    changed.push("no_children");
  } else if ("noChildren" in edit) patch.no_children = false;
  const { error } = await (supabase.from("photos") as any).update(patch).eq("id", id);
  if (error) return { ok: false, error: "Couldn't save that change." };
  if (edit.roomIds !== undefined) { await setRooms(id, ids(edit.roomIds, 20)); changed.push("rooms"); }
  if (changed.length) await log([{ photo_id: id, action: "edit", detail: { changed } }], actor);
  refresh();
  return { ok: true };
}

export type BulkEdit = { addChildIds?: string[]; removeChildIds?: string[]; addRoomIds?: string[]; centreWide?: boolean; noChildren?: boolean; activity?: string | null };

/** The same change on several photos at once (selected in the gallery). */
export async function bulkUpdatePhotos(photoIds: string[], edit: BulkEdit): Promise<Result<{ count: number }>> {
  const actor = await me();
  if (!actor) return { ok: false, error: NOT_ALLOWED };
  const list = ids(photoIds);
  if (!list.length) return { ok: false, error: "Select some photos first." };
  const supabase = createClient();
  const add = ids(edit.addChildIds, 100);
  if (add.length) await tagChildren(list, add, actor);
  const remove = ids(edit.removeChildIds, 100);
  if (remove.length) {
    await (supabase.from("photo_children") as any).delete().in("photo_id", list).in("child_id", remove);
    await log(list.flatMap((p) => remove.map((c) => ({ photo_id: p, action: "untag", detail: { child_id: c } }))), actor);
  }
  const rooms = ids(edit.addRoomIds, 20);
  if (rooms.length) {
    const { data: have } = await (supabase.from("photo_rooms") as any).select("photo_id, room_id").in("photo_id", list);
    const hs = new Set(((have ?? []) as any[]).map((r) => `${r.photo_id}|${r.room_id}`));
    const rows = list.flatMap((p) => rooms.filter((r) => !hs.has(`${p}|${r}`)).map((room_id) => ({ photo_id: p, room_id })));
    if (rows.length) await (supabase.from("photo_rooms") as any).insert(rows);
  }
  const patch: Record<string, unknown> = {};
  if (edit.centreWide !== undefined) patch.centre_wide = Boolean(edit.centreWide);
  if (edit.activity !== undefined) patch.activity_title = text(edit.activity, 120);
  if (edit.noChildren) {
    const { data: tagged } = await (supabase.from("photo_children") as any).select("photo_id").in("photo_id", list);
    const taggedIds = new Set(((tagged ?? []) as any[]).map((r) => r.photo_id));
    const untagged = list.filter((p) => !taggedIds.has(p));
    if (untagged.length) await (supabase.from("photos") as any).update({ no_children: true, updated_at: new Date().toISOString(), updated_by: actor }).in("id", untagged);
  }
  if (Object.keys(patch).length) await (supabase.from("photos") as any).update({ ...patch, updated_at: new Date().toISOString(), updated_by: actor }).in("id", list);
  if (rooms.length || Object.keys(patch).length || edit.noChildren) await log(list.map((p) => ({ photo_id: p, action: "edit", detail: { bulk: true, rooms: rooms.length || undefined, ...(edit.noChildren ? { no_children: true } : {}), ...patch } })), actor);
  refresh();
  return { ok: true, count: list.length };
}

// ---- Archive, restore and delete -----------------------------------------------------

export async function archivePhotos(photoIds: string[]): Promise<Result<{ count: number }>> {
  const actor = await me();
  if (!actor) return { ok: false, error: NOT_ALLOWED };
  const list = ids(photoIds);
  if (!list.length) return { ok: false, error: "Select some photos first." };
  const { error } = await (createClient().from("photos") as any).update({ deleted_at: new Date().toISOString(), deleted_by: actor }).in("id", list).is("deleted_at", null);
  if (error) return { ok: false, error: "Couldn't move those photos to Recently deleted." };
  await log(list.map((p) => ({ photo_id: p, action: "archive" })), actor);
  refresh();
  return { ok: true, count: list.length };
}

export async function restorePhotos(photoIds: string[]): Promise<Result<{ count: number }>> {
  const actor = await me();
  if (!actor) return { ok: false, error: NOT_ALLOWED };
  const list = ids(photoIds);
  const { error } = await (createClient().from("photos") as any).update({ deleted_at: null, deleted_by: null, updated_at: new Date().toISOString(), updated_by: actor }).in("id", list);
  if (error) return { ok: false, error: "Couldn't restore those photos." };
  await log(list.map((p) => ({ photo_id: p, action: "restore" })), actor);
  refresh();
  return { ok: true, count: list.length };
}

/** Deletes photos for good: only ones already in Recently deleted, and only
 * after you confirm. Their files are removed; their history is kept. */
export async function deletePhotosForever(photoIds: string[], confirm: string): Promise<Result<{ count: number }>> {
  const actor = await me();
  if (!actor) return { ok: false, error: NOT_ALLOWED };
  if (confirm !== "DELETE") return { ok: false, error: "Type DELETE to confirm." };
  const list = ids(photoIds, 200);
  const supabase = createClient();
  const { data: rows } = await (supabase.from("photos") as any).select("id, original_path, display_path, thumb_path, deleted_at").in("id", list);
  const archived = ((rows ?? []) as any[]).filter((r) => r.deleted_at);
  if (!archived.length) return { ok: false, error: "Only photos in Recently deleted can be deleted for good." };
  const { error: removeError } = await supabase.storage.from(PHOTO_BUCKET).remove(archived.flatMap((r) => [r.original_path, r.display_path, r.thumb_path]));
  if (removeError) return { ok: false, error: "The files couldn't be removed, so nothing was deleted. Try again." };
  await (supabase.from("photos") as any).delete().in("id", archived.map((r) => r.id));
  await log(archived.map((r) => ({ photo_id: r.id, action: "delete", detail: { archived_at: r.deleted_at } })), actor);
  refresh();
  return { ok: true, count: archived.length };
}

// ---- Albums --------------------------------------------------------------------------

export type AlbumInput = { title: string; description?: string | null; albumDate?: string | null; coverPhotoId?: string | null };

export async function saveAlbum(id: string | null, input: AlbumInput): Promise<Result<{ id: string }>> {
  const actor = await me();
  if (!actor) return { ok: false, error: NOT_ALLOWED };
  const title = text(input.title, 120);
  if (!title) return { ok: false, error: "Give the album a title." };
  const row = { title, description: text(input.description, 1000), album_date: isDate(input.albumDate) ? input.albumDate : null, ...(input.coverPhotoId !== undefined ? { cover_photo_id: isUuid(input.coverPhotoId) ? input.coverPhotoId : null } : {}), updated_at: new Date().toISOString() };
  const supabase = createClient();
  if (id) {
    if (!isUuid(id)) return { ok: false, error: "Album not found." };
    const { error } = await (supabase.from("photo_albums") as any).update(row).eq("id", id);
    if (error) return { ok: false, error: "Couldn't save the album." };
    await log([{ album_id: id, action: "album_edit" }], actor);
    refresh();
    revalidatePath(`/photos/albums/${id}`);
    return { ok: true, id };
  }
  const { data, error } = await (supabase.from("photo_albums") as any).insert({ ...row, created_by: actor }).select("id").single();
  if (error || !data) return { ok: false, error: /does not exist|relation/i.test(error?.message ?? "") ? NOT_READY : "Couldn't create the album." };
  await log([{ album_id: data.id, action: "album_create" }], actor);
  refresh();
  return { ok: true, id: data.id };
}

/** Deletes an album. The photos in it stay in the gallery. */
export async function deleteAlbum(id: string): Promise<Result> {
  const actor = await me();
  if (!actor) return { ok: false, error: NOT_ALLOWED };
  if (!isUuid(id)) return { ok: false, error: "Album not found." };
  const { error } = await (createClient().from("photo_albums") as any).delete().eq("id", id);
  if (error) return { ok: false, error: "Couldn't delete the album." };
  await log([{ album_id: id, action: "album_delete" }], actor);
  refresh();
  return { ok: true };
}

export async function addToAlbum(albumId: string, photoIds: string[]): Promise<Result<{ added: number }>> {
  const actor = await me();
  if (!actor) return { ok: false, error: NOT_ALLOWED };
  const list = ids(photoIds);
  if (!isUuid(albumId) || !list.length) return { ok: false, error: "Choose an album and some photos." };
  const supabase = createClient();
  const { data: have } = await (supabase.from("photo_album_items") as any).select("photo_id").eq("album_id", albumId).in("photo_id", list);
  const hs = new Set(((have ?? []) as any[]).map((r) => r.photo_id));
  const rows = list.filter((p) => !hs.has(p)).map((photo_id) => ({ album_id: albumId, photo_id, added_by: actor }));
  if (rows.length) {
    const { error } = await (supabase.from("photo_album_items") as any).insert(rows);
    if (error) return { ok: false, error: "Couldn't add those photos." };
    await log(rows.map((r) => ({ photo_id: r.photo_id, album_id: albumId, action: "album_add" })), actor);
  }
  refresh();
  revalidatePath(`/photos/albums/${albumId}`);
  return { ok: true, added: rows.length };
}

export async function removeFromAlbum(albumId: string, photoIds: string[]): Promise<Result<{ removed: number }>> {
  const actor = await me();
  if (!actor) return { ok: false, error: NOT_ALLOWED };
  const list = ids(photoIds);
  if (!isUuid(albumId) || !list.length) return { ok: false, error: "Choose some photos." };
  await (createClient().from("photo_album_items") as any).delete().eq("album_id", albumId).in("photo_id", list);
  await log(list.map((p) => ({ photo_id: p, album_id: albumId, action: "album_remove" })), actor);
  refresh();
  revalidatePath(`/photos/albums/${albumId}`);
  return { ok: true, removed: list.length };
}

export async function setAlbumCover(albumId: string, photoId: string): Promise<Result> {
  const actor = await me();
  if (!actor) return { ok: false, error: NOT_ALLOWED };
  if (!isUuid(albumId) || !isUuid(photoId)) return { ok: false, error: "Choose one photo." };
  const { error } = await (createClient().from("photo_albums") as any).update({ cover_photo_id: photoId, updated_at: new Date().toISOString() }).eq("id", albumId);
  if (error) return { ok: false, error: "Couldn't set the cover." };
  await log([{ album_id: albumId, photo_id: photoId, action: "album_edit", detail: { cover: true } }], actor);
  refresh();
  revalidatePath(`/photos/albums/${albumId}`);
  return { ok: true };
}
