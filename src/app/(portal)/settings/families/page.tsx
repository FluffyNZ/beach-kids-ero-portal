import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { Families } from "@/components/settings/families";
import { getFamiliesData } from "@/lib/data/families";

export const metadata = { title: "Families" };

export const dynamic = "force-dynamic";

// Settings → Families (whānau access, stage B): the family app switch,
// links between families and children, invitations and family logins.
// Admin only. The family app shows nothing yet beyond children's names.
export default async function FamiliesPage() {
  const data = await getFamiliesData();
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <Link href="/settings" className="self-start text-sm font-medium text-lilac-700 underline-offset-2 hover:underline">
        ← Settings
      </Link>
      <PageHeader title="Families" description="Who can sign in to the family app, for which children, and how each link was checked." />
      {data.state === "not_authorised" ? (
        <p role="note" className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal">
          Only admin logins can manage family access.
        </p>
      ) : data.state === "needs_update" ? (
        <p role="alert" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal">
          Family access needs database updates 0131 and 0132 applied in Supabase first.
        </p>
      ) : (
        <Families data={data} />
      )}
    </div>
  );
}
