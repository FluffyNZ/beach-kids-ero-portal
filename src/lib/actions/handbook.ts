"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isManagementLogin } from "@/lib/data/profiles";
import { handbookNotReady } from "@/lib/data/handbook-admin";
import { cleanHandbook } from "@/lib/handbook/content";

// Settings → Whānau handbook. Manager and admin logins. Publishing only changes what the public
// address shows: it never sends an email, a text or anything else.

type Result = { ok: true; version: number; note?: string } | { ok: false; error: string };
const MESSAGES: Record<string, string> = {
  handbook_not_authorised: "The handbook can only be changed by manager and admin logins.",
  handbook_changed_elsewhere: "Someone else changed the handbook while you were working on it. Reload to see their changes, then make yours again.",
  handbook_nothing_to_publish: "Save the draft first, then publish it.",
  handbook_no_such_version: "That version wasn't found.",
  handbook_bad_draft: "That draft couldn't be saved.",
  handbooks_draft_size: "The handbook is too long to save. Shorten some sections.",
};
const friendly = (m: string | undefined) => {
  if (handbookNotReady(m)) return "The handbook needs the latest database update (0144).";
  const k = Object.keys(MESSAGES).find((x) => (m ?? "").includes(x));
  return k ? MESSAGES[k] : `Couldn't save: ${m ?? "unknown error"}`;
};
const done = (paths: string[]) => { for (const p of paths) revalidatePath(p); };

/** Saves the working copy. Only what the public page could show is kept (anything else is dropped). */
export async function saveHandbookDraft(input: { id: string; version: number; draft: unknown }): Promise<Result> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.handbook_not_authorised };
  const clean = cleanHandbook(input.draft, null, "beach-kids");
  if (!clean) return { ok: false, error: "The handbook needs the centre's name, a phone number, a greeting and at least one topic with some words in it." };
  const { updated: _u, ...draft } = clean;
  const res = await (createClient() as any).rpc("handbook_save_draft", { p_handbook: input.id, p_draft: draft, p_version: input.version });
  if (res.error) return { ok: false, error: friendly(res.error.message) };
  done(["/settings/handbook"]);
  return { ok: true, version: Number(res.data) };
}

/** Makes the saved draft the copy families see at the public address. */
export async function publishHandbook(input: { id: string; version: number; note: string; checked: boolean }): Promise<Result> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.handbook_not_authorised };
  if (!input.checked) return { ok: false, error: "Tick that you've checked it has nothing private in it." };
  const db = createClient() as any;
  const res = await db.rpc("handbook_publish", { p_handbook: input.id, p_version: input.version, p_note: (input.note ?? "").trim().slice(0, 500) || null });
  if (res.error) return { ok: false, error: friendly(res.error.message) };
  const { data } = await db.from("handbooks").select("version").eq("id", input.id).maybeSingle();
  done(["/settings/handbook", "/handbook"]);
  return { ok: true, version: Number(data?.version ?? input.version + 1), note: "Published. The public link and QR code show this version now. Nothing was sent to anyone." };
}

/** Takes the public copy down: the address shows "not available" until it's published again. */
export async function unpublishHandbook(input: { id: string; version: number }): Promise<Result> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.handbook_not_authorised };
  const res = await (createClient() as any).rpc("handbook_unpublish", { p_handbook: input.id, p_version: input.version });
  if (res.error) return { ok: false, error: friendly(res.error.message) };
  done(["/settings/handbook", "/handbook"]);
  return { ok: true, version: Number(res.data), note: "Taken down. The public address now says the handbook isn't available. Every version is kept." };
}

/** Copies an earlier published version into the draft, to edit or publish again. */
export async function restoreHandbookDraft(input: { id: string; version: number; from: string }): Promise<Result> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.handbook_not_authorised };
  const res = await (createClient() as any).rpc("handbook_restore_draft", { p_handbook: input.id, p_from: input.from, p_version: input.version });
  if (res.error) return { ok: false, error: friendly(res.error.message) };
  done(["/settings/handbook"]);
  return { ok: true, version: Number(res.data), note: "That version is now the draft. Nothing public has changed." };
}
