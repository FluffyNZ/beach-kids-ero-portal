import "server-only";
// Photos (stage 3): Moments — several photos shared as one post. Reads run
// as the signed-in login, so the database (0125) decides what each person
// sees: published moments in their rooms, their own drafts, and everything
// for managers. Images are only ever short-lived signed links.
import { createClient } from "@/lib/supabase/server";
import { getPhotoAccess } from "@/lib/data/photo-access";
import { mosaicLayout } from "@/lib/photos/moments";
import { PHOTO_BUCKET, SIGNED_URL_SECONDS } from "@/lib/photos/rules";
import { roomAllowed, type PhotoAccess, type PostStatus } from "@/lib/photos/access";
import type { MomentPhoto } from "@/lib/data/photos";

const STAFF_PHOTO_BUCKET = process.env.NEXT_PUBLIC_STAFF_PHOTOS_BUCKET || "staff-photos";
const CHILD_PHOTO_BUCKET = process.env.NEXT_PUBLIC_CHILD_PHOTOS_BUCKET || "child-photos";

export type FeedPost = {
  id: string;
  status: PostStatus;
  title: string | null;
  caption: string | null;
  room: { id: string; name: string } | null;
  activity: { id: string; name: string } | null;
  author: { name: string; photoUrl: string | null };
  /** When it was published (or last changed, for drafts). */
  at: string;
  photos: MomentPhoto[];
  children: Array<{ id: string; name: string }>;
  mine: boolean;
  canEdit: boolean;
  canArchive: boolean;
  canPublish: boolean;
};

type PostRow = {
  id: string;
  title: string | null;
  caption: string | null;
  status: PostStatus;
  room_id: string | null;
  activity_id: string | null;
  created_at: string;
  created_by: string | null;
  updated_at: string | null;
  published_at: string | null;
  author_name: string | null;
  author_staff_id: string | null;
};

async function sign(bucket: string, paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = Array.from(new Set(paths.filter(Boolean)));
  if (!unique.length) return out;
  const { data } = await createClient().storage.from(bucket).createSignedUrls(unique, SIGNED_URL_SECONDS);
  for (const r of (data ?? []) as Array<{ path: string | null; signedUrl: string | null }>) if (r.path && r.signedUrl) out.set(r.path, r.signedUrl);
  return out;
}

/** Names for children, as this login is allowed to read them (staff see current children only). */
async function childNames(ids: string[], access: PhotoAccess): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const supabase = createClient();
  const { data } = access.manage
    ? await supabase.from("children").select("id, full_name").in("id", ids)
    : await (supabase.from("children_daily") as any).select("id, full_name").in("id", ids);
  for (const c of (data ?? []) as Array<{ id: string; full_name: string }>) out.set(c.id, c.full_name);
  return out;
}

