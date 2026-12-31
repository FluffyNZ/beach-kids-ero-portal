import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { PermissionWordingList } from "@/components/settings/permission-wording";

export const metadata = { title: "Permission wording" };
export const dynamic = "force-dynamic";

// Settings → Permission wording (p213). The wording of each permission is the
// same for every child, so it is changed here and not from one child's
// profile. Each child's own Yes, No or unanswered stays on their profile.
export default async function PermissionWordingPage() {
  const profile = await getCurrentProfile();
  const isAdmin = profile?.role === "admin";
  const { data, error } = isAdmin
    ? await createClient().from("child_permission_purposes").select("key, label, enrolment_wording, who_sees, staff_guidance, is_image_use, wording_confirmed, sort_order").order("sort_order", { ascending: true })
    : { data: null, error: null };
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <Link href="/settings" className="self-start text-sm font-medium text-lilac-700 underline-offset-2 hover:underline">
        ← Settings
      </Link>
      <PageHeader title="Permission wording" description="The exact wording from Beach Kids' enrolment form for each permission. A change here applies to every child. It never changes a family's answer." />
      {!isAdmin ? (
        <p role="note" className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal">Only admin logins can change permission wording.</p>
      ) : error || !data ? (
        <p role="alert" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal">The wording couldn&apos;t be read just now. Refresh to try again.</p>
      ) : (
        <PermissionWordingList purposes={data as any[]} />
      )}
    </div>
  );
}
