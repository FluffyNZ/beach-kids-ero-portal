"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { managementOnly } from "@/lib/data/profiles";
import { currentFirstVisitLinks, type FirstVisitLinks } from "@/lib/data/first-visit";
import { enrolHref } from "@/lib/email-design/first-visit";

/** The enrolment and handbook links as they are now, checked again just
 * before an invitation is reviewed. */
export async function firstVisitLinksNow(): Promise<{ success: true; links: FirstVisitLinks } | { success: false; error: string }> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  const { enrol, handbook } = await currentFirstVisitLinks();
  return { success: true, links: { enrol, handbook } };
}

/** Saves the centre's public enrolment form link (used by the Start online
 * enrolment button). Empty removes it. */
export async function saveEnrolLink(raw: string): Promise<{ success: true; url: string } | { success: false; error: string }> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  const url = enrolHref(raw);
  if (raw.trim() && !url) return { success: false, error: "That isn't a public enrolment form link. Paste the full address families use, starting with https://." };
  const { error } = await (createClient() as any).rpc("family_email_enrol_url_set", { p_url: url || null });
  if (error) {
    if (/could not find|does not exist|schema cache/i.test(error.message ?? "")) return { success: false, error: "Saving the enrolment link needs the latest database update (migration 0158) to be run in Supabase first." };
    // Never repeat the address back in an error or a log.
    return { success: false, error: "The link couldn't be saved. Please try again." };
  }
  revalidatePath("/email/design");
  return { success: true, url };
}
