"use server";
// Photos (stage 4): choosing a gallery photo for an email, newsletter,
// centre notice or marketing post (and later learning stories and
// planning). Management logins with photo access only. Everything runs as
// the signed-in person, so the database's photo rules (0125) still decide
// which photos they can see. Permission is checked here when listing, again
// when a photo is chosen, and again before anything is sent or published.

import { createClient } from "@/lib/supabase/server";
import { isManagementLogin } from "@/lib/data/profiles";
import { getPhotoAccess } from "@/lib/data/photo-access";
import { loadChildUses } from "@/lib/data/photos";
import { shiftRooms } from "@/lib/roster-activity";
import { PHOTO_BUCKET } from "@/lib/photos/rules";
import { isPickerUse, peopleFromGallery, pickVerdict, purposesFor, PICKER_USES, type PickVerdict, type PickerUse } from "@/lib/photos/uses";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const THUMB_SECONDS = 60 * 30;
const CHOSEN_SECONDS = 60 * 10;
const PAGE = 24;

const NOT_READY = "Choosing from Photos needs the latest database update (migration 0126) to be run in Supabase first.";

async function allowed(): Promise<string | null> {
  if (!(await isManagementLogin())) return "This needs a manager or admin login.";
  const a = await getPhotoAccess();
  if (!(a.manage || a.view)) return "Your login doesn't have access to Photos. An admin can give it in Photos → Settings.";
  return null;
}

function cleanUses(uses: unknown): PickerUse[] | null {
  if (!Array.isArray(uses) || uses.length === 0 || uses.length > 3) return null;
  return uses.every(isPickerUse) ? (Array.from(new Set(uses)) as PickerUse[]) : null;
}

export type PickerSetup = {
  rooms: Array<{ id: string; name: string }>;
  albums: Array<{ id: string; title: string }>;
  activities: string[];
  children: Array<{ id: string; name: string; status: string }>;
  /** The child the email is about (birthday). */
  /** tagged: 0 when no photo of them is tagged (1 otherwise). */
  child: { id: string; name: string; startDate: string | null; tagged: number } | null;
};

export async function photoPickerSetup(input: { childId?: string | null }): Promise<{ ok: true; setup: PickerSetup } | { ok: false; error: string }> {
  const refused = await allowed();
  if (refused) return { ok: false, error: refused };
  const supabase = createClient();
  const childId = input.childId && UUID.test(input.childId) ? input.childId : null;
  const [{ data: rooms }, { data: albums }, { data: acts }, { data: titles }, { data: kids }, tagged] = await Promise.all([
    supabase.from("roster_rooms").select("id, name, sort_order").order("sort_order"),
    (supabase.from("photo_albums") as any).select("id, title, album_date").order("album_date", { ascending: false, nullsFirst: false }),
    (supabase.from("photo_activities") as any).select("name, sort_order, active").order("sort_order"),
    (supabase.from("photos") as any).select("activity_title").not("activity_title", "is", null).is("deleted_at", null).limit(2000),
    supabase.from("children").select("id, full_name, preferred_name, status, start_date").order("full_name"),
    childId ? (supabase.from("photo_children") as any).select("photo_id").eq("child_id", childId).limit(1) : Promise.resolve({ data: [] }),
  ]);
  const activityNames = new Map<string, string>();
  for (const a of ((acts ?? []) as any[]).filter((a) => a.active !== false)) activityNames.set(String(a.name).trim().toLowerCase(), String(a.name).trim());
  for (const t of (titles ?? []) as any[]) {
    const n = String(t.activity_title ?? "").trim();
    if (n && !activityNames.has(n.toLowerCase())) activityNames.set(n.toLowerCase(), n);
  }
  const kidRows = (kids ?? []) as Array<{ id: string; full_name: string; preferred_name: string | null; status: string; start_date: string | null }>;
  const me = childId ? kidRows.find((k) => k.id === childId) : null;
  return {
    ok: true,
    setup: {
      rooms: shiftRooms(((rooms ?? []) as any[]).map((r) => ({ id: r.id as string, name: r.name as string, color: null }))).map((r) => ({ id: r.id, name: r.name })),
      albums: ((albums ?? []) as any[]).map((a) => ({ id: a.id as string, title: a.title as string })),
      activities: Array.from(activityNames.values()),
      children: kidRows.map((k) => ({ id: k.id, name: k.full_name, status: k.status })),
      child: me ? { id: me.id, name: (me.preferred_name || me.full_name).trim(), startDate: me.start_date ?? null, tagged: (((tagged as any).data ?? []) as any[]).length } : null,
    },
  };
}

export type PickerFilters = { child?: string | null; room?: string | null; from?: string | null; to?: string | null; album?: string | null; activity?: string | null; onlyAllowed?: boolean };
export type PickerItem = { id: string; thumbUrl: string | null; takenOn: string; activity: string | null; width: number | null; height: number | null; noChildren: boolean; verdict: PickVerdict };
export type PickerPage = { items: PickerItem[]; next: { takenAt: string; id: string } | null };

