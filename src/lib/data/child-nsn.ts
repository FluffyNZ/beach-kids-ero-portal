import { createClient } from "@/lib/supabase/server";
import { isAuthorisedManagement } from "@/lib/data/profiles";
import type { NsnView } from "@/lib/children/nsn";

/** A child's NSN, as much as the person signed in may see. The full
 * number is only fetched for enrolment managers; the database refuses it
 * to anyone else (migration 0090), so this check isn't the only guard. */
export async function getChildNsnView(childId: string): Promise<NsnView> {
  const supabase = createClient() as any;
  if (await isAuthorisedManagement()) {
    const { data, error } = await supabase.from("child_nsn").select("nsn").eq("child_id", childId).maybeSingle();
    if (error) return { access: "unavailable" };
    return { access: "full", nsn: (data?.nsn as string | undefined) ?? null };
  }
  const { data, error } = await supabase.rpc("child_nsn_recorded", { p_child_id: childId });
  if (error) return { access: "unavailable" };
  return { access: "restricted", recorded: data === true };
}

/** Whether the person signed in may see and edit full NSNs. */
export async function canManageNsn(): Promise<boolean> {
  return isAuthorisedManagement();
}

/** Add child: show the NSN field only to enrolment managers, and only once
 * the NSN table exists. */
export async function nsnEditable(): Promise<boolean> {
  if (!(await isAuthorisedManagement())) return false;
  const { error } = await (createClient() as any).from("child_nsn").select("child_id").limit(1);
  return !error;
}
