import { notFound } from "next/navigation";
import { getPolicyDetail } from "@/lib/data/policies";
import { isAuthorisedManagement } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";
import { isPolicyFilter, policyQuery } from "@/lib/policies/status";
import { PolicyView } from "@/components/policies/policy-view";

// Policy names aren't personal, so the tab shows which policy it is.
export async function generateMetadata({ params }: { params: { id: string } }) {
  const { createClient } = await import("@/lib/supabase/server");
  const { data } = await createClient().from("policies").select("title").eq("id", params.id).maybeSingle();
  return { title: (data as { title?: string } | null)?.title?.trim() || "Policy" };
}

export const dynamic = "force-dynamic";

export default async function PolicyDetailPage({ params, searchParams }: { params: { id: string }; searchParams?: { back?: string } }) {
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) notFound();
  const [detail, canManage] = await Promise.all([getPolicyDetail(params.id), isAuthorisedManagement()]);
  if (!detail) notFound();

  // Return to the register exactly as it was left.
  const back = new URLSearchParams(searchParams?.back ?? "");
  const filter = back.get("filter");
  const backQuery = policyQuery({ q: back.get("q") ?? "", filter: isPolicyFilter(filter) ? filter : "", archived: back.get("archived") === "1" });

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
    />
  );
}