/** Turns post rows into feed cards: photos, children, rooms, activity, author. */
async function hydrate(rows: PostRow[], access: PhotoAccess, opts: { allPhotos?: boolean } = {}): Promise<FeedPost[]> {
  if (!rows.length) return [];
  const supabase = createClient();
  const ids = rows.map((r) => r.id);
  const [{ data: photos }, { data: rooms }, { data: acts }] = await Promise.all([
    (supabase.from("photos") as any).select("id, post_id, taken_at, taken_on, thumb_path, display_path, width, height, deleted_at, uploaded_at").in("post_id", ids).is("deleted_at", null).order("taken_at", { ascending: true }),
    supabase.from("roster_rooms").select("id, name"),
    (supabase.from("photo_activities") as any).select("id, name"),
  ]);
  const photoRows = (photos ?? []) as Array<{ id: string; post_id: string; taken_at: string; taken_on: string; thumb_path: string; display_path: string; width: number | null; height: number | null }>;
  const photoIds = photoRows.map((p) => p.id);
  const { data: tags } = photoIds.length ? await (supabase.from("photo_children") as any).select("photo_id, child_id").in("photo_id", photoIds) : { data: [] };
  const tagRows = (tags ?? []) as Array<{ photo_id: string; child_id: string }>;
  const names = await childNames(Array.from(new Set(tagRows.map((t) => t.child_id))), access);
  // Larger pictures for the big spaces of each layout; thumbnails for the rest.
  const big: string[] = [];
  const small: string[] = [];
  for (const r of rows) {
    const list = photoRows.filter((p) => p.post_id === r.id);
    const { layout, shown } = mosaicLayout(list.length);
    list.forEach((p, i) => {
      if (i >= shown && !opts.allPhotos) return;
      if (i === 0 || (layout === "two" && i === 1)) big.push(p.display_path);
      else small.push(p.thumb_path);
    });
  }
  const urls = await sign(PHOTO_BUCKET, [...big, ...small]);
  // Authors' staff photos (from the staff directory staff logins can read).
  const staffIds = Array.from(new Set(rows.map((r) => r.author_staff_id).filter(Boolean))) as string[];
  const { data: staff } = staffIds.length ? await (supabase.from(access.manage ? "staff" : "staff_directory") as any).select("id, full_name, photo_storage_path").in("id", staffIds) : { data: [] };
  const staffRows = (staff ?? []) as Array<{ id: string; full_name: string; photo_storage_path: string | null }>;
  const staffUrls = await sign(STAFF_PHOTO_BUCKET, staffRows.map((s) => s.photo_storage_path).filter(Boolean) as string[]);
  const roomName = new Map(((rooms ?? []) as any[]).map((r) => [r.id, r.name as string]));
  const actName = new Map(((acts ?? []) as any[]).map((a) => [a.id, a.name as string]));
  return rows.map((r) => {
    const list = photoRows.filter((p) => p.post_id === r.id);
    const { shown } = mosaicLayout(list.length);
    const inPost = new Set(list.map((p) => p.id));
    const kidIds = Array.from(new Set(tagRows.filter((t) => inPost.has(t.photo_id)).map((t) => t.child_id)));
    const st = r.author_staff_id ? staffRows.find((s) => s.id === r.author_staff_id) : null;
    const mine = r.created_by === access.profileId;
    return {
      id: r.id,
      status: r.status,
      title: r.title,
      caption: r.caption,
      room: r.room_id ? { id: r.room_id, name: roomName.get(r.room_id) ?? "A room" } : null,
      activity: r.activity_id && actName.has(r.activity_id) ? { id: r.activity_id, name: actName.get(r.activity_id)! } : null,
      author: { name: st?.full_name ?? r.author_name ?? "A staff member", photoUrl: st?.photo_storage_path ? staffUrls.get(st.photo_storage_path) ?? null : null },
      at: r.status === "published" && r.published_at ? r.published_at : r.updated_at ?? r.created_at,
      photos: list.map((p, i) => {
        const visible = opts.allPhotos || i < shown;
        const featureUrl = visible ? urls.get(p.display_path) ?? null : null;
        return { id: p.id, taken_at: p.taken_at, taken_on: p.taken_on, thumbUrl: visible ? urls.get(p.thumb_path) ?? featureUrl : null, featureUrl, width: p.width, height: p.height, tagged: tagRows.filter((t) => t.photo_id === p.id).length, deletedAt: null, activity: r.title };
      }),
      children: kidIds.map((id) => ({ id, name: names.get(id) ?? "A child" })).sort((a, b) => a.name.localeCompare(b.name)),
      mine,
      canEdit: access.manage || (mine && (r.status === "draft" || access.editOwn)),
      canArchive: access.manage || (mine && access.delete),
      canPublish: access.manage,
    };
  });
}

const POST_COLS = "id, title, caption, status, room_id, activity_id, created_at, created_by, updated_at, published_at, author_name, author_staff_id";

export type FeedPage = { posts: FeedPost[]; next: string | null };

/** The feed: published moments, newest first, that this login can see. */
export async function getFeed(opts: { before?: string | null; room?: string | null; activity?: string | null; limit?: number } = {}): Promise<FeedPage> {
  const access = await getPhotoAccess();
  if (!access.ready || !(access.view || access.manage)) return { posts: [], next: null };
  const limit = opts.limit ?? 8;
  const { data, error } = await (createClient() as any).rpc("moment_feed", { p_before: opts.before ?? null, p_limit: limit + 1, p_room: opts.room ?? null, p_activity: opts.activity ?? null });
  if (error) throw new Error(`Couldn't load moments: ${error.message}`);
  const rows = ((data ?? []) as PostRow[]).slice(0, limit);
  const more = ((data ?? []) as PostRow[]).length > limit;
  return { posts: await hydrate(rows, access), next: more && rows.length ? rows[rows.length - 1].published_at : null };
}

