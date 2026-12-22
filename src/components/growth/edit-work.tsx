"use client";

import { useRouter } from "next/navigation";
import { WorkForm, type FormDone, type FormSource } from "@/components/growth/work-form";
import type { EditableEntry, GrowthPerson } from "@/lib/data/growth";

/** A page that is just the work form: edit your own work, or add new work
 * (My growth, Add staff work, Add observation, Link existing work). */
export function WorkFormPage({
  mode,
  staff,
  me,
  cycles,
  goals,
  people,
  today,
  existing,
  source,
  doneBase,
  cancelHref,
  observation,
}: {
  mode: "lead" | "self";
  staff: EditableEntry["staff"];
  me: { profileId: string; name: string };
  cycles: EditableEntry["cycles"];
  goals: EditableEntry["goals"];
  people: GrowthPerson[];
  today: string;
  existing?: EditableEntry["existing"] | null;
  source?: FormSource | null;
  /** After saving, open `${doneBase}/${id}`. */
  doneBase: string;
  cancelHref: string;
  observation?: boolean;
}) {
  const router = useRouter();
  const open = cycles.filter((c) => c.status === "open");
  return (
    <WorkForm
      mode={mode}
      staff={staff}
      me={me}
      cycles={cycles}
      defaultCycleId={existing?.cycleId ?? open[0]?.id ?? null}
      goals={goals}
      people={people}
      today={today}
      existing={existing ?? null}
      source={source ?? null}
      observation={observation}
      onDone={(r: FormDone) => router.push(`${doneBase}/${r.id}?saved=${r.shared ? "shared" : "draft"}`)}
      onCancel={() => router.push(cancelHref)}
    />
  );
}
