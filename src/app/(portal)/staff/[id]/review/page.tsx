import Link from "next/link";
import { notFound } from "next/navigation";
import { getReviewWorkspace } from "@/lib/data/growth";
import { ReviewWorkspace } from "@/components/growth/review-workspace";

export const dynamic = "force-dynamic";
export const metadata = { title: "Annual review" };

// Staff → person → Professional growth → Annual review (stage 4).
export default async function StaffReviewPage({ params, searchParams }: { params: { id: string }; searchParams: { cycle?: string } }) {
  const data = await getReviewWorkspace(params.id, searchParams.cycle ?? null);
  if (!data) notFound();
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <Link href={`/staff/${params.id}?tab=growth`} className="inline-flex min-h-[44px] items-center gap-2 self-start font-semibold text-lilac-700 hover:underline">← {data.staff.name}</Link>
      <ReviewWorkspace key={`${data.review?.id ?? "none"}-${data.review?.edit_version ?? 0}-${data.review?.status ?? ""}`} data={data} basePath={`/staff/${params.id}/review`} entryBase={`/staff/${params.id}/growth`} />
    </div>
  );
}
