"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { canSeeStaffCosts, SHOW_COSTS_COOKIE } from "@/lib/data/staff-costs";

/** The weekly roster's Show costs switch. Remembered in this browser only;
 * refused (and switched off) for any login that can't see pay. */
export async function setShowCosts(on: boolean): Promise<{ ok: boolean; error?: string }> {
  const allowed = await canSeeStaffCosts();
  const jar = cookies();
  if (!allowed || !on) {
    jar.set(SHOW_COSTS_COOKIE, "0", { path: "/", httpOnly: true, sameSite: "lax", secure: true, maxAge: 60 * 60 * 24 * 365 });
    revalidatePath("/roster");
    return allowed ? { ok: true } : { ok: false, error: "Staff costs are for admin logins only." };
  }
  jar.set(SHOW_COSTS_COOKIE, "1", { path: "/", httpOnly: true, sameSite: "lax", secure: true, maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/roster");
  return { ok: true };
}
