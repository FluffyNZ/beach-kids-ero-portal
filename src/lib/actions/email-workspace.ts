"use server";

import { cookies } from "next/headers";
import { EMAIL_TABS, type EmailTab } from "@/lib/email/routes";
import { getEmailTabCounts } from "@/lib/data/email-workspace";
import { countOutstandingReminders } from "@/lib/data/email";
import { managementOnly } from "@/lib/data/profiles";

/** Remembers the last Email view (just its name; nothing private), so a
 * later visit to Email can open it again. Explicit links always win. */
export async function rememberEmailTab(tab: EmailTab): Promise<void> {
  if (!(EMAIL_TABS as readonly string[]).includes(tab)) return;
  cookies().set("ed_email_tab", tab, { path: "/", maxAge: 60 * 60 * 24 * 90, sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production" });
}

/** The numbers on the Email tabs and tools (whole messages, never copies;
 * reminders separately, never added to unread). */
export async function emailShellCounts(): Promise<{ drafts: number; scheduled: number; attention: number; reminders: number }> {
  if (await managementOnly()) return { drafts: 0, scheduled: 0, attention: 0, reminders: 0 };
  const [c, reminders] = await Promise.all([getEmailTabCounts(), countOutstandingReminders().catch(() => 0)]);
  return { ...c, reminders };
}
