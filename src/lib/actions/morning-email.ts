"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getTodayOverview } from "@/lib/data/home-dashboard";
import { getNeedsYou, needsYouUnreadable } from "@/lib/data/home-desk";
import { buildMorningEmail } from "@/lib/home/morning-email";
import { firstNameOf, siteUrl } from "@/lib/home/morning-send";
import { getContactFromAddress, getResendClient } from "@/lib/email/resend-client";
import { explainTestSendError } from "@/lib/email/test-email";

// Settings → Home → Morning email. Each person turns it on or off for
// themselves only, and can send themselves a test copy. Admin logins only
// (see lib/home/morning-send.ts for why).

export type MorningEmailResult = { ok: true; message: string } | { ok: false; error: string };

async function me() {
  const profile = (await getCurrentProfile()) as { id: string; full_name?: string | null; email?: string | null; role?: string | null; active?: boolean | null } | null;
  if (!profile) return { error: "Please sign in again." } as const;
  if (profile.role !== "admin" || profile.active === false) return { error: "Only admin logins can get the morning email." } as const;
  return { profile } as const;
}

export async function setMorningEmail(on: boolean): Promise<MorningEmailResult> {
  const who = await me();
  if ("error" in who) return { ok: false, error: who.error as string };
  const supabase = createClient();
  const table = supabase.from("morning_email_recipients") as any;
  const { error } = on
    ? await table.upsert({ profile_id: who.profile.id }, { onConflict: "profile_id", ignoreDuplicates: true })
    : await table.delete().eq("profile_id", who.profile.id);
  if (error) {
    if (/morning_email_recipients/.test(error.message ?? "") || error.code === "42P01" || error.code === "PGRST205")
      return { ok: false, error: "The morning email needs the latest database update (0133) before it can be turned on." };
    return { ok: false, error: `Couldn't save that: ${error.message}` };
  }
  revalidatePath("/settings");
  return { ok: true, message: on ? "Turned on. It comes at 7am on weekdays." : "Turned off. You won't get it from tomorrow." };
}

/** A copy of this morning's email, to your own address only. Nothing is recorded. */
export async function sendMorningEmailTest(): Promise<MorningEmailResult> {
  const who = await me();
  if ("error" in who) return { ok: false, error: who.error as string };
  const to = (who.profile.email ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { ok: false, error: "Your login has no email address to send the test to." };
  const overview = await getTodayOverview();
  const needsYou = await getNeedsYou(overview, undefined, { payParity: false }).catch(() => needsYouUnreadable(overview.today));
  const email = buildMorningEmail({ firstName: firstNameOf(who.profile.full_name ?? null), overview, needsYou, appUrl: siteUrl(), test: true });
  const from = getContactFromAddress();
  try {
    const { error } = await getResendClient().emails.send({ from, to, subject: email.subject, html: email.html, text: email.text });
    if (error) return { ok: false, error: explainTestSendError(error.message ?? String(error), from, to) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  return { ok: true, message: `Test sent to ${to}. Nothing else was sent.` };
}
