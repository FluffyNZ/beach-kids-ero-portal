import { redirect } from "next/navigation";
import { LinkEndNotice } from "@/components/staff-update/link-end";
import { MyReviewView } from "@/components/staff-update/my-review";
import { byLink } from "@/lib/staff-update/link";
import type { LinkReview } from "@/lib/staff-update/types";

export const dynamic = "force-dynamic";

export default async function UpdateLinkReviewPage({ params }: { params: { token: string; id: string } }) {
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) redirect(`/update/${params.token}`);
  const r = await byLink<LinkReview>(params.token, "review", { id: params.id });
  if (r.kind !== "ok") return <LinkEndNotice why={r.kind === "end" ? r.why : "failed"} />;
  if (!r.data.found || !r.data.review) redirect(`/update/${params.token}`);
  return <MyReviewView key={`${r.data.review.id}:${r.data.review.state}`} r={r.data.review} name={r.data.name} threads={[]} already={r.data.sent} next={r.data.next ?? null} />;
}
