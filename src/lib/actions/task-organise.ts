"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { managementOnly } from "@/lib/data/profiles";
import { getTaskById } from "@/lib/data/actions";
import { askClaudeWithTool } from "@/lib/ai/claude";
import { shiftRooms } from "@/lib/roster-activity";
import { ORGANISE_MAX_TASKS, ORGANISE_SYSTEM, ORGANISE_TEXT_LIMIT, checkSaveItem, cleanSuggestions, organiseTool, taskCategoryOf, type SaveItem, type TaskSuggestion } from "@/lib/tasks/organise";
import { quickTaskError } from "@/lib/tasks/quick";
import type { TaskRow } from "@/lib/tasks/types";

// Tasks "Organise" (Stage A of EARLYDESK_AI_TASKS_STOCK_PROPOSAL.md).
// organiseTaskText only SUGGESTS — it saves nothing. saveOrganisedTasks saves
// the cards a person has checked and confirmed. Management logins only, like
// Earlydesk's other AI help.

export type OrganiseRoom = { id: string; name: string };
export type OrganiseResult = { ok: true; suggestions: TaskSuggestion[]; rooms: OrganiseRoom[] } | { ok: false; error: string; notConfigured?: boolean };
export type SaveOrganisedResult = { ok: true; tasks: TaskRow[]; warning?: string } | { ok: false; error: string };

async function roomsForTasks(): Promise<OrganiseRoom[]> {
  const supabase = createClient();
  const { data } = await supabase.from("roster_rooms").select("id, name, sort_order").order("sort_order", { ascending: true });
  return shiftRooms(((data ?? []) as Array<{ id: string; name: string }>).map((r) => ({ id: r.id, name: r.name })));
}

/** Turns a typed note into suggested tasks for a person to check. Saves nothing. */
export async function organiseTaskText(text: string): Promise<OrganiseResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const note = (text ?? "").trim();
  if (!note) return { ok: false, error: "Type what needs doing first." };
  if (note.length > ORGANISE_TEXT_LIMIT) return { ok: false, error: `Keep it under ${ORGANISE_TEXT_LIMIT.toLocaleString("en-NZ")} characters to organise it.` };

  const rooms = await roomsForTasks();
  const ai = await askClaudeWithTool({
    feature: "Organise",
    speed: "quick",
    system: ORGANISE_SYSTEM,
    content: [{ type: "text", text: `The centre's rooms: ${rooms.map((r) => r.name).join(", ") || "(none set up)"}.\n\nThe note:\n${note}` }],
    tool: organiseTool(rooms),
    maxTokens: 2500,
    timeoutMs: 30_000,
  });
  if (!ai.ok) return ai;
  const suggestions = cleanSuggestions(ai.data, rooms);
  if (suggestions.length === 0) return { ok: false, error: "No task could be picked out of that. Save it as typed instead, or reword it." };
  return { ok: true, suggestions, rooms };
}

function missingCategoryColumn(message: string | undefined): boolean {
  return /category/i.test(message ?? "") && /column|schema cache|does not exist/i.test(message ?? "");
}

/**
 * Saves the confirmed cards as organised tasks (not in the Inbox). With
 * fromTaskId (organising a task already in the Inbox), the first card
 * becomes that task — its photos stay with it — and any others are added.
 * Each card carries its own key, so pressing Confirm again after a dropped
 * connection never saves a task twice.
 */
