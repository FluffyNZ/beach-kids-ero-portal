import { getCriterionOptions, getTaskOrganiseOptions, getTasks } from "@/lib/data/actions";
import { TasksView } from "@/components/tasks/tasks-view";
import { nzTodayDateString } from "@/lib/utils";
import type { TaskView } from "@/lib/tasks/types";

export const metadata = { title: "Tasks" };

export const dynamic = "force-dynamic";
// Organise asks Claude for suggestions, which can take several seconds.
export const maxDuration = 60;

// Tasks. Every task is a row in the `actions` table, so this page and the
// criterion page always show the same state. Quick tasks (0086) are captured
// at the top, land in the Inbox, and have no criterion. The old address,
// /actions, redirects here (query kept) so existing links still work.
export default async function TasksPage({
  searchParams,
}: {
  searchParams: { view?: string; open?: string; add?: string; status?: string };
}) {
  const [{ tasks, error }, criterionOptions, organiseOptions] = await Promise.all([getTasks(), getCriterionOptions(), getTaskOrganiseOptions()]);
  const todayNz = nzTodayDateString();

  const openTask = searchParams.open ? tasks.find((t) => t.id === searchParams.open) ?? null : null;
  // `?status=completed` is the old filter link; treat it as the Completed view.
  let view: TaskView = searchParams.view === "completed" || searchParams.status === "completed" ? "completed" : "open";
  // A link to a specific task shows the view that task belongs to.
  if (openTask) view = openTask.status === "completed" ? "completed" : "open";

  return (
    <TasksView
      key={view}
      tasks={tasks}
      loadError={error}
      criterionOptions={criterionOptions}
      todayNz={todayNz}
      view={view}
      initialOpenId={openTask?.id ?? null}
      initialAdd={searchParams.add === "1" || searchParams.add === "task"}
      organiseOptions={organiseOptions}
    />
  );
}
