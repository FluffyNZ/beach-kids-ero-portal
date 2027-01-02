import { notFound } from "next/navigation";
import { getPolicyDetail } from "@/lib/data/policies";
import { isAuthorisedManagement } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";
import { isPolicyFilter, policyQuery } from "@/lib/policies/status";
import { chooseVersion, isReaderTab } from "@/lib/policies/reader";
import { getPolicyTeamReviews } from "@/lib/staff-update/data";
import { PolicyView } from "@/components/policies/policy-view";

// Policy names aren't personal, so the tab shows which policy it is.
export async function generateMetadata({ params }: { params: { id: string } }) {
  const { createClient } = await import("@/lib/supabase/server");
  const { data } = await createClient().from("policies").select("title").eq("id", params.id).maybeSingle();
  return { title: (data as { title?: string } | null)?.title?.trim() || "Policy" };
}

export const dynamic = "force-dynamic";

export default async function PolicyDetailPage({ params, searchParams }: { params: { id: string }; searchParams?: { back?: string; v?: string; tab?: string } }) {
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) notFound();
  const [detail, canManage, teamReviews] = await Promise.all([getPolicyDetail(params.id), isAuthorisedManagement(), getPolicyTeamReviews(params.id).catch(() => [])]);
  if (!detail) notFound();

  // Return to the register exactly as it was left.
  const back = new URLSearchParams(searchParams?.back ?? "");
  const filter = back.get("filter");
  const backQuery = policyQuery({ q: back.get("q") ?? "", filter: isPolicyFilter(filter) ? filter : "", archived: back.get("archived") === "1" });

  // Which copy to read: the approved one, or the draft awaiting approval when
  // nothing is approved yet. A version named in the address is used only if
  // it is one of this policy's own versions.
  const asked = searchParams?.v && /^[0-9a-f-]{36}$/i.test(searchParams.v) ? searchParams.v : null;
  const selected = chooseVersion(detail.policy, detail.versions, asked);

  return (
    <PolicyView
      key={detail.policy.id}
      policy={detail.policy}
      versions={detail.versions}
      reviews={detail.reviews}
      reviewsReady={detail.reviewsReady}
      lastReviewedByName={detail.lastReviewedByName}
      canManage={canManage}
      todayNz={nzTodayDateString()}
      backHref={backQuery ? `/policies?${backQuery}` : "/policies"}
      hasBackFilter={Boolean(backQuery)}
      backQuery={backQuery}
      selected={selected}
      teamReviews={teamReviews}
      initialTab={isReaderTab(searchParams?.tab) ? searchParams!.tab as "read" | "review" | "details" : "read"}
    />
  );
}
