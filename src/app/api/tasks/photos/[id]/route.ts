import { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { TASK_PHOTO_BUCKET, TASK_PHOTO_TYPES, isUuid } from "@/lib/tasks/quick";

export const dynamic = "force-dynamic";

// A task photo. The only way task photos are shown — there are no public or
// long-lived storage links. The same rules as the task itself apply every
// time the photo is opened, including from a copied link:
//   - signed in (middleware sends anyone else to the login page, and this
//     route checks again);
//   - the photo's row is read with the reader's own access, so if they can't
//     see the task, they can't see the photo (migration 0086);
//   - the file is fetched with the reader's own access too (storage policy).
// Responses are private to the browser and not stored by shared caches.

function deny(status: number, message: string) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  if (!isUuid(params.id)) return deny(404, "Not found");
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return deny(401, "Sign in to see this photo.");

  const { data: photo } = await supabase.from("action_photos").select("id, storage_path, thumb_path, mime_type").eq("id", params.id).maybeSingle();
  if (!photo) return deny(404, "Not found");
  const p = photo as { storage_path: string; thumb_path: string | null; mime_type: string };
  const wantThumb = request.nextUrl.searchParams.get("size") === "thumb" && Boolean(p.thumb_path);
  const path = wantThumb ? p.thumb_path! : p.storage_path;

  const { data: file, error } = await supabase.storage.from(TASK_PHOTO_BUCKET).download(path);
  if (error || !file) return deny(404, "Not found");
  const type = wantThumb ? "image/jpeg" : (TASK_PHOTO_TYPES as readonly string[]).includes(p.mime_type) ? p.mime_type : "application/octet-stream";
  const body = await (file as Blob).arrayBuffer();
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": type,
      "Content-Length": String(body.byteLength),
      "Content-Disposition": "inline",
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
    },
  });
}