/** One page of photos to choose from, with what each can be used for. */
export async function searchPickerPhotos(input: { uses: PickerUse[]; ownChildId?: string | null; filters: PickerFilters; cursor?: { takenAt: string; id: string } | null }): Promise<{ ok: true; page: PickerPage } | { ok: false; error: string }> {
  const refused = await allowed();
  if (refused) return { ok: false, error: refused };
  const uses = cleanUses(input.uses);
  if (!uses) return { ok: false, error: "Unknown use." };
  const f = input.filters ?? {};
  const id = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);
  const date = (v: unknown) => (typeof v === "string" && DATE.test(v) ? v : null);
  const own = id(input.ownChildId);
  const cursor = input.cursor && UUID.test(input.cursor.id) && !Number.isNaN(Date.parse(input.cursor.takenAt)) ? input.cursor : null;
  const supabase = createClient();
  const { data, error } = await (supabase as any).rpc("pick_photos", {
    p_child: id(f.child),
    p_room: id(f.room),
    p_from: date(f.from),
    p_to: date(f.to),
    p_album: id(f.album),
    p_activity: typeof f.activity === "string" && f.activity.trim() ? f.activity.trim().slice(0, 120) : null,
    p_purposes: f.onlyAllowed ? purposesFor(uses) : null,
    p_own_child: own,
    p_before_taken: cursor?.takenAt ?? null,
    p_before_id: cursor?.id ?? null,
    p_limit: PAGE + 1,
  });
  if (error) return { ok: false, error: /pick_photos|function/i.test(error.message ?? "") ? NOT_READY : `Couldn't load photos: ${error.message}` };
  const all = (data ?? []) as any[];
  const rows = all.slice(0, PAGE);
  const ids = rows.map((r) => r.id as string);
  const { data: tags } = ids.length ? await (supabase.from("photo_children") as any).select("photo_id, child_id").in("photo_id", ids) : { data: [] };
  const tagRows = (tags ?? []) as Array<{ photo_id: string; child_id: string }>;
  const [perms, signed] = await Promise.all([
    loadChildUses(tagRows.map((t) => t.child_id)),
    rows.length ? supabase.storage.from(PHOTO_BUCKET).createSignedUrls(rows.map((r) => r.thumb_path), THUMB_SECONDS) : Promise.resolve({ data: [] as any[] }),
  ]);
  const urls = new Map<string, string>();
  for (const s of ((signed as any).data ?? []) as Array<{ path: string | null; signedUrl: string | null }>) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  const last = rows[rows.length - 1];
  return {
    ok: true,
    page: {
      items: rows.map((r) => ({
        id: r.id,
        thumbUrl: urls.get(r.thumb_path) ?? null,
        takenOn: r.taken_on,
        activity: r.activity_title ?? null,
        width: r.width ?? null,
        height: r.height ?? null,
        noChildren: Boolean(r.no_children),
        verdict: pickVerdict({ uses, noChildren: Boolean(r.no_children), childIds: tagRows.filter((t) => t.photo_id === r.id).map((t) => t.child_id), perms, ownChildId: own }),
      })),
      next: all.length > PAGE && last ? { takenAt: last.taken_at, id: last.id } : null,
    },
  };
}

export type ChosenPhoto = {
  photoId: string;
  url: string;
  width: number | null;
  height: number | null;
  people: { status: "none" } | { status: "unknown" } | { status: "tagged"; childIds: string[] };
  childIds: string[];
  verdict: PickVerdict;
  caption: string | null;
};

/** Checks the photo can be used, then gives a short-lived link to its
 * display size (the email or post gets a resized copy; the gallery's own
 * files never leave private storage). */
export async function choosePickerPhoto(input: { photoId: string; uses: PickerUse[]; ownChildId?: string | null }): Promise<{ ok: true; photo: ChosenPhoto } | { ok: false; error: string }> {
  const refused = await allowed();
  if (refused) return { ok: false, error: refused };
  const uses = cleanUses(input.uses);
  if (!uses || !UUID.test(input.photoId)) return { ok: false, error: "That photo couldn't be found." };
  const own = input.ownChildId && UUID.test(input.ownChildId) ? input.ownChildId : null;
  const supabase = createClient();
  const { data: p } = await (supabase.from("photos") as any).select("id, display_path, width, height, no_children, deleted_at, caption, kind").eq("id", input.photoId).maybeSingle();
  if (!p || p.deleted_at || p.kind !== "image") return { ok: false, error: "That photo couldn't be found. It may have been deleted." };
  const { data: tags } = await (supabase.from("photo_children") as any).select("child_id").eq("photo_id", p.id);
  const childIds = ((tags ?? []) as any[]).map((t) => t.child_id as string);
  const verdict = pickVerdict({ uses, noChildren: Boolean(p.no_children), childIds, perms: await loadChildUses(childIds), ownChildId: own });
  if (verdict.state === "blocked") return { ok: false, error: `This photo can't be used for ${uses.map((u) => PICKER_USES[u].label.toLowerCase()).join(" or ")}: ${verdict.text}.` };
  const { data: s, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrl(p.display_path, CHOSEN_SECONDS);
  if (error || !s?.signedUrl) return { ok: false, error: "That photo couldn't be opened. Try again." };
  const {
    data: { user },
  } = await supabase.auth.getUser();
  // History (best effort: a login without Download can't add events).
  await (supabase.from("photo_events") as any).insert({ photo_id: p.id, action: "share", detail: { uses, step: "chosen" }, actor: user?.id ?? null }).then(
    () => null,
    () => null
  );
  return {
    ok: true,
    photo: { photoId: p.id, url: s.signedUrl, width: p.width ?? null, height: p.height ?? null, people: peopleFromGallery(Boolean(p.no_children), childIds), childIds, verdict, caption: p.caption ?? null },
  };
}
