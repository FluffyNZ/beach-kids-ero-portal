import Link from "next/link";
import { notFound } from "next/navigation";
import { getChildRecord } from "@/lib/data/child-records";
import { getChildNsnView } from "@/lib/data/child-nsn";
import { DetailsSection } from "@/components/children/record/details-section";
import { ContactsSection } from "@/components/children/record/contacts-section";
import { HealthSection } from "@/components/children/record/health-section";
import { RestrictionsSection } from "@/components/children/record/restrictions-section";
import { PermissionsSection } from "@/components/children/record/permissions-section";
import { ToConfirmPanel } from "@/components/children/record/quick-cards";
import { ChevronRightIcon } from "@/components/icons";

export const metadata = { title: "Enrolment record" };

export const dynamic = "force-dynamic";

const NAV = [
  { id: "details", label: "Details" },
  { id: "contacts", label: "Contacts" },
  { id: "health", label: "Allergies" },
  { id: "restrictions", label: "Restrictions" },
  { id: "permissions", label: "Permissions" },
];

// A child's enrolment record — the same record Add child creates and the
// profile shows. Each section saves on its own, so it can be filled in
// over several visits; "Still to confirm" lists what's missing.
export default async function ChildRecordPage({ params, searchParams }: { params: { id: string }; searchParams: { new?: string; permissions?: string; nsn?: string } }) {
  const [res, nsn] = await Promise.all([getChildRecord(params.id), getChildNsnView(params.id)]);
  if (!res.ok) {
    if (res.error === "Child not found.") notFound();
    return (
      <div className="mx-auto max-w-3xl">
        <p className="card px-5 py-4 text-sm text-charcoal">
          {res.error}
          {res.missingUpdate && " The child records database update (0084) may not be in place."}
        </p>
      </div>
    );
  }
  const r = res.record;
  const c = r.child;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-charcoal/70">
        <Link href="/children" className="rounded hover:text-charcoal hover:underline">
          Children
        </Link>
        <ChevronRightIcon className="h-3.5 w-3.5" />
        <Link href={`/children/${c.id}`} className="rounded hover:text-charcoal hover:underline">
          {c.full_name}
        </Link>
        <ChevronRightIcon className="h-3.5 w-3.5" />
        <span aria-current="page" className="font-medium text-charcoal">
          Enrolment record
        </span>
      </nav>
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-charcoal">
          {c.full_name}
          {c.preferred_name && <span className="font-normal text-charcoal/70"> ({c.preferred_name})</span>}
        </h1>
        <p className="mt-1 text-sm text-charcoal/70">Enrolment record — save each section as you go. Nothing here changes bookings or fees unless it says so.</p>
      </div>
      {searchParams.new === "1" && (
        <p role="status" className="rounded-2xl bg-status-readyBg px-4 py-3 text-sm text-charcoal">
          {c.full_name} has been added. Carry on with the sections below, or come back later from their profile.
        </p>
      )}
      {searchParams.permissions === "unsaved" && (
        <p role="alert" className="rounded-2xl bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          The permissions you ticked couldn&apos;t be saved. Please tick them again in Permissions below and save.
        </p>
      )}
      {searchParams.nsn === "unsaved" && (
        <p role="alert" className="rounded-2xl bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          The NSN couldn&apos;t be saved (it may already be on another child&apos;s profile). Check it and enter it again in Child details below.
        </p>
      )}
      <nav aria-label="Sections" className="sticky top-0 z-10 -mx-1 flex gap-1.5 overflow-x-auto bg-canvas/95 px-1 py-2 backdrop-blur">
        {NAV.map((n) => (
          <a key={n.id} href={`#${n.id}`} className="shrink-0 rounded-full border border-charcoal/15 bg-white px-3 py-1.5 text-sm font-medium text-charcoal hover:bg-lilac-50">
            {n.label}
            {r.toConfirm.some((t) => t.section === n.id || (n.id === "health" && t.section === "health")) && <span className="ml-1 inline-block h-2 w-2 rounded-full bg-status-attention" aria-label="needs confirming" />}
          </a>
        ))}
      </nav>
      <ToConfirmPanel items={r.toConfirm} recordHref={`/children/${c.id}/record`} />
      <DetailsSection
        mode="edit"
        childId={c.id}
        today={r.today}
        values={{ full_name: c.full_name, preferred_name: c.preferred_name, date_of_birth: c.date_of_birth, gender: c.gender, residential_address: c.residential_address, ethnicities: c.ethnicities, home_languages: c.home_languages, age_years: c.age_years, age_months: c.age_months }}
        nsn={nsn.access === "full" ? { value: nsn.nsn } : null}
      />
      <ContactsSection childId={c.id} childName={c.preferred_name || c.full_name} contacts={r.contacts} pickup={r.pickup} linkable={r.linkable} billPayer={c.bill_payer} />
      <HealthSection childId={c.id} status={c.allergy_status} allergies={r.allergies} dietary={c.dietary_preferences} />
      <RestrictionsSection childId={c.id} restrictions={r.restrictions} privateParts={r.restrictionPrivate} contacts={r.contacts} pickup={r.pickup} isAdmin={r.isAdmin} today={r.today} />
      <PermissionsSection childId={c.id} permissions={r.permissions} contacts={r.contacts} isAdmin={r.isAdmin} today={r.today} />
      <Link href={`/children/${c.id}`} className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
        ← Back to {c.preferred_name || c.full_name}&apos;s profile
      </Link>
    </div>
  );
}
