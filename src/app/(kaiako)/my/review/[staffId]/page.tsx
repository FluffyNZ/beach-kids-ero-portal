import { getReviewWorkspace } from "@/lib/data/growth";
import { ReviewWorkspace } from "@/components/growth/review-workspace";

export const metadata = { title: "Annual review" };
export const dynamic = "force-dynamic";

export default async function MyReviewPage({ params, searchParams }: { params: { staffId: string }; searchParams: { cycle?: string } }) {
  const data = await getReviewWorkspace(params.staffId, searchParams.cycle ?? null);
  if (!data) return null;
  return (
    <div className="lg:relative lg:left-1/2 lg:w-[min(76rem,calc(100vw-3rem))] lg:-translate-x-1/2">
      <ReviewWorkspace key={`${data.review?.id ?? "none"}-${data.review?.edit_version ?? 0}-${data.review?.status ?? ""}`} data={data} basePath={`/my/review/${params.staffId}`} entryBase="/my/growth" />
    </div>
  );
}
