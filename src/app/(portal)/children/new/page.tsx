import Link from "next/link";
import { getBillPayerOptions } from "@/lib/data/children";
import { getRosterRooms } from "@/lib/data/roster";
import { PageHeader } from "@/components/ui/page-header";
import { DetailsSection } from "@/components/children/record/details-section";
import { nzTodayDateString } from "@/lib/utils";
import { nsnEditable } from "@/lib/data/child-nsn";

export const metadata = { title: "Add child" };

export const dynamic = "force-dynamic";

// Add child — step 1 of the enrolment record. Only the name is required;
// saving creates the record and opens the rest of it (contacts, health,
// restrictions, permissions), which can be finished now or later.
export default async function NewChildPage() {
  const [rooms, billPayerOptions, canNsn] = await Promise.all([getRosterRooms(), getBillPayerOptions(), nsnEditable()]);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <Link href="/children" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
        ← Children
      </Link>
      <PageHeader title="Add child" description="Start with the child's details. Contacts, allergies, restrictions and permissions come next — save as you go and come back any time." />
      <ol className="flex flex-wrap gap-2 text-xs font-medium text-charcoal/70" aria-label="Sections">
        {["1. Child details", "2. Whānau and contacts", "3. Health and allergies", "4. Restrictions", "5. Permissions"].map((s, i) => (
          <li key={s} className={i === 0 ? "rounded-full bg-lilac-100 px-3 py-1 text-charcoal" : "rounded-full bg-charcoal/[0.05] px-3 py-1"}>
            {s}
          </li>
        ))}
      </ol>
      <DetailsSection
        mode="create"
        today={nzTodayDateString()}
        rooms={rooms.map((r: any) => ({ id: r.id, name: r.name }))}
        billPayerOptions={billPayerOptions}
        values={{ full_name: "", preferred_name: null, date_of_birth: null, gender: null, residential_address: null, ethnicities: [], home_languages: [] }}
        nsn={canNsn ? { value: null } : null}
      />
      <p className="text-xs text-charcoal/60">Only add real children here — this creates a profile that fees and enrolment details build on.</p>
    </div>
  );
}
