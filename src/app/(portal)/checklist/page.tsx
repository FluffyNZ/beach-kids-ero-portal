import { getChecklistRows } from "@/lib/data/checklist";
import { createClient } from "@/lib/supabase/server";
import { nzTodayDateString } from "@/lib/utils";
import { isNeedKey } from "@/lib/checklist/attention";
import { ChecklistView } from "@/components/checklist/checklist-view";

export const metadata = { title: "ERO Checklist" };

export const dynamic = "force-dynamic";

export default async function ChecklistPage({
  searchParams,
}: {
  searchParams: { q?: string; section?: string; need?: string; flagged?: string };
}) {
  const todayNz = nzTodayDateString();
  const supabase = createClient();
  const [{ rows, error }, { data: sections }] = await Promise.all([
    getChecklistRows(todayNz),
    supabase.from("ero_sections").select("code, name, sort_order").order("sort_order"),
  ]);

  // `?flagged=true` was the old flagged link; it now opens the Flagged filter.
  const need = isNeedKey(searchParams.need) ? searchParams.need : searchParams.flagged === "true" ? "flagged" : "";

  return (
    <ChecklistView
      rows={rows}
      sections={(sections ?? []).map((s: any) => ({ code: s.code, name: s.name }))}
      todayNz={todayNz}
      loadError={error}
      initial={{ q: searchParams.q ?? "", section: searchParams.section ?? "", need }}
    />
  );
}
