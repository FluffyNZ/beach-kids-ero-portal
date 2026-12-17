import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { ParentGuardianList } from "@/components/children/parent-guardian-list";
import { getParentGuardianList } from "@/lib/data/parent-guardians";

export const metadata = { title: "Parents and guardians" };
export const dynamic = "force-dynamic";

// Children → Parents and guardians: every current child's contacts in one
// list, to tick who is a parent or guardian. Management logins only. That tick
// decides who can be offered a welcome email besides the bill payer.
export default async function ParentsAndGuardiansPage() {
  const data = await getParentGuardianList();
  const note = (text: string, attr: string) => <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" {...{ [attr]: "" }}>{text}</p>;
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader
        title="Parents and guardians"
        description="Tick who is a parent or guardian of each child. It's what lets someone besides the bill payer be offered a welcome email."
        actions={<Link href="/children/contacts" className="btn-secondary">Contact numbers</Link>}
      />
      {data.state === "not_authorised" && note("This list is only available to manager and admin logins.", "data-guardians-refused")}
      {data.state === "error" && note(`Couldn't load: ${data.message}`, "data-guardians-error")}
      {data.state === "ready" && <ParentGuardianList list={data.children} />}
    </div>
  );
}