/** The signed-in login's own drafts and moments waiting for review. */
export async function getMyMoments(): Promise<FeedPost[]> {
  const access = await getPhotoAccess();
  if (!access.ready || !access.upload || !access.profileId) return [];
  const { data } = await (createClient().from("photo_posts") as any).select(POST_COLS).eq("created_by", access.profileId).in("status", ["draft", "submitted"]).order("updated_at", { ascending: false }).limit(30);
  return hydrate((data ?? []) as PostRow[], access);
}

/** Moments waiting for someone who can publish (managers only). */
export async function getReviewQueue(): Promise<FeedPost[]> {
  const access = await getPhotoAccess();
  if (!access.ready || !access.manage) return [];
  const { data } = await (createClient().from("photo_posts") as any).select(POST_COLS).eq("status", "submitted").order("submitted_at", { ascending: true }).limit(50);
  return hydrate((data ?? []) as PostRow[], access);
}

/** Archived moments (managers only), newest first. */
export async function getArchivedMoments(): Promise<FeedPost[]> {
  const access = await getPhotoAccess();
  if (!access.ready || !access.manage) return [];
  const { data } = await (createClient().from("photo_posts") as any).select(POST_COLS).eq("status", "archived").order("archived_at", { ascending: false }).limit(50);
  return hydrate((data ?? []) as PostRow[], access);
}

export type ComposerPhoto = { id: string; thumbUrl: string | null; childIds: string[] };
export type ComposerPost = { id: string; status: PostStatus; title: string; caption: string; roomId: string | null; activityId: string | null; photos: ComposerPhoto[]; mine: boolean };

/** One moment to edit in the composer (the author's own, or any for managers). */
export async function getPostForComposer(id: string): Promise<ComposerPost | null> {
  const access = await getPhotoAccess();
  if (!access.ready || !(access.upload || access.manage)) return null;
  const supabase = createClient();
  const { data: p } = await (supabase.from("photo_posts") as any).select(POST_COLS).eq("id", id).maybeSingle();
  if (!p) return null;
  const row = p as PostRow;
  const mine = row.created_by === access.profileId;
  if (!access.manage && !mine) return null;
  const { data: photos } = await (supabase.from("photos") as any).select("id, thumb_path, taken_at").eq("post_id", id).is("deleted_at", null).order("taken_at", { ascending: true });
  const list = (photos ?? []) as Array<{ id: string; thumb_path: string }>;
  const { data: tags } = list.length ? await (supabase.from("photo_children") as any).select("photo_id, child_id").in("photo_id", list.map((x) => x.id)) : { data: [] };
  const urls = await sign(PHOTO_BUCKET, list.map((x) => x.thumb_path));
  return {
    id: row.id,
    status: row.status,
    title: row.title ?? "",
    caption: row.caption ?? "",
    roomId: row.room_id,
    activityId: row.activity_id,
    mine,
    photos: list.map((x) => ({ id: x.id, thumbUrl: urls.get(x.thumb_path) ?? null, childIds: ((tags ?? []) as any[]).filter((t) => t.photo_id === x.id).map((t) => t.child_id) })),
  };
}

export type ComposerChild = { id: string; name: string; roomId: string | null; photoUrl: string | null };
export type ComposerContext = {
  access: PhotoAccess;
  rooms: Array<{ id: string; name: string }>;
  children: ComposerChild[];
  activities: Array<{ id: string; name: string }>;
  me: { name: string; photoUrl: string | null; usualRoomId: string | null };
};