export async function saveOrganisedTasks(input: { items: SaveItem[]; fromTaskId?: string | null }): Promise<SaveOrganisedResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const items = Array.isArray(input?.items) ? input.items : [];
  if (items.length === 0) return { ok: false, error: "There's nothing to save." };
  if (items.length > ORGANISE_MAX_TASKS) return { ok: false, error: `Up to ${ORGANISE_MAX_TASKS} tasks at a time.` };
  if (new Set(items.map((i) => i.clientKey)).size !== items.length) return { ok: false, error: "Refresh the page and try again." };

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You've been signed out. Sign in again — your tasks are still here." };

  const roomIds = new Set((await roomsForTasks()).map((r) => r.id));
  for (const item of items) {
    const problem = checkSaveItem(item, roomIds);
    if (problem) return { ok: false, error: problem };
  }

  const fromTaskId = input.fromTaskId ?? null;
  if (fromTaskId) {
    const { data: row } = await supabase.from("actions").select("id, criterion_id, status").eq("id", fromTaskId).maybeSingle();
    if (!row) return { ok: false, error: "This task no longer exists. Refresh to see the current list." };
    if ((row as any).criterion_id) return { ok: false, error: "ERO follow-ups are edited with Edit." };
    if ((row as any).status === "completed") return { ok: false, error: "This task is already complete." };
  }

  const values = (i: SaveItem) => ({
    description: i.title.replace(/\s+/g, " ").trim(),
    notes: i.notes.trim() || null,
    room_id: i.roomId || null,
    area: i.roomId ? null : i.area.replace(/\s+/g, " ").trim() || null,
    priority: i.priority,
    category: taskCategoryOf(i.category),
  });

  let categorySkipped = false;
  /** Runs a write; if the category field isn't there yet (update 0097 not run), saves without it. */
  async function write(run: (withCategory: boolean) => Promise<{ error: { message?: string; code?: string } | null }>) {
    let res = await run(!categorySkipped);
    if (res.error && !categorySkipped && missingCategoryColumn(res.error.message)) {
      categorySkipped = true;
      res = await run(false);
    }
    return res;
  }
  const strip = (v: ReturnType<typeof values>, withCategory: boolean) => {
    if (withCategory) return v;
    const { category: _c, ...rest } = v;
    return rest;
  };

  const savedIds: string[] = [];
  for (const [index, item] of items.entries()) {
    if (index === 0 && fromTaskId) {
      const res = await write((wc) => (supabase.from("actions") as any).update({ ...strip(values(item), wc), in_inbox: false }).eq("id", fromTaskId));
      if (res.error) return { ok: false, error: quickTaskError(res.error.message, "Not saved — check your connection and try again. Your tasks are still here.") };
      savedIds.push(fromTaskId);
      continue;
    }
    // Saved already by an earlier press of Confirm?
    const { data: existing } = await supabase.from("actions").select("id").eq("client_key", item.clientKey).maybeSingle();
    if (existing) {
      savedIds.push((existing as any).id);
      continue;
    }
    let newId: string | null = null;
    const res = await write(async (wc) => {
      const r = await (supabase.from("actions") as any)
        .insert({ ...strip(values(item), wc), criterion_id: null, responsible_person: "", status: "open", created_by: user.id, in_inbox: false, source: "quick", client_key: item.clientKey })
        .select("id")
        .single();
      newId = r.data?.id ?? null;
      return r;
    });
    if (res.error || !newId) {
      if (savedIds.length > 0) {
        revalidatePath("/tasks");
        return { ok: false, error: `${savedIds.length} of ${items.length} saved — press Confirm again to save the rest. Nothing will be saved twice.` };
      }
      return { ok: false, error: quickTaskError(res.error?.message, "Not saved — check your connection and try again. Your tasks are still here.") };
    }
    savedIds.push(newId);
    // The same history entry Quick Capture writes (a missing entry never stops the save).
    await (supabase.from("activity_log") as any)
      .insert({ criterion_id: null, entity_type: "action", entity_id: newId, event_type: "action_created", description: `Action created: "${values(item).description}"`, performed_by: user.id })
      .then(
        () => null,
        () => null
      );
  }

  const tasks = (await Promise.all(savedIds.map((id) => getTaskById(id)))).filter((t): t is TaskRow => Boolean(t));
  revalidatePath("/tasks");
  revalidatePath("/dashboard");
  return {
    ok: true,
    tasks,
    warning: categorySkipped ? "Saved, but without categories — database update 0097 hasn't been run yet." : undefined,
  };
}
