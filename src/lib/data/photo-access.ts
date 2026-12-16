import "server-only";
// Photos (stage 3): the signed-in login's photo permissions (photo_access,
// 0125). Admin logins have everything. Until 0125 is run, only admin logins
// have photos (as in stages 1 and 2).
import * as React from "react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { accessFromRow, NO_PHOTO_ACCESS, type PhotoAccess } from "@/lib/photos/access";

const perRequest: <F extends (...args: any[]) => any>(fn: F) => F = (React as any).cache ?? ((fn: any) => fn);

export const getPhotoAccess = perRequest(async function getPhotoAccess(): Promise<PhotoAccess> {
  const me = (await getCurrentProfile()) as { id?: string; role?: string; active?: boolean; staff_id?: string | null } | null;
  if (!me?.id) return NO_PHOTO_ACCESS;
  const active = me.active !== false;
  const isAdmin = me.role === "admin";
  const { data, error } = await (createClient().from("photo_access") as any).select("*").eq("profile_id", me.id).maybeSingle();
  const ready = !error;
  return accessFromRow({ isAdmin, active, profileId: me.id, staffId: me.staff_id ?? null, row: ready ? (data as Record<string, unknown> | null) : null, ready });
});