/** What the composer offers this login: their rooms, the children they can tag, the activities. */
export async function getComposerContext(): Promise<ComposerContext | null> {
  const access = await getPhotoAccess();
  if (!access.ready || !(access.upload || access.manage)) return null;
  const supabase = createClient();
  const [{ data: rooms }, { data: kids }, { data: acts }, { data: staff }, { data: profile }] = await Promise.all([
    supabase.from("roster_rooms").select("id, name, sort_order").order("sort_order"),
    access.tag
      ? access.manage
        ? supabase.from("children").select("id, full_name, room_id, photo_storage_path").eq("status", "active").order("full_name")
        : (supabase.from("children_daily") as any).select("id, full_name, room_id, photo_storage_path").order("full_name")
      : Promise.resolve({ data: [] as any[] }),
    (supabase.from("photo_activities") as any).select("id, name, sort_order").eq("active", true).order("sort_order"),
    access.staffId ? (supabase.from(access.manage ? "staff" : "staff_directory") as any).select("id, full_name, room_id, photo_storage_path").eq("id", access.staffId).maybeSingle() : Promise.resolve({ data: null }),
    access.profileId ? supabase.from("profiles").select("full_name").eq("id", access.profileId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const roomList = ((rooms ?? []) as Array<{ id: string; name: string }>).filter((r) => roomAllowed(access, r.id) && r.name.toLowerCase() !== "float");
  const childRows = ((kids ?? []) as Array<{ id: string; full_name: string; room_id: string | null; photo_storage_path: string | null }>).filter((c) => roomAllowed(access, c.room_id) && (access.manage || c.room_id !== null));
  const childUrls = await sign(CHILD_PHOTO_BUCKET, childRows.map((c) => c.photo_storage_path).filter(Boolean) as string[]);
  const s = staff as { full_name?: string; room_id?: string | null; photo_storage_path?: string | null } | null;
  const staffUrl = s?.photo_storage_path ? (await sign(STAFF_PHOTO_BUCKET, [s.photo_storage_path])).get(s.photo_storage_path) ?? null : null;
  const usual = s?.room_id && roomList.some((r) => r.id === s.room_id) ? s.room_id : roomList.length === 1 ? roomList[0].id : null;
  return {
    access,
    rooms: roomList.map((r) => ({ id: r.id, name: r.name })),
    children: childRows.map((c) => ({ id: c.id, name: c.full_name, roomId: c.room_id, photoUrl: c.photo_storage_path ? childUrls.get(c.photo_storage_path) ?? null : null })),
    activities: ((acts ?? []) as Array<{ id: string; name: string }>).map((a) => ({ id: a.id, name: a.name })),
    me: { name: s?.full_name ?? (profile as { full_name?: string } | null)?.full_name ?? "You", photoUrl: staffUrl, usualRoomId: usual },
  };
}

/** For Photos → Settings: every login and what it can do, and the activity list. Admin only. */
export async function getPhotoSettings(): Promise<{
  logins: Array<{ id: string; name: string; role: string; staffName: string | null; access: Record<string, unknown> | null }>;
  rooms: Array<{ id: string; name: string }>;
  activities: Array<{ id: string; name: string; active: boolean; sortOrder: number; used: number }>;
} | null> {
  const access = await getPhotoAccess();
  if (!access.isAdmin || !access.ready) return null;
  const supabase = createClient();
  const [{ data: profiles }, { data: rows }, { data: rooms }, { data: acts }, { data: staff }, { data: posts }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, role, staff_id, active").order("full_name"),
    (supabase.from("photo_access") as any).select("*"),
    supabase.from("roster_rooms").select("id, name, sort_order").order("sort_order"),
    (supabase.from("photo_activities") as any).select("id, name, active, sort_order").order("sort_order"),
    supabase.from("staff").select("id, full_name"),
    (supabase.from("photo_posts") as any).select("activity_id").not("activity_id", "is", null),
  ]);
  const staffName = new Map(((staff ?? []) as any[]).map((s) => [s.id, s.full_name as string]));
  const accessOf = new Map(((rows ?? []) as any[]).map((r) => [r.profile_id, r]));
  return {
    logins: ((profiles ?? []) as any[])
      .filter((p) => p.active !== false)
      .map((p) => ({ id: p.id, name: p.full_name ?? "A login", role: p.role, staffName: p.staff_id ? staffName.get(p.staff_id) ?? null : null, access: accessOf.get(p.id) ?? null })),
    rooms: ((rooms ?? []) as any[]).filter((r) => String(r.name).toLowerCase() !== "float").map((r) => ({ id: r.id, name: r.name })),
    activities: ((acts ?? []) as any[]).map((a) => ({ id: a.id, name: a.name, active: a.active, sortOrder: a.sort_order, used: ((posts ?? []) as any[]).filter((p) => p.activity_id === a.id).length })),
  };
}
