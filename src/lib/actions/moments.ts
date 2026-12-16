"use server";

// Photos (stage 3): Moments — staff share several photos as one post. A
// moment starts as the author's private draft (photos upload straight into
// it, so nothing is lost if they leave), then is shared: published straight
// away with "Publish moments", or sent to a manager to review. The database
// (0125) checks every step; these actions give clear messages first.
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getPhotoAccess } from "@/lib/data/photo-access";
import { getFeed, getMyMoments, type FeedPage, type FeedPost } from "@/lib/data/moments";
import { roomAllowed, shareTarget } from "@/lib/photos/access";
import { PHOTO_BUCKET, isUuid, nzDate, pathsMatch } from "@/lib/photos/rules";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const NOT_READY = "Moments need the latest database update (migration 0125) to be run in Supabase first.";
const text = (s: unknown, n: number) => (typeof s === "string" ? s.replace(/\r\n/g, "\n").trim().slice(0, n) || null : null);
const ids = (list: unknown, max = 100): string[] => (Array.isArray(list) ? Array.from(new Set(list.filter(isUuid))).slice(0, max) : []);
const friendly = (m: string) => {
  const reason = /not_allowed: ([^"]+)/.exec(m)?.[1];
  if (reason) return reason.charAt(0).toUpperCase() + reason.slice(1) + ".";
  if (/row-level security/i.test(m)) return "Your login can't do that. Ask a manager to check your photo access.";
  if (/does not exist|relation|column/i.test(m)) return NOT_READY;
  return "That didn't save. Try again.";
};

function refresh() {
  revalidatePath("/photos");
  revalidatePath("/my/moments");
  revalidatePath("/my");
  revalidatePath("/dashboard");
}

async function log(rows: Array<{ photo_id?: string | null; action: string; detail?: unknown }>, actor: string) {
  if (!rows.length) return;
  await (createClient().from("photo_events") as any).insert(rows.map((r) => ({ photo_id: r.photo_id ?? null, album_id: null, action: r.action, detail: r.detail ?? null, actor })));
}

async function loadPost(id: string) {
  const { data } = await (createClient().from("photo_posts") as any).select("id, status, created_by, room_id, title, activity_id").eq("id", isUuid(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  return data as { id: string; status: string; created_by: string | null; room_id: string | null; title: string | null; activity_id: string | null } | null;
}

/** Children's rooms, as this login may read them (for the room kept on each tag). */
async function childRooms(childIds: string[], manage: boolean): Promise<Map<string, string | null>> {
  if (!childIds.length) return new Map();
  const supabase = createClient();
  const { data } = manage ? await supabase.from("children").select("id, room_id").in("id", childIds) : await (supabase.from("children_daily") as any).select("id, room_id").in("id", childIds);
  return new Map(((data ?? []) as any[]).map((c) => [c.id as string, (c.room_id ?? null) as string | null]));
}

/** Starts a new moment as the signed-in person's private draft. */
export async function startMoment(roomId: string | null): Promise<Result<{ id: string }>> {
  const a = await getPhotoAccess();
  if (!a.ready) return { ok: false, error: NOT_READY };
  if (!a.upload || !a.profileId) return { ok: false, error: "Your login can't upload photos. Ask a manager to switch it on in Photos → Settings." };
  const room = isUuid(roomId) ? roomId : null;
  if (!roomAllowed(a, room)) return { ok: false, error: "That room isn't one of yours." };
  const { data, error } = await (createClient().from("photo_posts") as any).insert({ room_id: room, created_by: a.profileId, status: "draft" }).select("id").single();
  if (error || !data) return { ok: false, error: friendly(error?.message ?? "") };
  return { ok: true, id: data.id as string };
}

export type MomentPhotoInput = {
  id: string;
  paths: { original: string; display: string; thumb: string };
  hash: string;
  takenAt: string;
  takenAtSource: "camera" | "file" | "upload" | "manual";
  width: number;
  height: number;
  sourceType: string;
  sourceName: string;
  childIds: string[];
};

/** Records a photo (its files already uploaded) in a moment. */
export async function addMomentPhoto(postId: string, input: MomentPhotoInput): Promise<Result<{ id: string }> | { ok: false; error: string; duplicate?: boolean }> {
  const a = await getPhotoAccess();
  if (!a.upload || !a.profileId) return { ok: false, error: "Your login can't upload photos." };
  const post = await loadPost(postId);
  if (!post || (post.created_by !== a.profileId && !a.manage)) return { ok: false, error: "That moment couldn't be found." };
  if (post.status === "archived") return { ok: false, error: "That moment has been archived." };
  if (!isUuid(input.id) || !pathsMatch(input.id, input.paths) || !/^[0-9a-f]{64}$/.test(input.hash)) return { ok: false, error: "That upload didn't look right. Try again." };
  const supabase = createClient();
  const base = input.paths.original.slice(0, input.paths.original.lastIndexOf("/"));
  const { data: files } = await supabase.storage.from(PHOTO_BUCKET).list(base);
  const size = (path: string) => {
    const f = ((files ?? []) as any[]).find((x) => `${base}/${x.name}` === path);
    return f ? Number(f.metadata?.size ?? 0) : null;
  };
  const sizes = { original: size(input.paths.original), display: size(input.paths.display), thumb: size(input.paths.thumb) };
  if (sizes.original === null || sizes.display === null || sizes.thumb === null) return { ok: false, error: "The photo's files didn't all arrive. Tap Retry." };
  const takenAt = Number.isNaN(Date.parse(input.takenAt)) ? new Date().toISOString() : new Date(Math.min(Date.parse(input.takenAt), Date.now() + 86400000)).toISOString();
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
    centre_wide: post.room_id === null,
    activity_title: text(post.title, 120),
    post_id: post.id,
    upload_batch: post.id,
    uploaded_by: a.profileId,
    updated_by: a.profileId,
  });
  if (error) {
    if (/content_hash|duplicate key/i.test(error.message)) {
      await supabase.storage.from(PHOTO_BUCKET).remove([input.paths.original, input.paths.display, input.paths.thumb]);
      return { ok: false, error: "This photo is already stored, so it wasn't added again.", duplicate: true };
    }
    return { ok: false, error: friendly(error.message) };
  }
  if (post.room_id) await (supabase.from("photo_rooms") as any).insert({ photo_id: input.id, room_id: post.room_id });
  const kids = a.tag ? ids(input.childIds) : [];
  if (kids.length) {
    const rooms = await childRooms(kids, a.manage);
    const rows = kids.filter((c) => rooms.has(c)).map((c) => ({ photo_id: input.id, child_id: c, room_id_then: rooms.get(c), tagged_by: a.profileId }));
    if (rows.length) await (supabase.from("photo_children") as any).insert(rows);
  }
  await log([{ photo_id: input.id, action: "upload", detail: { moment: post.id } }], a.profileId);
  return { ok: true, id: input.id };
}

export type SaveMomentInput = {
  postId: string;
  title: string;
  caption: string;
  roomId: string | null;
  activityId: string | null;
  photos: Array<{ id: string; childIds: string[] }>;
  /** draft: keep it private. share: publish (or send for review). save: keep its current state. */
  action: "draft" | "share" | "save";
};

/** Saves a moment: its words, room, activity and who's in each photo; then keeps it as a draft, shares it, or leaves it as it was. */
export async function saveMoment(input: SaveMomentInput): Promise<Result<{ status: string }>> {
  const a = await getPhotoAccess();
  if (!a.ready) return { ok: false, error: NOT_READY };
  if (!a.profileId || !(a.upload || a.manage)) return { ok: false, error: "Your login can't share moments." };
  const post = await loadPost(input.postId);
  if (!post || (post.created_by !== a.profileId && !a.manage)) return { ok: false, error: "That moment couldn't be found." };
  if (post.status === "archived" && !a.manage) return { ok: false, error: "That moment has been archived." };
  const room = isUuid(input.roomId) ? input.roomId : null;
  if (!roomAllowed(a, room)) return { ok: false, error: "That room isn't one of yours." };
  const supabase = createClient();
  const { data: photoRows } = await (supabase.from("photos") as any).select("id").eq("post_id", post.id).is("deleted_at", null);
  const inPost = new Set(((photoRows ?? []) as any[]).map((p) => p.id as string));
  if (input.action === "share" && inPost.size === 0) return { ok: false, error: "Add at least one photo first." };
  const wanted = (input.photos ?? []).filter((p) => inPost.has(p.id));
  const anyTags = wanted.some((p) => ids(p.childIds).length);
  if (anyTags && !a.tag) return { ok: false, error: "Your login can't tag children. Ask a manager to switch it on." };

  const status = input.action === "share" ? (post.status === "published" ? "published" : shareTarget(a)) : input.action === "draft" ? (post.status === "published" && a.manage ? "published" : "draft") : post.status;
  const { data: acts } = isUuid(input.activityId) ? await (supabase.from("photo_activities") as any).select("id, name").eq("id", input.activityId).maybeSingle() : { data: null };
  const title = text(input.title, 200);
  const { error } = await (supabase.from("photo_posts") as any)
    .update({ title, caption: text(input.caption, 4000), room_id: room, activity_id: acts?.id ?? null, status })
    .eq("id", post.id);
  if (error) return { ok: false, error: friendly(error.message) };

  // Each photo: the moment's room, and who's in it (keeping the room each child was in).
  const list = Array.from(inPost);
  await (supabase.from("photos") as any).update({ activity_title: title ?? acts?.name ?? null, centre_wide: room === null, updated_at: new Date().toISOString(), updated_by: a.profileId }).in("id", list);
  await (supabase.from("photo_rooms") as any).delete().in("photo_id", list);
  if (room) await (supabase.from("photo_rooms") as any).insert(list.map((photo_id) => ({ photo_id, room_id: room })));
  if (a.tag) {
    const { data: tagRows } = await (supabase.from("photo_children") as any).select("photo_id, child_id").in("photo_id", list);
    const have = new Set(((tagRows ?? []) as any[]).map((t) => `${t.photo_id}|${t.child_id}`));
    const want = new Set(wanted.flatMap((p) => ids(p.childIds).map((c) => `${p.id}|${c}`)));
    const removeKeys = Array.from(have).filter((k) => !want.has(k) && wanted.some((p) => k.startsWith(`${p.id}|`)));
    for (const k of removeKeys) {
      const [photo_id, child_id] = k.split("|");
      await (supabase.from("photo_children") as any).delete().eq("photo_id", photo_id).eq("child_id", child_id);
    }
    const add = Array.from(want).filter((k) => !have.has(k));
    if (add.length) {
      const rooms = await childRooms(Array.from(new Set(add.map((k) => k.split("|")[1]))), a.manage);
      const rows = add.map((k) => k.split("|")).filter(([, c]) => rooms.has(c)).map(([photo_id, child_id]) => ({ photo_id, child_id, room_id_then: rooms.get(child_id), tagged_by: a.profileId }));
      if (rows.length) {
        const { error: tagError } = await (supabase.from("photo_children") as any).insert(rows);
        if (tagError) return { ok: false, error: "Some children couldn't be tagged: they need to be in one of your rooms." };
      }
    }
    if (removeKeys.length || add.length) await log([...add.map((k) => ({ photo_id: k.split("|")[0], action: "tag" })), ...removeKeys.map((k) => ({ photo_id: k.split("|")[0], action: "untag" }))], a.profileId);
  }
  refresh();
  return { ok: true, status };
}

/** Takes a photo out of a moment that hasn't been shared yet (or any, for managers). */
export async function removeMomentPhoto(postId: string, photoId: string): Promise<Result> {
  const a = await getPhotoAccess();
  const post = await loadPost(postId);
  if (!post || !a.profileId || (post.created_by !== a.profileId && !a.manage)) return { ok: false, error: "That moment couldn't be found." };
  if (post.status !== "draft" && !a.manage && !a.delete) return { ok: false, error: "Removing photos from a shared moment isn't switched on for your login." };
  const { error } = await (createClient().from("photos") as any).update({ deleted_at: new Date().toISOString(), deleted_by: a.profileId }).eq("id", isUuid(photoId) ? photoId : "").eq("post_id", post.id);
  if (error) return { ok: false, error: friendly(error.message) };
  await log([{ photo_id: photoId, action: "archive", detail: { moment: post.id } }], a.profileId);
  refresh();
  return { ok: true };
}

/** Throws away a draft (its photos go to Recently deleted for a manager). */
export async function discardMoment(postId: string): Promise<Result> {
  const a = await getPhotoAccess();
  const post = await loadPost(postId);
  if (!post || !a.profileId || (post.created_by !== a.profileId && !a.manage)) return { ok: false, error: "That moment couldn't be found." };
  if (post.status !== "draft") return { ok: false, error: "Only a draft can be thrown away. Archive a shared moment instead." };
  const supabase = createClient();
  await (supabase.from("photos") as any).update({ deleted_at: new Date().toISOString(), deleted_by: a.profileId }).eq("post_id", post.id).is("deleted_at", null);
  const { error } = await (supabase.from("photo_posts") as any).delete().eq("id", post.id);
  if (error) return { ok: false, error: friendly(error.message) };
  refresh();
  return { ok: true };
}

/** Managers: publish a moment waiting for review (or an archived one again). */
export async function publishMoment(postId: string): Promise<Result> {
  const a = await getPhotoAccess();
  if (!a.manage) return { ok: false, error: "Only managers of photos can publish other people's moments." };
  const { error } = await (createClient().from("photo_posts") as any).update({ status: "published" }).eq("id", isUuid(postId) ? postId : "");
  if (error) return { ok: false, error: friendly(error.message) };
  refresh();
  return { ok: true };
}

/** Managers: send a moment back to its author as a draft. */
export async function returnMoment(postId: string): Promise<Result> {
  const a = await getPhotoAccess();
  if (!a.manage) return { ok: false, error: "Only managers of photos can do that." };
  const { error } = await (createClient().from("photo_posts") as any).update({ status: "draft" }).eq("id", isUuid(postId) ? postId : "").in("status", ["submitted", "published"]);
  if (error) return { ok: false, error: friendly(error.message) };
  refresh();
  return { ok: true };
}

/** Archives a moment: it leaves the feed (managers, or its author with "Delete photos"). Its photos stay. */
export async function archiveMoment(postId: string): Promise<Result> {
  const a = await getPhotoAccess();
  const post = await loadPost(postId);
  if (!post || !a.profileId || (post.created_by !== a.profileId && !a.manage)) return { ok: false, error: "That moment couldn't be found." };
  if (!a.manage && !a.delete) return { ok: false, error: "Removing moments isn't switched on for your login." };
  const { error } = await (createClient().from("photo_posts") as any).update({ status: "archived" }).eq("id", post.id);
  if (error) return { ok: false, error: friendly(error.message) };
  refresh();
  return { ok: true };
}

/** More of the feed. */
export async function loadFeed(before: string | null, room: string | null = null, activity: string | null = null): Promise<Result<FeedPage>> {
  try {
    return { ok: true, ...(await getFeed({ before: before && !Number.isNaN(Date.parse(before)) ? before : null, room: isUuid(room) ? room : null, activity: isUuid(activity) ? activity : null })) };
  } catch {
    return { ok: false, error: "Couldn't load more moments. Try again." };
  }
}

/** The signed-in person's drafts (for the composer's "Your drafts"). */
export async function loadMyMoments(): Promise<Result<{ posts: FeedPost[] }>> {
  return { ok: true, posts: await getMyMoments() };
}

// ---- Settings (admin logins only) -----------------------------------------------------------

const PERM_COLUMNS = ["can_view", "can_upload", "can_tag", "can_edit_own", "can_manage", "can_download", "can_publish", "can_approve_external", "can_delete"] as const;

/** Sets what one login can do with photos, and its rooms. Admin logins only. */
export async function setPhotoAccess(profileId: string, perms: Partial<Record<(typeof PERM_COLUMNS)[number], boolean>>, roomIds: string[]): Promise<Result> {
  const a = await getPhotoAccess();
  if (!a.isAdmin) return { ok: false, error: "Only admin logins can change photo access." };
  if (typeof profileId !== "string" || !/^[\w-]{1,64}$/.test(profileId)) return { ok: false, error: "That login couldn't be found." };
  const row: Record<string, unknown> = { profile_id: profileId, room_ids: ids(roomIds, 20), updated_at: new Date().toISOString(), updated_by: a.profileId };
  for (const c of PERM_COLUMNS) row[c] = Boolean(perms[c]);
  // Uploading, tagging, editing and publishing all need seeing photos.
  if (row.can_upload || row.can_tag || row.can_edit_own || row.can_publish || row.can_download || row.can_delete) row.can_view = true;
  if (row.can_tag || row.can_edit_own || row.can_publish) row.can_upload = true;
  const { error } = await (createClient().from("photo_access") as any).upsert(row, { onConflict: "profile_id" });
  if (error) return { ok: false, error: friendly(error.message) };
  revalidatePath("/photos/settings");
  return { ok: true };
}

/** Adds, renames, hides or reorders activity categories. Admin logins only. */
export async function saveActivity(input: { id: string | null; name: string; active: boolean; sortOrder: number }): Promise<Result<{ id: string }>> {
  const a = await getPhotoAccess();
  if (!a.isAdmin) return { ok: false, error: "Only admin logins can change activities." };
  const name = text(input.name, 60);
  if (!name) return { ok: false, error: "Give the activity a name." };
  const supabase = createClient();
  const values = { name, active: Boolean(input.active), sort_order: Math.max(0, Math.min(10000, Math.round(Number(input.sortOrder) || 0))) };
  const res = isUuid(input.id)
    ? await (supabase.from("photo_activities") as any).update(values).eq("id", input.id).select("id").single()
    : await (supabase.from("photo_activities") as any).insert(values).select("id").single();
  if (res.error || !res.data) return { ok: false, error: /duplicate|unique/i.test(res.error?.message ?? "") ? "There's already an activity with that name." : friendly(res.error?.message ?? "") };
  revalidatePath("/photos/settings");
  return { ok: true, id: res.data.id as string };
}
