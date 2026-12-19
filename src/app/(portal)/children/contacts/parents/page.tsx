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
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/children/contacts" className="btn-secondary">Contact numbers</Link>
            {/* The page itself checks for an admin login. */}
            <Link href="/children/contacts/sign-in-codes" className="btn-secondary" data-guardians-codes-link>Sign-in codes</Link>
          </div>
        }
      />
      {data.state === "not_authorised" && note("This list is only available to manager and admin logins.", "data-guardians-refused")}
      {data.state === "error" && note(`Couldn't load: ${data.message}`, "data-guardians-error")}
      {data.state === "ready" && <ParentGuardianList list={data.children} />}
    </div>
  );
}
