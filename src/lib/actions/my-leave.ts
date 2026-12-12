"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { checkLeaveRequest, leaveErrorMessage } from "@/lib/my/day";
import { nzTodayDateString } from "@/lib/utils";

export type MyLeaveResult = { success: true } | { success: false; error: string };

/** Asks for leave for the signed-in staff member. The database decides
 * whose leave it is (their own, from their login) and saves it as a
 * request for a manager to approve or decline — this can't create approved
 * leave or leave for anyone else. */
export async function requestMyLeave(input: { start: string; end: string; type: string; note: string }): Promise<MyLeaveResult> {
  const note = (input.note ?? "").trim();
  const problem = checkLeaveRequest({ start: input.start, end: input.end, type: input.type, today: nzTodayDateString(), note });
  if (problem) return { success: false, error: problem };

  const supabase = createClient();
  const { error } = await supabase.rpc("request_my_leave", { p_start: input.start, p_end: input.end, p_type: input.type, p_notes: note || null });
  if (error) return { success: false, error: leaveErrorMessage(error.message) };

  revalidatePath("/my/leave");
  revalidatePath("/roster/leave");
  revalidatePath("/dashboard");
  return { success: true };
}

/** Withdraws the signed-in person's own request, only while it's still waiting for a decision. */
export async function cancelMyLeave(id: string): Promise<MyLeaveResult> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { success: false, error: "That request couldn't be found. Refresh the page." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("cancel_my_leave", { p_id: id });
  if (error) return { success: false, error: leaveErrorMessage(error.message) };
  if (data !== true) return { success: false, error: "That request has already been decided, so it can't be withdrawn here. Talk to your manager." };

  revalidatePath("/my/leave");
  revalidatePath("/roster/leave");
  revalidatePath("/dashboard");
  return { success: true };
}
