import { redirect } from "next/navigation";
import { LinkEndNotice } from "@/components/staff-update/link-end";
import { MyReader } from "@/components/staff-update/my-reader";
import { byLink } from "@/lib/staff-update/link";
import type { LinkReview } from "@/lib/staff-update/types";

export const dynamic = "force-dynamic";

export default async function UpdateLinkReadPage({ params, searchParams }: { params: { token: string; id: string }; searchParams: { copy?: string } }) {
  const r = await byLink<LinkReview>(params.token, "review", { id: params.id });
  if (r.kind !== "ok") return <LinkEndNotice why={r.kind === "end" ? r.why : "failed"} />;
  const v = r.data.review;
  if (!v || v.state === "upcoming" || v.state === "withdrawn" || (v.state === "superseded" && !v.receipt)) redirect(`/update/${params.token}/review/${params.id}`);
  return <MyReader id={v.id} title={v.policyTitle} version={v.version} draft={v.purpose === "draft_review"} compare={v.compareVersion} start={searchParams.copy === "compare" ? "compare" : "assigned"} changed={v.changeSummary} file={v.file} compareFile={v.compareFile} />;
}
