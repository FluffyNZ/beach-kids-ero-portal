import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { getSafetyChecklist } from "@/lib/data/safety-checks";
import { SafetyChecklist } from "@/components/staff/safety-checklist";
import { RebuildSafetyPdf } from "@/components/staff/rebuild-safety-pdf";
import { KIND_LABEL } from "@/lib/safety-checks/status";
import { longDate, nzDateOf } from "@/lib/safety-checks/checklist";

export const metadata = { title: "Safety check" };
export const dynamic = "force-dynamic";

// Staff profile → Safety Checking → Start new check (0135): the initial or
// three-yearly checklist. Admin logins only.
export default async function SafetyCheckPage({ params, searchParams }: { params: { id: string }; searchParams: { check?: string } }) {
  const back = `/staff/${params.id}?tab=documents#panel-safety-checking`;
  const data = searchParams.check ? await getSafetyChecklist(params.id, searchParams.check) : ({ state: "not_found" } as const);
  const title = data.state === "ready" ? `${data.check.kind === "initial" ? "Safety check" : "Safety recheck"}: ${data.person.name}` : "Safety check";
  const note = (text: string, attr: string) => (
    <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" {...{ [attr]: "" }}>
      {text}
    </p>
  );
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <PageHeader
        title={title}
        description={data.state === "ready" ? (data.check.status === "completed" && data.check.completedOn ? `${KIND_LABEL[data.check.kind]} · completed ${longDate(data.check.completedOn)}` : `${KIND_LABEL[data.check.kind]} · started ${longDate(nzDateOf(data.check.createdAt))}`) : undefined}
        actions={
          <Link href={back} className="btn-secondary">
            Back to profile
          </Link>
        }
      />
      {data.state === "not_authorised" && note("Safety checking records are only available to admin logins.", "data-safety-refused")}
      {data.state === "needs_update" && note("Safety checking needs the latest database update (0135) before checks can be done here.", "data-safety-needs-update")}
      {data.state === "not_found" && note("This check couldn't be found. Start a new check from the staff profile.", "data-safety-not-found")}
      {data.state === "ready" && data.check.status === "completed" && note(`This check was completed on ${longDate(data.check.completedOn)}. Its signed PDF is under Safety Checking on the Documents tab.`, "data-safety-done")}
      {data.state === "ready" && data.check.status === "completed" && data.check.documentId && <RebuildSafetyPdf staffId={params.id} checkId={data.check.id} />}
      {data.state === "ready" && data.check.status === "abandoned" && note("This check was discarded. It stays in the history; start a new check from the staff profile.", "data-safety-discarded")}
      {data.state === "ready" && data.check.status === "in_progress" && <SafetyChecklist data={data} />}
    </div>
  );
}
