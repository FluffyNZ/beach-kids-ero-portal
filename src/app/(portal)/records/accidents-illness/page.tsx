import Link from "next/link";
import { getAccidentIllnessRecords } from "@/lib/data/accident-illness";
import { getChildrenList } from "@/lib/data/children";
import { monthLabel } from "@/lib/data/learning-stories";
import { RecordCard } from "@/components/accident-illness/record-card";
import { RecordFiltersBar } from "@/components/accident-illness/record-filters-bar";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Breadcrumb } from "@/components/health-safety/hs-ui";
import { PlusIcon } from "@/components/icons";

export const metadata = { title: "Accident & illness records" };

export const dynamic = "force-dynamic";

export default async function AccidentIllnessListPage({
  searchParams,
}: {
  searchParams: { child?: string; month?: string; signed?: string };
}) {
  const unsignedOnly = searchParams.signed === "no";
  const [records, allChildren] = await Promise.all([
    getAccidentIllnessRecords({ childId: searchParams.child, monthKey: searchParams.month, unsignedOnly }),
    // Both active and left children — an old record might well be for a
    // child who's since moved on, and it still needs to be filterable.
    getChildrenList(),
  ]);

  const childById = new Map(allChildren.map((c) => [c.id, c]));
  const filtered = Boolean(searchParams.child || searchParams.month || unsignedOnly);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <Breadcrumb items={[{ href: "/records", label: "Health & Safety" }, { label: "Accidents & illness" }]} />

      <PageHeader
        title="Accident & Illness Records"
        description="One record per completed Accident & Illness Form — for moderate to serious injuries where a parent was contacted."
      />

      {/* Filters and New record stay at the top of the screen on a phone
          while the list scrolls underneath. */}
      <div
        data-ai-toolbar
        className="sticky top-[3.6rem] z-[5] -mx-4 flex flex-col gap-2 border-b border-charcoal/10 bg-canvas/95 px-4 py-2.5 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none"
      >
        <div className="flex flex-wrap items-end gap-2">
          <RecordFiltersBar allChildren={allChildren} />
          <Link href="/records/accidents-illness/new" className="btn-primary ml-auto min-h-[44px]">
            <PlusIcon className="h-4 w-4" />
            New record
          </Link>
        </div>
      </div>

      <section aria-labelledby="ai-records" className="flex flex-col gap-2.5">
        <h2 id="ai-records" className="text-sm text-charcoal/70">
          {records.length} record{records.length === 1 ? "" : "s"}
          {unsignedOnly ? " waiting for a parent's signature" : ""}
          {searchParams.month ? ` in ${monthLabel(searchParams.month)}` : ""}
          {searchParams.child ? " for this child" : ""}
        </h2>
        {records.length === 0 ? (
          <div className="card">
            <EmptyState
              title={unsignedOnly && !searchParams.child && !searchParams.month ? "Every record has a parent's signature" : filtered ? "No records match these filters" : "No accident or illness records yet"}
              description={filtered ? "Try another child or month, or clear the filters." : "Use New record to add one from a signed paper form."}
            />
          </div>
        ) : (
          <ul aria-label="Accident and illness records" className="card divide-y divide-charcoal/10 overflow-hidden">
            {records.map((r) => (
              <li key={r.id}>
                <RecordCard record={r} child={childById.get(r.child_id)} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
