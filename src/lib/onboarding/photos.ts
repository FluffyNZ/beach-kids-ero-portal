import "server-only";
import { randomUUID } from "crypto";
import type { WelcomePhotoPaths } from "@/lib/data/onboarding";
import type { ChildDetails, Teacher } from "@/lib/onboarding/welcome";

// Shared by sending a welcome now and releasing a scheduled one (0154).
const CHILD_PHOTOS = process.env.NEXT_PUBLIC_CHILD_PHOTOS_BUCKET || "child-photos";
const STAFF_PHOTOS = process.env.NEXT_PUBLIC_STAFF_PHOTOS_BUCKET || "staff-photos";
const IMAGES_BUCKET = "email-images";

/**
 * Email-ready copies of the photos this welcome shows (staff ticked to appear).
 * A photo the preview couldn't show either (no file behind the record) is
 * simply left as initials, as it was on screen. A photo the preview DID show
 * but that can't be copied counts as `missing`, and the send stops.
 */
export async function copyPhotos(db: any, emailId: string, paths: WelcomePhotoPaths, children: ChildDetails[], teachers: Teacher[]) {
  const made = new Map<string, string | null>();
  let missing = 0;
  const copy = async (bucket: string, path: string | null | undefined): Promise<string | null> => {
    if (!path) return null;
    const key = `${bucket}:${path}`;
    if (made.has(key)) return made.get(key)!;
    let url: string | null = null;
    // The same test the preview uses to decide whether there's a photo to show.
    let there = false;
    try {
      const { data: link } = await db.storage.from(bucket).createSignedUrl(path, 60);
      there = typeof link?.signedUrl === "string" && /^https:\/\//.test(link.signedUrl);
    } catch {
      there = false;
    }
    if (!there) { made.set(key, null); return null; }
    try {
      const { data: file, error } = await db.storage.from(bucket).download(path);
      if (!error && file) {
        const type = String((file as Blob).type || "image/jpeg").toLowerCase();
        const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
        const to = `welcome/${emailId}/${randomUUID()}.${ext}`;
        const up = await db.storage.from(IMAGES_BUCKET).upload(to, await (file as Blob).arrayBuffer(), { contentType: type.startsWith("image/") ? type : "image/jpeg", upsert: false });
        if (!up.error) url = db.storage.from(IMAGES_BUCKET).getPublicUrl(to).data?.publicUrl ?? null;
      }
    } catch {
      url = null;
    }
    if (!url || !/^https:\/\//.test(url)) { url = null; missing++; }
    made.set(key, url);
    return url;
  };
  const kids: ChildDetails[] = [];
  for (const c of children) kids.push({ ...c, photo: await copy(CHILD_PHOTOS, paths.children[c.id]) });
  const staff: Teacher[] = [];
  for (const t of teachers) staff.push({ ...t, photo: t.shown ? await copy(STAFF_PHOTOS, paths.teachers[t.id]) : null });
  return { children: kids, teachers: staff, missing };
}

