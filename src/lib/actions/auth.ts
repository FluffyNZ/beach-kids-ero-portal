"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/safe-redirect";

export async function signOut() {
  const supabase = createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/** On a shared iPad: signs this person out and brings the next one back to the same page. */
export async function switchAccount(formData: FormData) {
  const next = safeNextPath(String(formData.get("next") ?? ""), "/my");
  const supabase = createClient();
  await supabase.auth.signOut();
  redirect(`/login?next=${encodeURIComponent(next)}`);
}
