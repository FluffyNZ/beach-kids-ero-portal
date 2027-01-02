import { redirect } from "next/navigation";
import { MyReader } from "@/components/staff-update/my-reader";
import { NotReady } from "@/components/staff-update/parts";
import { getMyContext } from "@/lib/data/my";
import { getMyReview } from "@/lib/staff-update/data";

export const metadata = { title: "Read the policy" };
export const dynamic = "force-dynamic";

export default async function MyReadPage({ params, searchParams }: { params: { id: string }; searchParams: { copy?: string } }) {
  const me = await getMyContext();
  if (!me) redirect(`/login?next=${encodeURIComponent(`/my/reviews/${params.id}`)}`);
  if (me.state !== "ok") return null;
  const r = await getMyReview(params.id);
  if (r.kind === "setup" || r.kind === "failed") return <NotReady kind={r.kind} staff />;
  const v = r.kind === "ok" ? r.data.review : null;
  // Not theirs, not open yet, or taken back: the review page says why.
  if (!v || v.state === "upcoming" || v.state === "withdrawn" || (v.state === "superseded" && !v.receipt)) redirect(`/my/reviews/${params.id}`);
  return <MyReader id={v.id} title={v.policyTitle} version={v.version} draft={v.purpose === "draft_review"} compare={v.compareVersion} start={searchParams.copy === "compare" ? "compare" : "assigned"} changed={v.changeSummary} file={v.file} compareFile={v.compareFile} />;
}
