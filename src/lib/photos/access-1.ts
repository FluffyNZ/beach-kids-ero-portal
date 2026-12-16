// Photos (stage 3): what a login may do with photos. Pure and client-safe.
// The database (0125) enforces the same rules; this is for the screens.

export const PHOTO_PERMS = [
  { key: "view", column: "can_view", label: "View photos", hint: "Published moments in their rooms" },
  { key: "upload", column: "can_upload", label: "Upload photos", hint: "Share moments, keep private drafts" },
  { key: "tag", column: "can_tag", label: "Tag children", hint: "Children in their rooms" },
  { key: "editOwn", column: "can_edit_own", label: "Edit own uploads", hint: "Captions after sharing" },
  { key: "download", column: "can_download", label: "Download photos", hint: "Full-size originals" },
  { key: "publish", column: "can_publish", label: "Publish moments", hint: "Otherwise they wait for review" },
  { key: "delete", column: "can_delete", label: "Delete photos", hint: "Their own moments and photos" },
  { key: "approveExternal", column: "can_approve_external", label: "Approve external sharing", hint: "For a later stage: nothing is shared outside yet" },
  { key: "manage", column: "can_manage", label: "Manage all photos", hint: "Everything, including review and archive" },
] as const;

export type PhotoPermKey = (typeof PHOTO_PERMS)[number]["key"];

export type PhotoAccess = {
  /** False until 0125 is run (then only admin logins have photos). */
  ready: boolean;
  isAdmin: boolean;
  profileId: string | null;
  staffId: string | null;
  /** The rooms this login can work in; null = every room. */
  rooms: string[] | null;
} & Record<PhotoPermKey, boolean>;

export const NO_PHOTO_ACCESS: PhotoAccess = {
  ready: true,
  isAdmin: false,
  profileId: null,
  staffId: null,
  rooms: [],
  view: false,
  upload: false,
  tag: false,
  editOwn: false,
  download: false,
  publish: false,
  delete: false,
  approveExternal: false,
  manage: false,
};

/** Anything at all to do with photos (for the menu). */
export const anyPhotoAccess = (a: PhotoAccess) => a.manage || a.view || a.upload;

/** Whether a room is one of the login's (centre-wide moments are open to all with access). */
export const roomAllowed = (a: PhotoAccess, roomId: string | null) => a.manage || roomId === null || a.rooms === null || a.rooms.includes(roomId);

/** A login's access from its photo_access row (admins and "Manage all photos" have everything). */
export function accessFromRow(input: { isAdmin: boolean; active: boolean; profileId: string | null; staffId: string | null; row: Record<string, unknown> | null; ready: boolean }): PhotoAccess {
  if (!input.active || !input.profileId) return { ...NO_PHOTO_ACCESS, ready: input.ready };
  const manage = input.isAdmin || Boolean(input.row?.can_manage);
  const base = { ready: input.ready, isAdmin: input.isAdmin, profileId: input.profileId, staffId: input.staffId };
  if (manage) return { ...base, rooms: null, view: true, upload: true, tag: true, editOwn: true, download: true, publish: true, delete: true, approveExternal: input.isAdmin || Boolean(input.row?.can_approve_external), manage: true };
  const r = input.row ?? {};
  const rooms = Array.isArray(r.room_ids) ? (r.room_ids as string[]) : [];
  return {
    ...base,
    rooms: rooms.length ? rooms : null,
    view: Boolean(r.can_view),
    upload: Boolean(r.can_upload),
    tag: Boolean(r.can_tag),
    editOwn: Boolean(r.can_edit_own),
    download: Boolean(r.can_download),
    publish: Boolean(r.can_publish),
    delete: Boolean(r.can_delete),
    approveExternal: Boolean(r.can_approve_external),
    manage: false,
  };
}

/** Where a shared moment goes: straight into the feed, or to a manager for review. */
export const shareTarget = (a: PhotoAccess): "published" | "submitted" => (a.publish ? "published" : "submitted");

export const POST_STATUS_LABEL = { draft: "Draft", submitted: "Waiting for review", published: "Published", archived: "Archived" } as const;
export type PostStatus = keyof typeof POST_STATUS_LABEL;
