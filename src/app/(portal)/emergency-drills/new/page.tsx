import { DrillForm } from "@/components/emergency-drills/drill-form";
import { PageHeader } from "@/components/ui/page-header";
import { Breadcrumb } from "@/components/health-safety/hs-ui";

export const metadata = { title: "Log an emergency drill" };

export default function NewEmergencyDrillPage() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <Breadcrumb items={[{ href: "/emergency-drills", label: "Emergency Drill Register" }, { label: "Log a drill" }]} />

      <PageHeader
        title="Log an emergency drill"
        description="Fill this out straight after a drill while it's fresh. Saving it creates a record you can print to PDF and file as evidence for HS8."
      />

      <section className="card p-4 sm:p-5">
        <DrillForm />
      </section>
    </div>
  );
}
