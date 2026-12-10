"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isAuthorisedManagement } from "@/lib/data/profiles";
import { checkNsn } from "@/lib/children/nsn";

export type NsnResult = { ok: true; nsn: string | null; changed: boolean } | { ok: false; error: string };

/** Saves (or clears) a child's NSN exactly as entered. Only enrolment
 * managers can do this; the database enforces the same rule. An NSN that's
 * already on another child's profile is refused, never moved. */
export async function saveChildNsn(childId: string, input: string | null): Promise<NsnResult> {
  if (!/^[0-9a-f-]{36}$/i.test(childId)) return { ok: false, error: "Child not found." };
  if (!(await isAuthorisedManagement())) return { ok: false, error: "Only staff who manage enrolments can change an NSN." };
  const checked = checkNsn(input);
  if (!checked.ok) return checked;
  const supabase = createClient() as any;

  const { data: current, error: readError } = await supabase.from("child_nsn").select("nsn").eq("child_id", childId).maybeSingle();
  if (readError) return { ok: false, error: "The NSN field isn't set up yet. Apply database update 0090 first." };
  const before: string | null = current?.nsn ?? null;
  if (before === checked.value) return { ok: true, nsn: before, changed: false };

  if (checked.value === null) {
    const { error } = await supabase.from("child_nsn").delete().eq("child_id", childId);
    if (error) return { ok: false, error: `Couldn't clear the NSN: ${error.message}` };
  } else {
    const { error } = await supabase
      .from("child_nsn")
      .upsert({ child_id: childId, nsn: checked.value, source: "Entered in Earlydesk" }, { onConflict: "child_id" });
    if (error) {
      if (error.code === "23505") return { ok: false, error: "That NSN is already recorded on another child's profile. Check both profiles before saving." };
      return { ok: false, error: `Couldn't save the NSN: ${error.message}` };
    }
  }
  revalidatePath(`/children/${childId}`);
  revalidatePath(`/children/${childId}/record`);
  return { ok: true, nsn: checked.value, changed: true };
}
