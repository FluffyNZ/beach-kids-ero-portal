// Tasks "Organise": what the AI is asked, and the checks on what it suggests.
// Pure — no database and no AI call here (that's lib/actions/task-organise.ts
// and lib/ai/claude.ts). The AI only suggests; a person confirms every card.

import type { ActionPriority } from "@/lib/supabase/database.types";
import type { AiTool } from "@/lib/ai/claude";
import { isUuid } from "@/lib/tasks/quick";

/** Agreed with Ethan, 12 December 2026. Stored as text, so the list can change. */
export const TASK_CATEGORIES = [
  "Maintenance & repairs",
  "Cleaning",
  "Health & safety",
  "Ordering & stock",
  "Admin & paperwork",
  "Families",
  "Staff",
  "Programme & resources",
  "Compliance (ERO)",
] as const;
export type TaskCategory = (typeof TASK_CATEGORIES)[number];

const PRIORITIES: ActionPriority[] = ["low", "medium", "high", "critical"];
export const ORGANISE_MAX_TASKS = 10;
export const ORGANISE_TEXT_LIMIT = 2000;
const TITLE_MAX = 120;
const NOTES_MAX = 600;
const AREA_MAX = 80;

export type TaskSuggestion = {
  title: string;
  notes: string;
  category: TaskCategory | null;
  roomId: string | null;
  /** Another area (playground, kitchen…) when no room applies — a task has one or the other, as on the Tasks page. */
  area: string;
  priority: ActionPriority;
};

export type SaveItem = { title: string; notes: string; category: string | null; roomId: string | null; area: string; priority: string; clientKey: string };

const tidy = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const cut = (s: string, max: number) => (s.length > max ? s.slice(0, max).trimEnd() : s);

export function taskCategoryOf(value: unknown): TaskCategory | null {
  const v = tidy(value).toLowerCase();
  return TASK_CATEGORIES.find((c) => c.toLowerCase() === v) ?? null;
}

export function organiseTool(rooms: Array<{ name: string }>): AiTool {
  return {
    name: "suggest_tasks",
    description: "The tasks found in the note, ready for the manager to check.",
    input_schema: {
      type: "object",
      properties: {
        tasks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string", description: "Short, clear, professional, starting with a verb. NZ English. Up to 80 characters." },
              description: { type: "string", description: "One or two sentences using only what the note says. Empty if the title says it all." },
              category: { type: "string", enum: [...TASK_CATEGORIES, "none"] },
              room: { type: "string", enum: [...rooms.map((r) => r.name), "none"], description: "Only if the note names one of these rooms." },
              location: { type: "string", description: "A place named in the note that isn't one of the rooms (e.g. playground, kitchen, office). Empty otherwise." },
              priority: { type: "string", enum: PRIORITIES },
            },
            required: ["title", "description", "category", "room", "location", "priority"],
          },
        },
      },
      required: ["tasks"],
    },
  };
}

export const ORGANISE_SYSTEM = `You organise quick notes typed by a manager at Beach Kids, an early childhood education centre in Waihi, New Zealand, into tasks for the centre's task list.

- Split the note into separate tasks only where it describes separate jobs. One job stays one task.
- Title: short, clear and professional, starting with a verb (for example "Repair the front gate latch"). New Zealand English.
- Description: one or two sentences, using only what the note says. Never add facts, names, dates, costs, reasons or steps that aren't in the note. Leave it empty if the title already says everything.
- Category: the best fit from the list, or "none" if none clearly fits.
- Room: one of the centre's rooms only if the note names it; otherwise "none".
- Location: a place named in the note that isn't one of the rooms (playground, kitchen, office, sandpit…); otherwise empty.
- Priority: "critical" only for an immediate risk to children's or staff safety; "high" for other safety issues or something that stops the centre running; "low" if the note says it can wait; otherwise "medium".
- Keep any names exactly as typed and don't add any.
Always answer by calling the suggest_tasks tool.`;

/** The AI's answer, checked: only Beach Kids' own rooms and categories, sensible lengths, no empties or repeats. */
export function cleanSuggestions(raw: unknown, rooms: Array<{ id: string; name: string }>): TaskSuggestion[] {
  const list = (raw as { tasks?: unknown })?.tasks;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: TaskSuggestion[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const title = cut(tidy(r.title), TITLE_MAX);
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    const roomName = tidy(r.room).toLowerCase();
    const room = rooms.find((x) => x.name.trim().toLowerCase() === roomName) ?? null;
    const priority = PRIORITIES.find((p) => p === tidy(r.priority).toLowerCase()) ?? "medium";
    out.push({
      title,
      notes: cut(tidy(r.description), NOTES_MAX),
      category: taskCategoryOf(r.category),
      roomId: room?.id ?? null,
      area: room ? "" : cut(tidy(r.location), AREA_MAX),
      priority,
    });
    if (out.length >= ORGANISE_MAX_TASKS) break;
  }
  return out;
}

/** A card as it's about to be saved (after any edits): null when fine, else what to fix. */
export function checkSaveItem(item: SaveItem, roomIds: Set<string>): string | null {
  if (!isUuid(item.clientKey)) return "Refresh the page and try again.";
  const title = tidy(item.title);
  if (!title) return "Give each task a name.";
  if (title.length > 1000) return "Keep each task's name under 1,000 characters.";
  if ((item.notes ?? "").trim().length > 4000) return "Keep each description under 4,000 characters.";
  if (tidy(item.area).length > AREA_MAX) return `Keep the area under ${AREA_MAX} characters.`;
  if (item.category !== null && item.category !== "" && !taskCategoryOf(item.category)) return "Choose a category from the list.";
  if (!(PRIORITIES as string[]).includes(item.priority)) return "Choose a priority from the list.";
  if (item.roomId && !roomIds.has(item.roomId)) return "That room couldn't be found. Refresh and choose again.";
  return null;
}
