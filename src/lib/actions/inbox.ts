"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getInboxAccess, getInboxStatus, loadConnection, previewView, syncInbox } from "@/lib/data/inbox";
import { decryptToken } from "@/lib/inbox/token-crypto";
import { GoogleReconnectNeeded, revokeGoogleToken } from "@/lib/inbox/google";
import { normaliseAddress, viewDescription, type InboxStatus, type InboxSummaryItem, type InboxView } from "@/lib/inbox/view";

/** The once-a-minute check made by every open Earlydesk page for people
 * with inbox access. Returns null (and reveals nothing) for anyone else. */
export async function refreshInboxStatus(): Promise<InboxStatus | null> {
  return getInboxStatus({ refresh: true });
}

export type ViewInput = { mode: "mailbox" | "address" | "label"; address?: string; labelId?: string; labelName?: string };

function toView(input: ViewInput): InboxView | string {
  if (input.mode === "mailbox") return { mode: "mailbox" };
  if (input.mode === "address") {
    const address = normaliseAddress(input.address);
    return address ? { mode: "address", address } : "Enter the centre's email address, like hello@beachkids.co.nz.";
  }
  if (input.mode === "label") {
    const labelId = (input.labelId ?? "").trim();
    return labelId && /^[A-Za-z0-9_\-]+$/.test(labelId) ? { mode: "label", labelId, labelName: (input.labelName ?? "").trim() || labelId } : "Choose a Gmail label.";
  }
  return "Choose which emails to share.";
}

async function requireManager(): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  const access = await getInboxAccess();
  if (!access.canManage || !access.userId) return { ok: false, error: "Only an admin can change the Business Inbox." };
  return { ok: true, userId: access.userId };
}

export type PreviewResult =
  | { success: true; description: string; count: number; capped: boolean; sample: InboxSummaryItem[] }
  | { success: false; error: string };

/** Shows an admin what a proposed shared view contains. Changes nothing. */
export async function previewInboxView(input: ViewInput): Promise<PreviewResult> {
  const who = await requireManager();
  if (!who.ok) return { success: false, error: who.error };
  const view = toView(input);
  if (typeof view === "string") return { success: false, error: view };
  try {
    const p = await previewView(view);
    return { success: true, description: viewDescription(view), ...p };
  } catch (err) {
    if (err instanceof GoogleReconnectNeeded) return { success: false, error: "Google no longer accepts the saved sign-in. Reconnect the mailbox, then try again." };
    return { success: false, error: err instanceof Error ? err.message : "Couldn't check the mailbox." };
  }
}

/** Saves the shared view after the admin has seen the preview. Only from
 * this point do the sidebar count, Home card and inbox show anything. */
export async function confirmInboxView(input: ViewInput): Promise<{ success: true } | { success: false; error: string }> {
  const who = await requireManager();
  if (!who.ok) return { success: false, error: who.error };
  const view = toView(input);
  if (typeof view === "string") return { success: false, error: view };
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("inbox_connection")
    .update({
      view_mode: view.mode,
      view_address: view.mode === "address" ? view.address : null,
      view_label_id: view.mode === "label" ? view.labelId : null,
      view_label_name: view.mode === "label" ? view.labelName : null,
      view_confirmed_at: new Date().toISOString(),
      view_confirmed_by: who.userId,
      // Counts from a previous view mustn't be shown under the new one.
      summary: null,
      last_synced_at: null,
      last_attempt_at: null,
    })
    .eq("id", true)
    .select("*");
  if (error) return { success: false, error: error.message };
  if (!data || data.length === 0) return { success: false, error: "Connect a mailbox first." };
  try {
    await syncInbox(data[0] as any, { force: true });
  } catch {
    /* the next minute's check will try again */
  }
  revalidatePath("/", "layout");
  return { success: true };
}

/** Removes the connection: tells Google to revoke Earlydesk's access and
 * deletes the saved sign-in and counts. Nothing in Gmail changes. */
export async function disconnectInbox(): Promise<{ success: true } | { success: false; error: string }> {
  const who = await requireManager();
  if (!who.ok) return { success: false, error: who.error };
  try {
    const { row } = await loadConnection();
    if (row) {
      try {
        await revokeGoogleToken(decryptToken(row.refresh_token_encrypted));
      } catch {
        /* deleted below regardless */
      }
    }
  } catch {
    /* nothing to revoke */
  }
  const { error } = await createAdminClient().from("inbox_connection").delete().eq("id", true);
  if (error) return { success: false, error: error.message };
  revalidatePath("/", "layout");
  return { success: true };
}

/** Lets an admin give or remove inbox access for a non-admin login.
 * Admins always have access. */
export async function setInboxAccess(userId: string, allowed: boolean): Promise<{ success: true } | { success: false; error: string }> {
  const who = await requireManager();
  if (!who.ok) return { success: false, error: who.error };
  const admin = createAdminClient();
  const { data: target } = await admin.from("profiles").select("id, role").eq("id", userId).maybeSingle();
  if (!target) return { success: false, error: "That account wasn't found." };
  if ((target as any).role === "admin") return { success: false, error: "Admins can always see the inbox." };
  const res = allowed
    ? await admin.from("inbox_access").upsert({ user_id: userId, granted_by: who.userId, granted_at: new Date().toISOString() }, { onConflict: "user_id" })
    : await admin.from("inbox_access").delete().eq("user_id", userId);
  if (res.error) return { success: false, error: res.error.message };
  revalidatePath("/settings/business-inbox");
  return { success: true };
}
