import "server-only";
import { createClient } from "@/lib/supabase/server";

export type ProfileLeaveRow = {
  id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  start_time: string | null;
  end_time: string | null;
  status: "approved" | "requested";
};

/** This person's approved and requested leave overlapping [from, to]. Read
 * only; management logins (the same rule as the roster and calendar). Returns
 * null when it couldn't be loaded, so the page never shows "no leave" by mistake. */
export async function getStaffLeaveBetween(staffId: string, from: string, to: string): Promise<ProfileLeaveRow[] | null> {
  const { data, error } = await createClient()
    .from("staff_leave")
    .select("id, leave_type, start_date, end_date, start_time, end_time, status")
    .eq("staff_id", staffId)
    .in("status", ["approved", "requested"])
    .lte("start_date", to)
    .gte("end_date", from)
    .order("start_date", { ascending: true });
  if (error) return null;
  return (data ?? []) as ProfileLeaveRow[];
}
